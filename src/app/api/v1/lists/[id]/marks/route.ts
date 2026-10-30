import { jsonBody, optionalUuidList } from "@/server/api/body";
import { BINGO_GAMES } from "@/features/lists/lists-types";
import { listRefusal } from "@/features/lists/server/api/list-refusals";
import { LIST_ID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller's own marks on a bingo card, replaced whole.
 *
 * Every reader marks their own card, and nobody else sees those marks, the
 * card's owner included. The whole set at once, like the tiers: a toggle, a
 * "mark the ones I played" and a reset are all one call, and the database
 * writes only what changed. `set_bingo_marks` runs as the caller, so the
 * card is found through its own read policy and nothing here repeats it.
 */
export const PUT = apiRoute({
  scope: "lists.write",
  bucket: "write",
  refusal: listRefusal,
  handle: async ({ request, db }) => {
    const listRef = segmentBefore(request, 1, "list id", LIST_ID);
    const body = await jsonBody(request);
    const itemIds = optionalUuidList(body, "item_ids", BINGO_GAMES, 0);
    if (itemIds === null)
      throw new ApiFailure(
        "invalid_request",
        "item_ids is required: the ids of the card's items to mark, or [] for none.",
        { field: "item_ids" },
      );

    return await db(async (client) => {
      const { rows: lists } = await client.query<{ id: string }>(
        `select id from public.game_lists
          where id::text = $1 or public_id = $1
          limit 1`,
        [listRef],
      );
      const list = lists[0];
      if (!list) throw new ApiFailure("not_found", "No list with that id.");

      const { rows } = await client.query<{ item_ids: string[] }>(
        `select public.set_bingo_marks(
           target_list => $1, item_ids => $2::uuid[])::text[] as item_ids`,
        [list.id, itemIds],
      );
      return { data: { item_ids: rows[0]?.item_ids ?? [] } };
    });
  },
});
