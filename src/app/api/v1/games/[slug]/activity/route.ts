import { ApiFailure, apiRoute } from "@/server/api/route";
import { activityInput } from "@/features/activity/server/api/activity-input";
import { readActivity } from "@/features/activity/server/api/activity-read";
import { readGameSessionTotals } from "@/features/activity/server/api/game-session-totals";
import { getGameBySlug } from "@/integrations/igdb/igdb";
import { segmentBefore } from "@/server/api/path";
import { series } from "@/features/series/server/api/series";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const game = await getGameBySlug(
      segmentBefore(request, 1, "game slug", /^[a-z0-9-]{1,200}$/),
    );
    if (!game) throw new ApiFailure("not_found", "No game with that slug.");
    const options = activityInput(request);
    return db(async (client) => {
      const [data, totals] = await series(
        () =>
          readActivity(client, identity?.profileId ?? null, {
            ...options,
            gameId: game.id,
          }),
        () =>
          readGameSessionTotals(
            client,
            game.id,
            options.profileId ?? null,
            options.profileIds ?? null,
          ),
      );
      return { data, ...totals };
    });
  },
});
