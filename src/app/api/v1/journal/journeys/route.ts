import {
  jsonBody,
  optionalText,
  requireInt,
  requireSlug,
} from "@/server/api/body";
import { ownedCollection } from "@/features/lists/server/api/collection";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = ownedCollection({
  game: true,
  scope: "journal.read",
  table: "journeys",
  // The run's own state and dates too: the game page's diary summary shows
  // the dates written on the run before any it works out from sessions.
  columns:
    "id, public_id, igdb_id, game_slug, title, status, started_on, finished_on, created_at, updated_at",
  order: "created_at desc, id desc",
});

export const POST = apiRoute({
  scope: "journal.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const gameId = requireInt(body, "igdb_id");
    const slug = requireSlug(body, "game_slug");
    const title = optionalText(body, "title", 120);
    if (!title || !title.trim())
      throw new ApiFailure("invalid_request", "title is required.");

    const created = await db(async (client) => {
      const { rows } = await client.query(
        `select id, public_id, igdb_id, game_slug, title, created_at, updated_at
           from public.create_journey(
             game_id => $1, game_slug => $2, journey_title => $3)`,
        [gameId, slug, title.trim()],
      );
      return rows[0];
    });

    return { data: created };
  },
});
