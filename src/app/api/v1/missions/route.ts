import { apiRoute } from "@/server/api/route";
import { readMissions } from "@/features/missions/server/mission-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller's daily missions: today's three in São Paulo, what each has
 * recorded, when they renew, and the mission streak with its protections.
 * Yours alone: there is no way to read another person's. Nothing here marks
 * a mission done; only the writes themselves do, in the database.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: ({ identity, db }) =>
    db(async (client) => ({
      data: await readMissions(client, identity.profileId),
    })),
});
