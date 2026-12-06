import { lastSegment } from "@/server/api/path";
import { apiRoute } from "@/server/api/route";
import { readXboxConnection } from "@/features/connections/server/xbox-connection";
import { forgetXboxPresence } from "@/features/connections/server/xbox-presence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Xbox link as its owner sees it: XUID, Gamertag, status and when it was
 * linked and last synced, or null. Twitch and Steam need no read of their
 * own (they are columns of the profile); Xbox keeps its link apart, so it
 * has one. Never a token.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  handle: async ({ request, db }) => {
    lastSegment(request, "service", /^xbox$/);
    return { data: await db((client) => readXboxConnection(client)) };
  },
});

/**
 * Letting go of a linked account.
 *
 * Only the undoing. Linking one is an OAuth round trip that has to come back
 * to a page, so it starts and ends in the browser and never passes through
 * here; forgetting one is a single write and belongs where the writes are.
 *
 * Xbox also keeps the player's sealed XSTS token and last presence answer in
 * Redis; they belong to the link just removed, so they go with it rather than
 * waiting to lapse. That is best effort: the link is already gone.
 */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  handle: async ({ request, db, identity }) => {
    const service = lastSegment(request, "service", /^(twitch|steam|xbox)$/);
    await db((client) => client.query(`select public.disconnect_${service}()`));
    if (service === "xbox") await forgetXboxPresence(identity.profileId);
    return { data: { service, connected: false } };
  },
});
