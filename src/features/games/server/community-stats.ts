import "server-only";
import { serverApi, settleServer } from "@/server/api/api-server";

/** uloggd's own activity counts for a game (distinct people, never IGDB). */
export type CommunityGameStats = {
  libraryCount: number;
  playingCount: number;
  completedCount: number;
  wishlistCount: number;
  favoriteCount: number;
  reviewCount: number;
  popularityScore: number;
  trendingScore: number;
  /** uloggd's median time to finish, from five public libraries on. */
  completion: { players: number; minutes: number } | null;
};

export async function getCommunityGameStats(
  gameIds: number[],
): Promise<Map<number, CommunityGameStats>> {
  const ids = [...new Set(gameIds.filter((id) => id > 0))].slice(0, 200);
  if (!ids.length) return new Map();
  const { data: response } = await settleServer(
    serverApi.get<{
      data: {
        igdb_id: number;
        library_count: number;
        playing_count: number;
        completed_count: number;
        wishlist_count: number;
        favorite_count: number;
        review_count: number;
        popularity_score: number;
        trending_score: number;
        completion_players: number | null;
        completion_minutes: number | null;
      }[];
    }>("/games/stats?ids=" + ids.join(",")),
  );
  return new Map(
    (response?.data ?? []).map((row) => [
      Number(row.igdb_id),
      {
        libraryCount: Number(row.library_count),
        playingCount: Number(row.playing_count),
        completedCount: Number(row.completed_count),
        wishlistCount: Number(row.wishlist_count),
        favoriteCount: Number(row.favorite_count),
        reviewCount: Number(row.review_count),
        popularityScore: Number(row.popularity_score),
        trendingScore: Number(row.trending_score),
        completion:
          row.completion_players && row.completion_minutes
            ? {
                players: Number(row.completion_players),
                minutes: Number(row.completion_minutes),
              }
            : null,
      },
    ]),
  );
}
