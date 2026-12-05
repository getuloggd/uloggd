import "server-only";
import type { PoolClient } from "pg";

/**
 * Takes a game out of an editor's pool on one board, or puts it back
 * (0149). The game stays in the library; only this board's pool, for this
 * editor, stops offering it. Both directions are safe to repeat.
 *
 * As the caller: the table's own policies decide who may (an editor of the
 * board, on a tierlist) and its triggers the rate limit and the second
 * factor. `listId` is the board's uuid.
 */
export async function setPoolHidden(
  client: PoolClient,
  listId: string,
  igdbId: number,
  hidden: boolean,
) {
  if (hidden)
    await client.query(
      `insert into public.tierlist_pool_hidden (list_id, profile_id, igdb_id)
       values ($1, private.current_profile_id(), $2)
       on conflict do nothing`,
      [listId, igdbId],
    );
  else
    await client.query(
      `delete from public.tierlist_pool_hidden
        where list_id = $1 and profile_id = private.current_profile_id() and igdb_id = $2`,
      [listId, igdbId],
    );
  return { igdb_id: igdbId, hidden };
}
