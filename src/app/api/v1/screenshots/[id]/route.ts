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
  jsonBody,
  optionalBool,
  optionalOneOf,
  optionalTrimmedText,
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
  handle: async ({ request, db }) => {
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

    if (
      description === null &&
      spoilers === null &&
      sensitive === null &&
      visibility === null &&
      body.comments_scope === undefined
    )
      throw new ApiFailure(
        "invalid_request",
        "Send at least one of description, contains_spoilers, sensitive, visibility or comments_scope.",
      );

    // No definer function for this one: the website edits the row directly and
    // row level security is what decides, so this does the same rather than
    // inventing a second way in.
    const saved = await db(async (client) => {
      await applyCommentsScope(client, "screenshot", id, body);
      const { rows } = await client.query(
        `update public.screenshots
            set description = case when $6::boolean then null
                                  else coalesce($2, description) end,
                contains_spoilers = coalesce($3, contains_spoilers),
                sensitive = coalesce($4, sensitive),
                visibility = coalesce($5::public."Visibility", visibility),
                updated_at = now()
          where id = $1 and deleted_at is null
        returning id, public_id, igdb_id, game_slug, description, image_url,
                  thumbnail_url, thumbnail_width, thumbnail_height,
                  width, height, contains_spoilers, sensitive, visibility,
                  comments_scope, updated_at, ${screenshotKindColumns()}`,
        [
          id,
          description || null,
          spoilers,
          sensitive,
          visibility,
          clearDescription,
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
