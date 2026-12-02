import {
  readContent,
  readContentContext,
} from "@/features/activity/server/api/content-read";
import type { ScreenshotRecord } from "@/features/activity/content-types";
import {
  screenshotKindColumns,
  withScreenshotKind,
} from "@/features/activity/server/api/screenshot-kind";
import {
  clearing,
  jsonBody,
  optionalBool,
  optionalOneOf,
  optionalTrimmedText,
  optionalUuid,
} from "@/server/api/body";
import { applyCommentsScope } from "@/features/comments/server/api/comments";
import { VISIBILITIES } from "@/server/api/enums";
import { lastSegment, UUID } from "@/server/api/path";
import { plainTextField } from "@/server/api/plain-text-field";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = apiRoute({
  scope: "screenshots.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = lastSegment(request, "screenshot id", UUID);

    // The transaction queues cleanup. Shared references and failed deletes
    // are checked by the backend worker after commit.
    const removed = await db(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        "delete from public.screenshots where id = $1 returning id",
        [id],
      );
      return { found: rows.length > 0 };
    });

    if (!removed.found)
      throw new ApiFailure("not_found", "No screenshot of yours with that id.");

    return { data: { id, deleted: true } };
  },
});

export const PATCH = apiRoute({
  scope: "screenshots.write",
  bucket: "write",
  handle: async ({ request, identity, db }) => {
    const id = lastSegment(request, "screenshot id", UUID);
    const body = await jsonBody(request);

    // As screenshots_description_check counts it: 2200 code points once
    // trimmed, and the trimmed text is what is stored.
    const description = optionalTrimmedText(body, "description", 2200);
    // An empty description takes it away. Leaving the field out, or null,
    // keeps it, as everywhere in this API, so no client that sends null for
    // "unchanged" loses a description. An empty text used to reach the
    // column's check and be refused, so a description once written could
    // never be removed.
    const clearDescription = description === "";
    const spoilers = optionalBool(body, "contains_spoilers");
    const sensitive = optionalBool(body, "sensitive");
    const visibility = optionalOneOf(body, "visibility", VISIBILITIES);
    // The gallery folder (migration 0144): an id moves the item into it,
    // null takes it back to the root. Filing is not an edit of the item, so
    // a move alone leaves updated_at as it was.
    const folder = optionalUuid(body, "folder_id");
    const moving = folder !== null || clearing(body, "folder_id");
    const editing =
      description !== null ||
      spoilers !== null ||
      sensitive !== null ||
      visibility !== null ||
      body.comments_scope !== undefined;

    if (!editing && !moving)
      throw new ApiFailure(
        "invalid_request",
        "Send at least one of description, contains_spoilers, sensitive, visibility, comments_scope or folder_id.",
      );

    // No definer function for this one: the website edits the row directly and
    // row level security is what decides, so this does the same rather than
    // inventing a second way in.
    const saved = await db(async (client) => {
      // Only a folder of the caller's own: a visitor can read somebody's
      // folder that holds a public item, and the key would refuse it with
      // an error that is not an answer.
      if (folder) {
        const { rows: owned } = await client.query(
          `select 1 from public.gallery_folders
            where id = $1 and profile_id = $2`,
          [folder, identity.profileId],
        );
        if (!owned[0])
          throw new ApiFailure("not_found", "No folder of yours with that id.");
      }
      if (editing) await applyCommentsScope(client, "screenshot", id, body);
      const { rows } = await client.query(
        `update public.screenshots
            set description = case when $6::boolean then null
                                  else coalesce($2, description) end,
                contains_spoilers = coalesce($3, contains_spoilers),
                sensitive = coalesce($4, sensitive),
                visibility = coalesce($5::public."Visibility", visibility),
                folder_id = case when $7::boolean then $8::uuid else folder_id end,
                updated_at = case when $9::boolean then now() else updated_at end
          where id = $1 and deleted_at is null
        returning id, public_id, igdb_id, game_slug, description, image_url,
                  thumbnail_url, thumbnail_width, thumbnail_height,
                  width, height, contains_spoilers, sensitive, visibility,
                  comments_scope, updated_at, folder_id, ${screenshotKindColumns()}`,
        [
          id,
          description || null,
          spoilers,
          sensitive,
          visibility,
          clearDescription,
          moving,
          folder,
          editing,
        ],
      );
      return rows[0] ? withScreenshotKind(rows[0]) : null;
    });

    if (!saved)
      throw new ApiFailure("not_found", "No screenshot of yours with that id.");
    return { data: saved };
  },
});

export const GET = apiRoute({
  public: true,
  scope: "screenshots.read",
  bucket: "read",
  handle: async ({ request, identity, db }) =>
    db(async (client) => {
      const id = decodeURIComponent(
        new URL(request.url).pathname.split("/").pop() ?? "",
      );
      // A shot or a clip: the row's media kind becomes `kind`, and a clip
      // carries its video beside the poster in image_url. The description's
      // words come beside it for a picture's `alt` drawn in the browser (the
      // profile's image block), where Markdown is not read.
      const shot = withScreenshotKind(
        await readContent<ScreenshotRecord>(client, "screenshot", id),
      );
      const data: ScreenshotRecord = {
        ...shot,
        description_text: plainTextField(shot.description, "caption"),
      };
      const context = await readContentContext(
        client,
        identity?.profileId ?? null,
        "screenshot",
        data,
      );

      return { data, context };
    }),
});
