import { apiRoute } from "@/server/api/route";
import { gameIds } from "@/features/games/server/api/game-ids";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What uloggd's community does with each game: counts of distinct people,
 * popularity and trending, rebuilt every few minutes from this site's own
 * activity (public.game_community_stats), and the median time to finish
 * from five public libraries on (public.game_completion_times). Aggregates
 * only; nobody is identifiable from a count or a median. No IGDB number is
 * part of any of these.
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
          `select s.igdb_id, s.rating_count, s.weighted_rating, s.review_count, s.library_count,
             s.playing_count, s.played_count, s.completed_count, s.wishlist_count, s.favorite_count,
             s.journey_count, s.session_count, s.list_count, s.popularity_score, s.trending_score,
             t.players as completion_players, t.median_minutes as completion_minutes,
             s.computed_at
           from public.game_community_stats s
           left join public.game_completion_times t on t.igdb_id = s.igdb_id
           where s.igdb_id = any($1::integer[])`,
          [ids],
        )
      ).rows,
    }));
  },
});
