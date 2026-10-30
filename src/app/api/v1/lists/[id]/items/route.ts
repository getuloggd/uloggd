import {
  jsonBody,
  optionalInt,
  requireInt,
  requireSlug,
} from "@/server/api/body";
import { listRefusal } from "@/features/lists/server/api/list-refusals";
import { LIST_ID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = apiRoute({
  scope: "lists.write",
  bucket: "write",
  status: 201,
  refusal: listRefusal,
  handle: async ({ request, db }) => {
    const listRef = segmentBefore(request, 1, "list id", LIST_ID);
    const body = await jsonBody(request);
    const gameId = requireInt(body, "igdb_id");
    const slug = requireSlug(body, "game_slug");
    // A bingo card's cell, for an editor who chose where the game goes. The
    // centre and anything that is not a card are the database's to refuse.
    const cell = optionalInt(body, "cell", 0, 24);

    return await db(async (client) => {
      const { rows: lists } = await client.query(
        `select id from public.game_lists
          where id::text = $1 or public_id = $1
          limit 1`,
        [listRef],
      );
      const list = lists[0];
      if (!list) throw new ApiFailure("not_found", "No list with that id.");

      // Without a cell, the one way in for every kind: a card takes the game
      // into its first free cell there.
      if (cell === null)
        await client.query(
          `select public.add_game_to_list(
             target_list => $1, game_id => $2, game_slug => $3)`,
          [list.id, gameId, slug],
        );
      else
        await client.query(
          `select public.add_game_to_bingo(
             target_list => $1, game_id => $2, game_slug => $3,
             target_cell => $4)`,
          [list.id, gameId, slug, cell],
        );

      const { rows } = await client.query(
        `select id, igdb_id, game_slug, position, cell, note, mark_mode,
                mark_color, created_at
           from public.game_list_items
          where list_id = $1 and igdb_id = $2
          limit 1`,
        [list.id, gameId],
      );
      return { data: rows[0] ?? null };
    });
  },
});
