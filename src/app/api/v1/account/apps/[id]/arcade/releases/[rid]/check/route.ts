import { apiRoute } from "@/server/api/route";
import { readOwnerView } from "@/features/arcade/server/readers";
import { beginUrlCheck } from "@/features/arcade/server/arcade-calls";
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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Verificar URL: fetches the release's URL now, from this replica, and says
 * what the checker saw. The database opens the check (and counts it against
 * the day's 20), names the URL from the release itself, and alone records
 * the result.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const releaseId = releaseIdFrom(request);
    const { target, declared } = await db(async (client) => ({
      declared: declaredOf(await readOwnerView(client, appId), releaseId),
      target: await beginUrlCheck(client, appId, releaseId, "manual"),
    }));
    if (!target) throw arcadeFailure("release_not_found");
    await runOpenedCheck(appId, target, declared);
    const view = await db((client) => readOwnerView(client, appId));
    return { data: { check: releaseCheck(view, releaseId) } };
  },
});
