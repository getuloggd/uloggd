import { apiRoute } from "@/server/api/route";
import { violationRequestSchema } from "@/features/arcade/contracts";
import { readPlayRole } from "@/features/arcade/server/readers";
import { bodyOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";
import { recallPlay } from "@/features/arcade/server/play-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reports already heard, by account, instance and kind; a bounded memory. */
const seen = new Set<string>();
const SEEN_MAX = 5_000;

/**
 * What the host saw a frame try: a blocked navigation, a flood, a failed
 * handshake. Signals for staff only (`arcade.md` 4.4): logged once per
 * account, instance and kind on this replica, and never enough on its own to
 * hide a game, since a player's own browser can produce any of them.
 *
 * Only about the caller's own play, and with the caller named: a signal
 * staff read is otherwise one any account could write about any game, as
 * often as it liked, with nothing to tell it from a real one. A report about
 * a play that is not the caller's is answered the same and logged nowhere.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }) => {
    const asked = await bodyOf(request, violationRequestSchema);
    const key = `${identity.profileId}:${asked.instance_id}:${asked.kind}`;
    if (seen.has(key)) return new Response(null, { status: 204 });
    const own =
      (await recallPlay(asked.instance_id, identity.profileId, null)) !==
        null ||
      (await db((client) => readPlayRole(client, asked.instance_id))) !== null;
    // Remembered only once logged: invented instance ids would otherwise
    // fill the memory and empty it early, and real repeats be logged again.
    if (!own) return new Response(null, { status: 204 });
    if (seen.size >= SEEN_MAX) seen.clear();
    seen.add(key);
    console.warn("arcade.violation", {
      profile_id: identity.profileId,
      instance_id: asked.instance_id,
      kind: asked.kind,
      detail: asked.detail ?? null,
    });
    return new Response(null, { status: 204 });
  },
});
