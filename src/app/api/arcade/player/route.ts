import { apiRoute } from "@/server/api/route";
import { playerQuerySchema } from "@/features/arcade/contracts";
import { readPlayer } from "@/features/arcade/server/readers";
import { queryOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `getPlayer`: the pairwise id and the nickname the game may know, for the
 * caller's own play with `identify`. Unverified by design; a game's server
 * asks for a token instead.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const { instance_id } = queryOf(request, playerQuerySchema);
    const player = await db((client) => readPlayer(client, instance_id));
    return { id: player.id, nickname: player.nickname };
  },
});
