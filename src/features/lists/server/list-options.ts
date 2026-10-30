import "server-only";
import { sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import type { AuthUser } from "@/server/auth/session";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import type { Visibility } from "@/features/privacy/visibility";

export type ListOption = {
  id: string;
  /** The list's address, for opening it from the picker. */
  publicId: string;
  name: string;
  containsGame: boolean;
  /** The row that holds this game, which is what removing it addresses. */
  itemId: string | null;
  /** How many games it holds; a bingo card is full at 24 (`BINGO_GAMES`). */
  count: number;
  kind: "COLLECTION" | "RANKED" | "BINGO";
  visibility: Visibility;
  /** Somebody else's list this account helps build, and whose it is. */
  shared: boolean;
  owner: string | null;
  /** The covers of its first games, for a preview of what the list is. */
  covers: string[];
};

/**
 * The lists a game can go into, for the add-to-list dialogs: the account's own,
 * then the shared lists it collaborates on, each with what makes it
 * recognisable at a glance (its first covers, kind, size and visibility). Read
 * under the account's own policies.
 *
 * Tier lists are left out. A tier list holds its games on its board, not in
 * `game_list_items`, so adding one here wrote a row the board never showed
 * and the picker then said "already in it" forever. The database refuses that
 * row now (migration 0116); the picker no longer offers the choice.
 *
 * Bingo cards are offered: adding puts the game in the card's first free
 * cell (`add_game_to_list`, 0142), and a full card refuses with reason
 * `card_full`, which the picker can foresee from `count`.
 */
export async function readOwnerListOptions(
  owner: AuthUser,
  gameId: number,
): Promise<ListOption[]> {
  type Row = {
    id: string;
    public_id: string;
    name: string;
    ranked: boolean;
    kind: string;
    visibility: Visibility;
    shared: boolean;
    owner: string | null;
    contains_game: boolean;
    item_id: string | null;
    count: number;
    preview: number[];
  };
  const rows = await ownedDatabase(owner, async (db) => {
    const result = await db.execute(sql`
      select l.id, l.public_id, l.name, l.ranked, l.kind, l.visibility,
        l.profile_id <> ${owner.id} as shared,
        (select p.username from public.profiles p where p.id = l.profile_id) as owner,
        exists(select 1 from public.game_list_items item
          where item.list_id = l.id and item.igdb_id = ${gameId}) as contains_game,
        (select item.id from public.game_list_items item
          where item.list_id = l.id and item.igdb_id = ${gameId}
          limit 1) as item_id,
        (select count(*)::int from public.game_list_items item where item.list_id = l.id) as count,
        array(select item.igdb_id from public.game_list_items item where item.list_id = l.id
          order by item.position asc, item.id asc limit 3) as preview
      from public.game_lists l
      where l.kind in ('COLLECTION', 'BINGO')
        and (l.profile_id = ${owner.id}
         or l.id in (select c.list_id from public.list_collaborators c where c.profile_id = ${owner.id}))
      order by (l.profile_id <> ${owner.id}), l.updated_at desc`);
    return result.rows as unknown as Row[];
  });
  const ids = [...new Set(rows.flatMap((row) => row.preview ?? []))];
  const games = ids.length ? await getGamesByIds(ids).catch(() => []) : [];
  const cover = new Map(games.map((game) => [game.id, game.coverUrl]));
  return rows.map((row) => ({
    id: row.id,
    publicId: row.public_id,
    name: row.name,
    containsGame: row.contains_game,
    itemId: row.item_id,
    count: row.count,
    // A card is never ranked, whatever an older build set on it.
    kind: row.kind === "BINGO" ? "BINGO" : row.ranked ? "RANKED" : "COLLECTION",
    visibility: row.visibility,
    shared: row.shared,
    owner: row.shared ? row.owner : null,
    covers: (row.preview ?? [])
      .map((id) => cover.get(id))
      .filter((url): url is string => Boolean(url)),
  }));
}
