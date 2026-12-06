import "server-only";
import type { PoolClient } from "pg";
import { readRows } from "@/server/api/read";
import { getGamesByIds, type Game } from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { series } from "@/features/series/server/api/series";
import type { LibraryStatus } from "@/features/games/game-status";
import { PYRAMID_ROWS, type TierShape } from "@/features/lists/lists-types";

export type TierlistTier = {
  id: string;
  label: string;
  color: string;
  position: number;
  /**
   * How many games the row holds: k for the k-th row of a pyramid (by
   * position, then id, as save_tierlist counts), null on a rows board,
   * which has no limit per row.
   */
  capacity: number | null;
};

/**
 * Where a pool game stands in the editor's library, for the pool's filter
 * to hide a shelf (the backlog, what is shelved). Only on the pool's games.
 */
export type TierlistPoolShelf = {
  status: LibraryStatus;
  backlog: boolean;
  wishlist: boolean;
};

export type TierlistGame = {
  igdbId: number;
  slug: string;
  name: string;
  coverUrl: string;
  fallbackUrl: string;
  releaseTimestamp: number | null;
  shelf?: TierlistPoolShelf;
};

export type TierlistItem = TierlistGame & {
  tierId: string;
  position: number;
  /**
   * Placed from the catalogue rather than from an editor's library: it stays
   * on the board until an editor takes it off, whatever the libraries hold
   * (0142). Only in an editor's read (`includePool`), where it tells the
   * editor that moving it back to the pool takes it away.
   */
  fromCatalog?: boolean;
};

export type TierlistData = {
  /** ROWS, or PYRAMID: five rows, the k-th holding at most k games. */
  tierShape: TierShape;
  tiers: TierlistTier[];
  items: TierlistItem[];
  /** Owner's library games not placed in any tier, the editor's pool. */
  pool: TierlistGame[];
  /**
   * The library games the editor took out of this board's pool (0149), so
   * the editor can put them back. Only in an editor's read (`includePool`).
   */
  hiddenPool?: TierlistGame[];
  /** Distinct games actually shown, after the library filter. */
  rankedCount: number;
  /** How many times the board has been saved (0157). */
  revision: number;
};

type TierRow = { id: string; label: string; color: string; position: number };
type PoolRow = {
  igdb_id: number;
  status: LibraryStatus;
  backlog: boolean;
  wishlist: boolean;
};
type ItemRow = {
  tier_id: string;
  igdb_id: number;
  game_slug: string;
  position: number;
  from_catalog?: boolean;
};

/**
 * Reads a tierlist and reconciles it with the editors' current libraries. A
 * game that has left every one of them is dropped from the board even if it
 * still sits in a tier row, unless it was placed from the catalogue (0142,
 * `tierlist_live_ids`), and the leftover library games become the pool.
 * `includePool` is off for public viewers, who never see the owner's unranked
 * library. `shape` gives a pyramid's rows their capacities.
 */
export async function getTierlist(
  client: PoolClient,
  listId: string,
  ownerId: string,
  options: { includePool: boolean; shape?: TierShape } = {
    includePool: false,
  },
): Promise<TierlistData> {
  const [
    { data: revisionRows },
    { data: tierRows },
    { data: itemRows },
    { data: liveIds },
    poolResult,
    hiddenResult,
  ] = await series(
    () =>
      // The board's revision (0157), read before the board: a save landing
      // between the two reads leaves the revision behind the board, and the
      // editor's next save is then refused and reloads, rather than
      // overwriting a change it never saw.
      readRows<{ board_revision: string }>(
        client,
        "select board_revision from public.game_lists where id = $1",
        [listId],
      ),
    () =>
      readRows(
        client,
        // Position, then id: the order save_tierlist counts a pyramid's rows
        // in, so the capacities below are the ones it enforces.
        "select id,label,color,position from public.tierlist_tiers where list_id = $1 order by position, id",
        [listId],
      ),
    () =>
      readRows(
        client,
        "select tier_id,igdb_id,game_slug,position,from_catalog from public.tierlist_items where list_id = $1",
        [listId],
      ),
    () =>
      // Reconciled with the owner's library through a definer function, so a
      // private library never blanks a public board for a viewer.
      readRows(
        client,
        "select public.tierlist_live_ids(target_list => $1) as igdb_id",
        [listId],
      ),
    () =>
      // Only the owner sees the pool, and only the owner can read their own
      // full library under RLS.
      options.includePool
        ? readRows<PoolRow>(
            client,
            "select igdb_id, status, backlog, wishlist from public.user_games where profile_id = $1",
            [ownerId],
          )
        : Promise.resolve({ data: null as PoolRow[] | null }),
    () =>
      // What this editor took out of this board's pool (0149), private to
      // them under its own policy.
      options.includePool
        ? readRows<{ igdb_id: number }>(
            client,
            "select igdb_id from public.tierlist_pool_hidden where list_id = $1 and profile_id = $2",
            [listId, ownerId],
          )
        : Promise.resolve({ data: null as { igdb_id: number }[] | null }),
  );

  const shape = options.shape ?? "ROWS";
  const tiers: TierlistTier[] = ((tierRows ?? []) as TierRow[]).map(
    (tier, index) => ({
      ...tier,
      capacity: shape === "PYRAMID" ? index + 1 : null,
    }),
  );
  const items = (itemRows ?? []) as ItemRow[];
  const libraryIds = new Set<number>(
    ((liveIds ?? []) as (number | { igdb_id: number })[]).map((row) =>
      typeof row === "number" ? row : row.igdb_id,
    ),
  );
  const libraryGames = poolResult.data ?? [];
  const shelves = new Map(
    libraryGames.map((game) => [
      game.igdb_id,
      {
        status: game.status,
        backlog: game.backlog,
        wishlist: game.wishlist,
      } satisfies TierlistPoolShelf,
    ]),
  );
  const hiddenIds = new Set(
    (hiddenResult.data ?? []).map((row) => row.igdb_id),
  );

  const liveItems = items.filter((item) => libraryIds.has(item.igdb_id));
  const tieredIds = new Set(liveItems.map((item) => item.igdb_id));
  const untiered = options.includePool
    ? libraryGames
        .map((game) => game.igdb_id)
        .filter((id) => !tieredIds.has(id))
    : [];
  const poolIds = untiered.filter((id) => !hiddenIds.has(id));
  const hiddenPoolIds = untiered.filter((id) => hiddenIds.has(id));

  const allIds = [
    ...new Set([...liveItems.map((i) => i.igdb_id), ...untiered]),
  ];
  const games = await getGamesByIds(allIds);
  const byId = new Map(games.map((game) => [game.id, game]));
  const toGame = (id: number, slug: string): TierlistGame | null => {
    const game: Game | undefined = byId.get(id);
    if (!game) return null;
    return {
      igdbId: id,
      slug: game.slug || slug,
      name: game.name,
      coverUrl: resolveGameCover(game.coverUrl, null),
      fallbackUrl: game.coverUrl,
      releaseTimestamp: game.releaseTimestamp,
    };
  };

  const resolvedItems: TierlistItem[] = liveItems.flatMap((item) => {
    const game = toGame(item.igdb_id, item.game_slug);
    return game
      ? [
          {
            ...game,
            tierId: item.tier_id,
            position: item.position,
            ...(options.includePool
              ? { fromCatalog: item.from_catalog === true }
              : {}),
          },
        ]
      : [];
  });
  resolvedItems.sort((a, b) => a.position - b.position);

  const poolOf = (ids: number[]) =>
    ids
      .flatMap((id) => {
        const game = byId.get(id);
        return game
          ? [{ ...toGame(id, game.slug)!, shelf: shelves.get(id) }]
          : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  const pool = poolOf(poolIds);

  return {
    tierShape: shape,
    tiers,
    items: resolvedItems,
    pool,
    ...(options.includePool ? { hiddenPool: poolOf(hiddenPoolIds) } : {}),
    rankedCount: new Set(resolvedItems.map((item) => item.igdbId)).size,
    revision: Number(revisionRows?.[0]?.board_revision ?? 0),
  };
}

export type TierlistPreviewRow = {
  label: string;
  color: string;
  covers: { url: string; fallbackUrl: string }[];
};

/**
 * Miniatures of several boards for the collection cards: each one's top tiers
 * as coloured rows with a few covers, plus its ranked count. Only games still
 * in the owner's library appear, matching what the board itself shows, and
 * empty tiers are dropped so a tiny card never shows blank rows.
 *
 * All the boards in one pass. This took one list at a time, three queries
 * each and a catalogue lookup, and a page of tierlist results waited on
 * seventy-two round trips in a row: measured, the tierlist search took over
 * three seconds to settle. Three queries and one lookup now, however many
 * boards are on the page.
 *
 * Twelve covers a tier, so the card's rows (`ListPreviewBoard`) fill its
 * width: a row of a 266px card holds about ten covers, and six left four
 * in ten of it bare. The card draws three tiers; the fourth stays in the
 * answer because the public list routes have always carried four, and an
 * answer only grows. The items were already read whole; what grows is the
 * catalogue lookup and the answer, from 24 covers a board to 48 at most
 * (about 7KB of addresses before compression).
 *
 * A pyramid (`pyramids`) keeps all of its five rows, empty ones included:
 * its miniature is the pyramid's outline, which an empty row is part of,
 * and five rows of at most five covers stay inside the limits above.
 */
export async function getTierlistPreviews(
  client: PoolClient,
  listIds: string[],
  {
    maxTiers = 4,
    maxCoversPerTier = 12,
    pyramids = new Set<string>(),
  }: {
    maxTiers?: number;
    maxCoversPerTier?: number;
    pyramids?: Set<string>;
  } = {},
): Promise<Map<string, { rows: TierlistPreviewRow[]; count: number }>> {
  const previews = new Map<
    string,
    { rows: TierlistPreviewRow[]; count: number }
  >();
  if (!listIds.length) return previews;

  const [{ data: tierRows }, { data: itemRows }, { data: liveRows }] =
    await series(
      () =>
        readRows<{
          list_id: string;
          id: string;
          label: string;
          color: string;
          position: number;
        }>(
          client,
          "select list_id,id,label,color,position from public.tierlist_tiers where list_id = any($1::uuid[]) order by list_id, position, id",
          [listIds],
        ),
      () =>
        readRows<ItemRow & { list_id: string }>(
          client,
          "select list_id,tier_id,igdb_id,position from public.tierlist_items where list_id = any($1::uuid[])",
          [listIds],
        ),
      () =>
        // Same definer path as the board, once per list inside one query: it
        // reconciles with the owner's reach, so a private library still
        // previews on a public list and nothing leaks that the list would not.
        readRows<{ list_id: string; igdb_id: number }>(
          client,
          `select board.list_id, live.igdb_id
             from unnest($1::uuid[]) as board(list_id)
             cross join lateral public.tierlist_live_ids(target_list => board.list_id) as live(igdb_id)`,
          [listIds],
        ),
    );

  const liveByList = new Map<string, Set<number>>();
  for (const row of liveRows) {
    const set = liveByList.get(row.list_id) ?? new Set<number>();
    set.add(Number(row.igdb_id));
    liveByList.set(row.list_id, set);
  }

  const shownByList = new Map<
    string,
    { tiers: { label: string; color: string; ids: number[] }[]; count: number }
  >();
  for (const listId of listIds) {
    const inLibrary = liveByList.get(listId) ?? new Set<number>();
    const byTier = new Map<string, number[]>();
    for (const item of itemRows
      .filter((item) => item.list_id === listId && inLibrary.has(item.igdb_id))
      .sort((a, b) => a.position - b.position)) {
      const bucket = byTier.get(item.tier_id);
      if (bucket) bucket.push(item.igdb_id);
      else byTier.set(item.tier_id, [item.igdb_id]);
    }
    const pyramid = pyramids.has(listId);
    shownByList.set(listId, {
      count: new Set([...byTier.values()].flat()).size,
      tiers: tierRows
        .filter((tier) => tier.list_id === listId)
        .filter((tier) => pyramid || (byTier.get(tier.id)?.length ?? 0) > 0)
        .slice(0, pyramid ? PYRAMID_ROWS : maxTiers)
        .map((tier) => ({
          label: tier.label,
          color: tier.color,
          ids: (byTier.get(tier.id) ?? []).slice(0, maxCoversPerTier),
        })),
    });
  }

  const allIds = [
    ...new Set(
      [...shownByList.values()].flatMap((shown) =>
        shown.tiers.flatMap((tier) => tier.ids),
      ),
    ),
  ];
  const games = allIds.length ? await getGamesByIds(allIds) : [];
  const byId = new Map(games.map((game) => [game.id, game]));

  for (const [listId, shown] of shownByList)
    previews.set(listId, {
      count: shown.count,
      rows: shown.tiers.map((tier) => ({
        label: tier.label,
        color: tier.color,
        covers: tier.ids.flatMap((id) => {
          const game = byId.get(id);
          return game
            ? [
                {
                  url: resolveGameCover(game.coverUrl, null),
                  fallbackUrl: game.coverUrl,
                },
              ]
            : [];
        }),
      })),
    });
  return previews;
}
