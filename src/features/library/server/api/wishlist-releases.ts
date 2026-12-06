import "server-only";
import type { PoolClient } from "pg";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { isExactReleaseDay } from "@/features/library/release-calendar";

/** The caller's own state for the game, as a game card draws it. */
export type WishlistReleaseState = {
  status:
    "WISHLIST" | "BACKLOG" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD";
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  liked: boolean;
  quick_rating: number | null;
  custom_cover_url: string | null;
};

/** One wishlisted game still to come, as the releases calendar draws it. */
export type WishlistRelease = {
  igdb_id: number;
  name: string;
  slug: string;
  cover_url: string;
  /** IGDB's first release date, seconds at UTC midnight; null when none. */
  release_date: number | null;
  /** False for a year's or a quarter's placeholder date (release-calendar.ts). */
  exact_day: boolean;
  state: WishlistReleaseState;
};

/** The most a wishlist is read for its calendar, newest additions first. */
const LIMIT = 500;

/**
 * The caller's wishlisted games that are not out yet, or have no real day:
 * the wishlist from user_games (the flag, or the status that came before
 * it), the dates from the catalogue. A game already out is left off.
 */
export async function readWishlistReleases(
  client: PoolClient,
  profileId: string,
  nowMs = Date.now(),
): Promise<WishlistRelease[]> {
  const { rows } = await client.query<
    { igdb_id: number } & WishlistReleaseState
  >(
    `select igdb_id, status, playing, backlog, wishlist, liked, quick_rating,
            custom_cover_url
       from public.user_games
      where profile_id = $1 and (wishlist or status = 'WISHLIST')
      order by created_at desc
      limit ${LIMIT}`,
    [profileId],
  );
  if (!rows.length) return [];
  const today = Math.floor(nowMs / 86_400_000) * 86_400;
  const states = new Map(
    rows.map(({ igdb_id, ...state }) => [Number(igdb_id), state]),
  );
  const games = await getGamesByIds([...states.keys()]);
  return games
    .map((game) => ({
      igdb_id: game.id,
      name: game.name,
      slug: game.slug,
      cover_url: game.coverUrl,
      release_date: game.releaseTimestamp,
      exact_day: isExactReleaseDay(game.releaseTimestamp),
      state: states.get(game.id) as WishlistReleaseState,
    }))
    .filter(
      (game) =>
        game.release_date === null ||
        game.release_date >= today ||
        !game.exact_day,
    );
}
