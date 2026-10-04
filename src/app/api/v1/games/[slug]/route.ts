import { getGamesBySlugs } from "@/integrations/igdb/igdb";
import { publicGame } from "@/server/api/shapes";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiRoute({
  scope: "catalog.read",
  bucket: "catalog",
  handle: async ({ request, db }) => {
    const slug = decodeURIComponent(
      new URL(request.url).pathname.split("/").pop() ?? "",
    ).toLowerCase();

    if (!/^[a-z0-9-]{1,80}$/.test(slug))
      throw new ApiFailure("invalid_request", "That is not a game slug.");

    const [game] = await getGamesBySlugs([slug]);
    if (!game) throw new ApiFailure("not_found", "No game with that slug.");

    const rating = (
      await db((client) =>
        client.query<{ rating: number; rating_count: string }>(
          "select rating, rating_count from public.get_community_game_ratings(game_ids => $1::integer[])",
          [[game.id]],
        ),
      )
    ).rows[0];
    return {
      data: publicGame(
        game,
        rating
          ? {
              rating: Number(rating.rating),
              count: Number(rating.rating_count),
            }
          : undefined,
      ),
    };
  },
});
