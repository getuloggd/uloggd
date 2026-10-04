import { apiRoute } from "@/server/api/route";
import { gameIds } from "@/features/games/server/api/game-ids";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What uloggd's community does with each game: counts of distinct people,
 * popularity and trending, rebuilt every few minutes from this site's own
 * activity (public.game_community_stats). Aggregates only; nobody is
 * identifiable from a count. No IGDB number is part of any of these.
 */
export const GET = apiRoute({
  public: true,
  scope: "catalog.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const ids = gameIds(request);
    return db(async (client) => ({
      data: (
        await client.query(
          `select igdb_id, rating_count, weighted_rating, review_count, library_count,
             playing_count, played_count, completed_count, wishlist_count, favorite_count,
             journey_count, session_count, list_count, popularity_score, trending_score,
             computed_at
           from public.game_community_stats where igdb_id = any($1::integer[])`,
          [ids],
        )
      ).rows,
    }));
  },
});
