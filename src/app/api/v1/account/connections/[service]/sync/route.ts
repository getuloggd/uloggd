import { segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  XBOX_SYNC_INTERVAL_MS,
  type XboxSyncOutcome,
} from "@/features/connections/xbox-connection";
import { readXboxConnection } from "@/features/connections/server/xbox-connection";
import { syncXbox } from "@/features/connections/server/xbox-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reads the linked Xbox account again with the stored grant, bringing the
 * Gamertag and picture up to date. Answers the link as it now stands and what
 * the sync did (`outcome`); a grant Microsoft no longer accepts is the
 * outcome `reconnect`, not an error, because the link itself is still there.
 *
 * At most once a minute per account: a second press inside that window
 * answers `recent` without asking Microsoft.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  handle: async ({ request, identity, db }) => {
    segmentBefore(request, 1, "service", /^xbox$/);
    if (identity.kind !== "session")
      throw new ApiFailure("forbidden", "A signed-in session is required.");
    const before = await db((client) => readXboxConnection(client));
    if (!before)
      throw new ApiFailure("not_found", "No Xbox account is linked.");

    let outcome: XboxSyncOutcome;
    if (Date.now() - Date.parse(before.synced_at) < XBOX_SYNC_INTERVAL_MS)
      outcome = "recent";
    else
      outcome = await syncXbox({
        id: identity.profileId,
        mfaVerified: identity.mfaVerified,
        passkeyVerified: identity.passkeyVerified,
      });

    const after =
      outcome === "recent"
        ? before
        : await db((client) => readXboxConnection(client));
    return { data: { connection: after, outcome } };
  },
});
