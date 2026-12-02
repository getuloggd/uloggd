import { jsonBody, optionalInt, optionalText } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { readGalleryFolders } from "@/features/screenshots/server/gallery-folder-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller's gallery folders, with how many shots and clips are in each,
 * up to four covers, and what sits at the root.
 *
 * A folder is a heading over the author's own items and nothing else: it
 * carries no visibility, so filing a private shot does not publish it and
 * filing a public one does not hide it.
 */
export const GET = apiRoute({
  scope: "screenshots.read",
  bucket: "read",
  handle: ({ identity, db }) =>
    db((client) => readGalleryFolders(client, identity.profileId)),
});

/**
 * Makes a folder. A name already used is the folder that was meant, and is
 * answered with (`created: false`), as the list folders do. The hundredth
 * is the last (22023 `gallery_folder_limit`, from the database).
 */
export const POST = apiRoute({
  scope: "screenshots.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    const body = await jsonBody(request);
    const name = (optionalText(body, "name", 60) ?? "").trim();
    if (!name) throw new ApiFailure("invalid_request", "name is required.");
    const position = optionalInt(body, "position", 0, 999) ?? 0;

    return await db(async (client) => {
      const { rows } = await client.query(
        `insert into public.gallery_folders (profile_id, name, position)
         values ($1, $2, $3)
         on conflict (profile_id, name) do nothing
         returning id, public_id, name, position, created_at`,
        [identity.profileId, name, position],
      );
      if (rows[0]) return { data: rows[0], created: true };
      const { rows: already } = await client.query(
        `select id, public_id, name, position, created_at
           from public.gallery_folders
          where profile_id = $1 and name = $2`,
        [identity.profileId, name],
      );
      if (!already[0])
        throw new ApiFailure("conflict", "That folder could not be made.");
      return { data: already[0], created: false };
    });
  },
});
