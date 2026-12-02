import { jsonBody, optionalInt, optionalText } from "@/server/api/body";
import { lastSegment } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";

/** A uuid or the short id an address carries. */
const FOLDER_ID = /^[0-9a-zA-Z-]{8,64}$/;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Renames a gallery folder, or moves it in the owner's own order.
 *
 * The owner's rows only, through row-level security: somebody else's folder
 * is not found rather than refused. The `profile_id` in the statement keeps
 * a folder a visitor can read (it holds something public) out of reach too.
 */
export const PATCH = apiRoute({
  scope: "screenshots.write",
  bucket: "write",
  handle: async ({ request, identity, db }) => {
    const id = lastSegment(request, "folder id", FOLDER_ID);
    const body = await jsonBody(request);
    const name = optionalText(body, "name", 60);
    const position = optionalInt(body, "position", 0, 999);
    if (name === null && position === null)
      throw new ApiFailure("invalid_request", "Send name or position.");
    if (name !== null && !name.trim())
      throw new ApiFailure("invalid_request", "name cannot be empty.");

    return await db(async (client) => {
      const { rows } = await client.query(
        `update public.gallery_folders
            set name = coalesce($3, name), position = coalesce($4, position)
          where (id::text = $1 or public_id = $1) and profile_id = $2
          returning id, public_id, name, position, created_at`,
        [id, identity.profileId, name?.trim() ?? null, position],
      );
      if (!rows[0])
        throw new ApiFailure("not_found", "No folder of yours with that id.");
      return { data: rows[0] };
    });
  },
});

/**
 * Deletes a gallery folder. What was in it goes back to the gallery's root
 * (the items' key is `on delete set null`): tidying a shelf is not throwing
 * out what was on it.
 */
export const DELETE = apiRoute({
  scope: "screenshots.write",
  bucket: "write",
  handle: async ({ request, identity, db }) => {
    const id = lastSegment(request, "folder id", FOLDER_ID);
    return await db(async (client) => {
      const { rows } = await client.query(
        `delete from public.gallery_folders
          where (id::text = $1 or public_id = $1) and profile_id = $2
          returning id`,
        [id, identity.profileId],
      );
      if (!rows[0])
        throw new ApiFailure("not_found", "No folder of yours with that id.");
      return { data: { id: rows[0].id, deleted: true } };
    });
  },
});
