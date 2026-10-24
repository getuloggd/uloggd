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
import { VISIBILITIES } from "@/server/api/enums";
import { ApiFailure, apiRoute, type ApiContext } from "@/server/api/route";
import { classifyPublishedImage } from "@/server/media/server-image-screening";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";
import {
  pageMeta,
  PAGE_SIZE,
  requestedPage,
  withoutCount,
} from "@/server/api/paging";
import {
  screenshotKindColumns,
  withScreenshotKind,
} from "@/features/activity/server/api/screenshot-kind";
import { MAX_CLIP_BYTES } from "@/features/media/clip-limits";
import {
  publishClip,
  readPosterMs,
  type ClipRefusal,
} from "@/features/media/server/clip-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The owner's shots and clips, a page at a time, as every owned collection is
 * read (`ownedCollection`), each with its `kind` and a clip with its video.
 */
export const GET = apiRoute({
  scope: "screenshots.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const page = requestedPage(request);
    const rows = await db(
      async (client) =>
        (
          await client.query<Record<string, unknown>>(
            `select id, public_id, igdb_id, game_slug, description, image_url, thumbnail_url, thumbnail_width, thumbnail_height, width, height, contains_spoilers, sensitive, visibility, created_at, updated_at, ${screenshotKindColumns()}, count(*) over() as total_count
               from public.screenshots
              where profile_id = $1 and deleted_at is null
              order by created_at desc, id desc
              limit $2 offset $3`,
            [identity.profileId, PAGE_SIZE, (page - 1) * PAGE_SIZE],
          )
        ).rows,
    );
    return {
      data: withoutCount(rows).map(withScreenshotKind),
      page: pageMeta(page, rows),
    };
  },
});

const ACCEPTED = IMAGE_MIME_TYPES;
const MAX_INPUT_BYTES = MAX_IMAGE_INPUT_BYTES;
// As screenshots_description_check counts it: code points of the trimmed
// text (`field` trims), where an emoji is one.
const MAX_DESCRIPTION = 2200;
const codePoints = (text: string) => [...text].length;
const PER_HOUR = 20;

function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** A refused clip, as this API answers it: a stable reason beside the code. */
function clipFailure(refusal: ClipRefusal) {
  switch (refusal.code) {
    case "clip_quota_daily":
      return new ApiFailure(
        "rate_limited",
        "An account may publish 10 clips in 24 hours.",
        { reason: refusal.code, retry_after: refusal.retryAfter },
      );
    case "clip_quota_total":
      return new ApiFailure(
        "conflict",
        refusal.limit === "clips"
          ? "An account may hold 300 clips. Remove one to publish another."
          : "An account may hold 1 GiB of clips. Remove some to publish another.",
        { reason: refusal.code, limit: refusal.limit },
      );
    // The website answers 503 busy. This API has no 503 code for a route to
    // raise, and a full clip slot is a wait like any other limit here, so it
    // is 429 with a short retry_after, as the layout media's busy is.
    case "busy":
      return new ApiFailure(
        "rate_limited",
        "Clip processing is busy. Try again in a moment.",
        { reason: "busy", retry_after: 5 },
      );
    case "screening_unavailable":
      return new ApiFailure(
        "internal",
        "Clip screening is unavailable. Try again shortly.",
        { reason: "screening_unavailable" },
      );
    case "quota_unavailable":
      return new ApiFailure("internal", "The request could not be completed.");
    case "upload_failed":
      return new ApiFailure("internal", "The clip could not be stored.", {
        reason: "upload_failed",
      });
    case "publish_failed":
      return new ApiFailure("internal", "The clip could not be saved.");
    case "clip_poster":
      return new ApiFailure(
        "invalid_request",
        "No poster small enough could be made from that moment. Choose another poster_ms.",
        { reason: refusal.code },
      );
    default:
      return new ApiFailure(
        "invalid_request",
        "That clip is outside the rules: VP9 + Opus in WebM or H.264 + AAC in MP4, at most 60 seconds, 7 MB, 1920 pixels on the long side and 60 frames a second, with a keyframe at least every 2.5 seconds.",
        { reason: refusal.code },
      );
  }
}

/**
 * A clip, already encoded by the caller: the server checks, copies and
 * screens it, never transcodes it. The same fields as a picture, plus
 * `poster_ms`, the moment its poster is taken from.
 */
async function publishVideo(
  { identity, db }: Pick<ApiContext, "identity" | "db">,
  form: FormData,
  video: FormDataEntryValue,
) {
  const gameId = Number(field(form, "igdb_id"));
  const slug = field(form, "game_slug");
  const description = field(form, "description");
  const visibility = field(form, "visibility") || "PUBLIC";
  const posterMs = readPosterMs(form.get("poster_ms"));

  if (form.get("image") !== null)
    throw new ApiFailure(
      "invalid_request",
      "Send a picture in image or a clip in video, not both.",
    );
  if (!(video instanceof File) || video.size <= 0)
    throw new ApiFailure("invalid_request", "video is required.");
  if (video.size > MAX_CLIP_BYTES)
    throw new ApiFailure(
      "invalid_request",
      `video must be at most 7 MB (${MAX_CLIP_BYTES} bytes).`,
      { reason: "clip_size" },
    );
  if (posterMs === null)
    throw new ApiFailure(
      "invalid_request",
      "poster_ms must be a number of milliseconds from 0 to 60000.",
    );
  if (!Number.isSafeInteger(gameId) || gameId <= 0)
    throw new ApiFailure("invalid_request", "igdb_id must be a whole number.");
  if (!/^[a-z0-9-]{1,80}$/.test(slug))
    throw new ApiFailure("invalid_request", "game_slug must be a game slug.");
  if (codePoints(description) > MAX_DESCRIPTION)
    throw new ApiFailure(
      "invalid_request",
      `description must be at most ${MAX_DESCRIPTION} characters.`,
    );
  if (!VISIBILITIES.includes(visibility as (typeof VISIBILITIES)[number]))
    throw new ApiFailure(
      "invalid_request",
      `visibility must be one of ${VISIBILITIES.join(", ")}.`,
    );

  if ((await publishedThisHour(db, identity.profileId)) >= PER_HOUR)
    throw new ApiFailure(
      "rate_limited",
      `An account may publish ${PER_HOUR} shots and clips an hour.`,
      { retry_after: 3600 },
    );

  const published = await publishClip(
    {
      id: identity.profileId,
      mfaVerified: identity.kind === "session" && identity.mfaVerified,
    },
    {
      video,
      posterMs,
      igdbId: gameId,
      gameSlug: slug,
      description: description || null,
      containsSpoilers: field(form, "contains_spoilers") === "true",
      authorSensitive: field(form, "sensitive") === "true",
      visibility: visibility as Visibility,
    },
  );
  if (!published.ok) throw clipFailure(published.refusal);
  return { data: withScreenshotKind(published.clip) };
}

/** Pictures and clips this account published in the last hour. */
async function publishedThisHour(db: ApiContext["db"], profileId: string) {
  return db(async (client) => {
    const { rows } = await client.query<{ count: string }>(
      `select count(*) as count from public.screenshots
        where profile_id = $1 and created_at >= now() - interval '1 hour'`,
      [profileId],
    );
    return Number(rows[0]?.count ?? 0);
  });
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
        "Send multipart/form-data with the picture in `image` or the clip in `video`.",
      );

    // The kind is only known once the form is read, so the limit checked
    // before it is a picture's, the larger body this route takes; a clip's
    // file is held to its own 7 MiB after (upload-size.ts).
    if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
      throw new ApiFailure(
        "invalid_request",
        "The upload must be under 15 MB: a picture up to 15 MB, a clip up to 7 MB.",
        { reason: "too_large" },
      );
    const form = await request.formData().catch(() => null);
    if (!form) throw new ApiFailure("invalid_request", "That is not a form.");

    const video = form.get("video");
    if (video !== null) return publishVideo({ identity, db }, form, video);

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
    if (codePoints(description) > MAX_DESCRIPTION)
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
    // shots and clips together, and it is the one that matters here, because
    // a file costs processing and storage rather than a row. It is the
    // website's ceiling, applied to the same account from the other direction.
    const recent = await publishedThisHour(db, identity.profileId);
    if (recent >= PER_HOUR)
      throw new ApiFailure(
        "rate_limited",
        `An account may publish ${PER_HOUR} shots and clips an hour.`,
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
      return { data: withScreenshotKind(saved) };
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
