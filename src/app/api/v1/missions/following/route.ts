import { apiRoute } from "@/server/api/route";
import { readMissionFollowing } from "@/features/missions/server/mission-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller and the people they follow, ranked by mission streak and then
 * by the daily missions done this week. Numbers about people the caller
 * already follows and may see, never a ranking of everybody.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: ({ db }) =>
    db(async (client) => ({ data: await readMissionFollowing(client) })),
});
