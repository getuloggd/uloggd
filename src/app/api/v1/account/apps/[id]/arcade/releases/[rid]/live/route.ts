import { ApiFailure, apiRoute } from "@/server/api/route";
import { readOwnerView } from "@/features/arcade/server/readers";
import {
  beginUrlCheck,
  setLiveRelease,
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
import { forgetArcadeApp } from "@/features/arcade/server/playability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tornar ao vivo, and rolling back to the previous live release: a fresh
 * check that must pass, then the switch, which the database allows only
 * with that check, an approval at most 90 days old, the same provider as at
 * approval and, for a rollback, the immediately previous release. The
 * caches are forgotten at once so the next player document pins the new
 * origin, and the owner is emailed.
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
      target: await beginUrlCheck(client, appId, releaseId, "make_live"),
    }));
    if (!target) throw arcadeFailure("release_not_found");
    await runOpenedCheck(appId, target, declared);

    let switched;
    try {
      switched = await db(async (client) => {
        const before = await readOwnerView(client, appId);
        await setLiveRelease(client, appId, releaseId, target.check_id);
        return {
          rollback: before?.previous_live_release_id === releaseId,
          view: await readOwnerView(client, appId),
        };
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

    const { view, rollback } = switched;
    if (!view) throw new ApiFailure("internal", "The game could not be read.");
    await forgetArcadeApp(appId, view.slug);
    void sendArcadeMail(appId, view.listing.approved?.name ?? view.slug, {
      kind: "release_live",
      release:
        view.releases.find((one) => one.id === releaseId)?.number ?? null,
      rollback,
    });
    return { data: { app: view, check: releaseCheck(view, releaseId) } };
  },
});
