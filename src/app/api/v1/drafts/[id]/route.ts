import { jsonBody, optionalText } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { contentKey } from "@/shared/utils/public-id";
import { scheduleMediaCleanup } from "@/server/media/media-cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHAPE =
  "id, public_id, kind, title, igdb_id, game_slug, payload, image_url, image_width, image_height, updated_at";

function draftKey(request: Request) {
  const key = contentKey(
    decodeURIComponent(new URL(request.url).pathname.split("/").pop() ?? ""),
  );
  if (!key) throw new ApiFailure("invalid_request", "That is not a draft id.");
  return key;
}

/** One composer draft, its owner's alone. */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const key = draftKey(request);
    return db(async (client) => {
      const { rows } = await client.query(
        `select ${SHAPE} from public.drafts where ${key[0]} = $1`,
        [key[1]],
      );
      if (!rows[0])
        throw new ApiFailure("not_found", "No draft of yours with that id.");
      return { data: rows[0] };
    });
  },
});

/** Saving again: the title and what the composer had on screen. */
export const PATCH = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const key = draftKey(request);
    const body = await jsonBody(request);
    const payload = body.payload;
    if (
      payload !== undefined &&
      (!payload || typeof payload !== "object" || Array.isArray(payload))
    )
      throw new ApiFailure("invalid_request", "payload must be an object.");
    const title = optionalText(body, "title", 200);
    return db(async (client) => {
      const { rows } = await client.query(
        `update public.drafts set
           title = coalesce($2, title),
           payload = coalesce($3::jsonb, payload)
         where ${key[0]} = $1
         returning ${SHAPE}`,
        [
          key[1],
          title === null ? null : title.trim(),
          payload === undefined ? null : JSON.stringify(payload),
        ],
      );
      if (!rows[0])
        throw new ApiFailure("not_found", "No draft of yours with that id.");
      return { data: rows[0] };
    });
  },
});

/** Throwing one away, or clearing it after it was published. */
export const DELETE = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const key = draftKey(request);
    const removed = await db(async (client) => {
      const { rowCount } = await client.query(
        `delete from public.drafts where ${key[0]} = $1`,
        [key[1]],
      );
      return rowCount ?? 0;
    });
    if (!removed)
      throw new ApiFailure("not_found", "No draft of yours with that id.");
    // A screenshot draft's image goes to the deletion queue with the row; it is
    // kept if the screenshot it became still points at it.
    scheduleMediaCleanup();
    return { data: { deleted: true } };
  },
});
