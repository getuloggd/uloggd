import { ApiFailure, apiRoute } from "@/server/api/route";
import { readOwnerView } from "@/features/arcade/server/readers";
import {
  beginUrlCheck,
  submitRelease,
} from "@/features/arcade/server/arcade-calls";
import { appIdFrom, releaseIdFrom } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import {
  declaredOf,
  releaseCheck,
  runOpenedCheck,
} from "@/features/arcade/server/owner-checks";
import { sendArcadeMail } from "@/features/arcade/server/arcade-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Enviar para revisão: a fresh check of the release first, then the
 * submission, which the database accepts only on that passing check. A
 * refusal carries the check, so the portal can show what failed without
 * asking again. A recent sign-in, and an email to the owner.
 */
export const POST = apiRoute({
  sessionOnly: true,
  recentSignIn: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const releaseId = releaseIdFrom(request);
    const { target, declared } = await db(async (client) => ({
      declared: declaredOf(await readOwnerView(client, appId), releaseId),
      target: await beginUrlCheck(client, appId, releaseId, "submit"),
    }));
    if (!target) throw arcadeFailure("release_not_found");
    await runOpenedCheck(appId, target, declared);

    let view;
    try {
      view = await db(async (client) => {
        await submitRelease(client, appId, releaseId, target.check_id);
        return readOwnerView(client, appId);
      });
    } catch (error) {
      const refusal = arcadeRefusal(error);
      if (!refusal) throw error;
      const after = await db((client) => readOwnerView(client, appId)).catch(
        () => null,
      );
      throw new ApiFailure(refusal.code, refusal.detail, {
        ...refusal.extra,
        check: releaseCheck(after, releaseId),
      });
    }

    const release = view?.releases.find((one) => one.id === releaseId);
    if (!release)
      throw new ApiFailure("internal", "The release could not be read.");
    void sendArcadeMail(
      appId,
      view?.listing.approved?.name ?? view?.slug ?? null,
      { kind: "release_submitted", release: release.number },
    );
    return { data: { release, check: releaseCheck(view, releaseId) } };
  },
});
