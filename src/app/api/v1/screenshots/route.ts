import { publishScreenshot } from "@/features/media/server/media-records";
import type { Visibility } from "@/features/privacy/visibility";
import { rollbackMedia } from "@/server/media/media-cleanup";
import {
  processUserImage,
  IMAGE_MIME_TYPES,
  MAX_IMAGE_INPUT_BYTES,
  type ProcessedUserImage,
} from "@/server/media/user-image";
import { uploadImage } from "@/integrations/square/square-blob";
import { storeScreenshotThumbnail } from "@/server/media/screenshot-thumbnail";
import { ownedCollection } from "@/features/lists/server/api/collection";
import { VISIBILITIES } from "@/server/api/enums";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { classifyPublishedImage } from "@/server/media/server-image-screening";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = ownedCollection({
  scope: "screenshots.read",
  table: "screenshots",
  columns:
    "id, public_id, igdb_id, game_slug, description, image_url, thumbnail_url, thumbnail_width, thumbnail_height, width, height, contains_spoilers, sensitive, visibility, created_at, updated_at",
  also: "deleted_at is null",
  order: "created_at desc, id desc",
});

const ACCEPTED = IMAGE_MIME_TYPES;
const MAX_INPUT_BYTES = MAX_IMAGE_INPUT_BYTES;
const MAX_DESCRIPTION = 2200;
const PER_HOUR = 20;

function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export const POST = apiRoute({
  scope: "screenshots.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    if (
      !/^multipart\/form-data/.test(request.headers.get("content-type") ?? "")
    )
      throw new ApiFailure(
        "invalid_request",
        "Send multipart/form-data with the picture in `image`.",
      );

    if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
      throw new ApiFailure("invalid_request", "image must be under 15 MB.");
    const form = await request.formData().catch(() => null);
    if (!form) throw new ApiFailure("invalid_request", "That is not a form.");

    const image = form.get("image");
    const gameId = Number(field(form, "igdb_id"));
    const slug = field(form, "game_slug");
    const description = field(form, "description");
    const visibility = field(form, "visibility") || "PUBLIC";
    const spoilers = field(form, "contains_spoilers") === "true";
    const authorSensitive = field(form, "sensitive") === "true";

    if (!(image instanceof File) || image.size <= 0)
      throw new ApiFailure("invalid_request", "image is required.");
    if (!ACCEPTED.has(image.type))
      throw new ApiFailure(
        "invalid_request",
        "image must be a JPEG, PNG, AVIF, GIF or WebP.",
      );
    if (image.size > MAX_INPUT_BYTES)
      throw new ApiFailure("invalid_request", "image must be under 15 MB.");
    if (!Number.isSafeInteger(gameId) || gameId <= 0)
      throw new ApiFailure(
        "invalid_request",
        "igdb_id must be a whole number.",
      );
    if (!/^[a-z0-9-]{1,80}$/.test(slug))
      throw new ApiFailure("invalid_request", "game_slug must be a game slug.");
    if (description.length > MAX_DESCRIPTION)
      throw new ApiFailure(
        "invalid_request",
        `description must be at most ${MAX_DESCRIPTION} characters.`,
      );
    if (!VISIBILITIES.includes(visibility as (typeof VISIBILITIES)[number]))
      throw new ApiFailure(
        "invalid_request",
        `visibility must be one of ${VISIBILITIES.join(", ")}.`,
      );

    // The key's own allowance is counted in requests; this one is counted in
    // pictures, and it is the one that matters here, because a picture costs
    // processing and storage rather than a row. It is the website's ceiling,
    // applied to the same account from the other direction.
    const recent = await db(async (client) => {
      const { rows } = await client.query<{ count: string }>(
        `select count(*) as count from public.screenshots
          where profile_id = $1 and created_at >= now() - interval '1 hour'`,
        [identity.profileId],
      );
      return Number(rows[0]?.count ?? 0);
    });
    if (recent >= PER_HOUR)
      throw new ApiFailure(
        "rate_limited",
        `An account may publish ${PER_HOUR} pictures an hour.`,
        { retry_after: 3600 },
      );

    let optimized: ProcessedUserImage;
    try {
      optimized = await processUserImage(
        Buffer.from(await image.arrayBuffer()),
        "screenshot",
        image.type,
      );
    } catch {
      throw new ApiFailure(
        "invalid_request",
        "That image could not be processed.",
      );
    }
    const processed = optimized.buffer;
    const { width, height } = optimized;

    let serverDetected: boolean;
    try {
      serverDetected = (await classifyPublishedImage(processed)).sensitive;
    } catch {
      throw new ApiFailure(
        "internal",
        "Image screening is unavailable. Try again shortly.",
      );
    }

    const id = crypto.randomUUID();
    let uploaded;
    try {
      uploaded = await uploadImage(optimized, identity.profileId, "screenshot");
    } catch {
      throw new ApiFailure("internal", "The picture could not be stored.");
    }
    // Null when it could not be made; the picture is published either way.
    const thumbnail = await storeScreenshotThumbnail(
      () => processed,
      (file) => uploadImage(file, identity.profileId, "screenshot"),
    );

    try {
      const { data: saved, error } = await publishScreenshot(
        {
          id: identity.profileId,
          mfaVerified: identity.kind === "session" && identity.mfaVerified,
        },
        {
          id,
          profileId: identity.profileId,
          igdbId: gameId,
          gameSlug: slug,
          imageUrl: uploaded.key,
          remoteId: null,
          description: description || null,
          containsSpoilers: spoilers,
          sensitive: authorSensitive || serverDetected,
          sensitiveDetected: serverDetected,
          visibility: visibility as Visibility,
          width,
          height,
          thumbnailUrl: thumbnail?.key ?? null,
          thumbnailWidth: thumbnail?.width ?? null,
          thumbnailHeight: thumbnail?.height ?? null,
        },
      );
      if (error || !saved)
        throw new ApiFailure("internal", "The picture could not be saved.");
      return { data: saved };
    } catch (error) {
      // The picture is already on the image host, and the row that would have
      // pointed at it does not exist. Leaving it there would be a file nothing
      // can reach and nothing will ever remove. The same for its thumbnail.
      await rollbackMedia(uploaded.key, identity.profileId);
      if (thumbnail) await rollbackMedia(thumbnail.key, identity.profileId);
      throw error;
    }
  },
});
