import {
  readScreenshotDraft,
  countScreenshots,
  publishScreenshot,
  readOwnScreenshot,
  deleteScreenshot,
  removePublishedDraft,
} from "@/features/media/server/media-records";
import {
  scheduleMediaCleanup,
  rollbackMedia,
} from "@/server/media/media-cleanup";
import {
  processUserImage,
  IMAGE_MIME_TYPES,
  MAX_IMAGE_INPUT_BYTES,
  type ProcessedUserImage,
} from "@/server/media/user-image";
import { uploadImage } from "@/integrations/square/square-blob";
import { downloadUserMedia } from "@/server/media/media-download";
import { storeScreenshotThumbnail } from "@/server/media/screenshot-thumbnail";
import { getAuthUser } from "@/server/auth/session";
import { VISIBILITIES } from "@/server/api/enums";
import { isCommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";
import { classifyPublishedImage } from "@/server/media/server-image-screening";
import { contentKey } from "@/shared/utils/public-id";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";
import { MAX_CLIP_BYTES } from "@/features/media/clip-limits";
import {
  publishClip,
  readPosterMs,
  type ClipRefusal,
} from "@/features/media/server/clip-publish";
import type { AuthUser } from "@/server/auth/session";

export const runtime = "nodejs";

const acceptedTypes = IMAGE_MIME_TYPES;
const maxInputBytes = MAX_IMAGE_INPUT_BYTES;
// As screenshots_description_check counts it: code points of the trimmed
// text, where an emoji is one, as the API's own route counts.
const maxDescription = 2200;

/** What a shot and a clip are published with, beside the file. */
function publishFields(input: FormData) {
  const gameId = Number(input.get("gameId"));
  const gameSlug = String(input.get("gameSlug") ?? "").trim();
  const description = String(input.get("description") ?? "").trim();
  const visibility = String(input.get("visibility") ?? "PUBLIC");
  const commentsScope = String(input.get("commentsScope") ?? "EVERYONE");
  return {
    gameId,
    gameSlug,
    description,
    visibility: visibility as Visibility,
    spoilers: input.get("spoilers") === "true",
    authorSensitive: input.get("sensitive") === "true",
    commentsScope,
    valid:
      Number.isSafeInteger(gameId) &&
      gameId > 0 &&
      /^[a-z0-9-]{1,80}$/.test(gameSlug) &&
      [...description].length <= maxDescription &&
      VISIBILITIES.includes(visibility as Visibility) &&
      isCommentScope(commentsScope),
  };
}

/** The 20 an hour, shots and clips together. */
async function hourlyRefusal(user: AuthUser) {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data: count, error: countError } = await countScreenshots(
    user,
    oneHourAgo,
  );
  if (countError) {
    console.error("[screenshots] rate-limit query failed", countError);
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  }
  if ((count ?? 0) >= 20)
    return Response.json({ error: "rate_limited" }, { status: 429 });
  return null;
}

/** A refused clip, in this route's `{ error }` shape. */
function clipRefusal(refusal: ClipRefusal) {
  switch (refusal.code) {
    case "clip_quota_daily":
      return Response.json(
        { error: refusal.code, retry_after: refusal.retryAfter },
        {
          status: 429,
          headers: { "Retry-After": String(refusal.retryAfter) },
        },
      );
    case "clip_quota_total":
      return Response.json(
        { error: refusal.code, limit: refusal.limit },
        { status: 409 },
      );
    case "busy":
    case "screening_unavailable":
      return Response.json({ error: refusal.code }, { status: 503 });
    case "quota_unavailable":
      return Response.json({ error: "service_unavailable" }, { status: 503 });
    case "upload_failed":
      return Response.json({ error: refusal.code }, { status: 502 });
    case "publish_failed":
      return Response.json({ error: refusal.code }, { status: 500 });
    default:
      // The probe's code, or clip_poster.
      return Response.json({ error: refusal.code }, { status: 400 });
  }
}

/**
 * A clip: the encoded video in `video` and the poster's moment in
 * `posterMs`, with the fields a shot has. Never from a draft (drafts hold
 * pictures only) and never beside a picture. Answers 201
 * `{ id, kind: "clip" }`.
 */
async function publishVideo(
  user: AuthUser,
  input: FormData,
  video: FormDataEntryValue,
) {
  const fields = publishFields(input);
  const posterMs = readPosterMs(input.get("posterMs"));
  if (
    !(video instanceof File) ||
    video.size <= 0 ||
    input.get("image") !== null ||
    String(input.get("draft") ?? "").trim() !== "" ||
    posterMs === null ||
    !fields.valid
  )
    return Response.json({ error: "invalid_input" }, { status: 400 });
  if (video.size > MAX_CLIP_BYTES)
    return Response.json({ error: "clip_size" }, { status: 400 });

  const limited = await hourlyRefusal(user);
  if (limited) return limited;

  const published = await publishClip(user, {
    video,
    posterMs,
    igdbId: fields.gameId,
    gameSlug: fields.gameSlug,
    description: fields.description || null,
    containsSpoilers: fields.spoilers,
    authorSensitive: fields.authorSensitive,
    visibility: fields.visibility,
    commentsScope: fields.commentsScope,
  });
  if (!published.ok) return clipRefusal(published.refusal);
  return Response.json(
    { id: published.clip.public_id, kind: "clip" },
    { status: 201 },
  );
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });

  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  // The kind is only known once the form is read, so the limit checked
  // before it is a picture's, the larger body this route takes; a clip's
  // file is held to its own 7 MiB after (upload-size.ts).
  if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
    return Response.json({ error: "transport_too_large" }, { status: 413 });
  const input = await request.formData().catch(() => null);
  if (!input) return Response.json({ error: "invalid_input" }, { status: 400 });
  const video = input.get("video");
  if (video !== null) return publishVideo(user, input, video);
  const image = input.get("image");
  // A screenshot draft already holds its processed, screened image. Publishing
  // one sends the draft's id instead of the file and the stored image is used
  // as it is; a new file sent alongside still wins, for a draft whose picture
  // was swapped at the last moment.
  const draftKey = contentKey(String(input.get("draft") ?? ""));
  const fromDraft =
    draftKey && !(image instanceof File)
      ? await readScreenshotDraft(user, draftKey)
      : null;
  if (
    draftKey &&
    !(image instanceof File) &&
    (!fromDraft?.image_url || fromDraft.kind !== "screenshot")
  )
    return Response.json({ error: "invalid_input" }, { status: 400 });
  const {
    gameId,
    gameSlug,
    description,
    visibility,
    spoilers,
    authorSensitive,
    commentsScope,
    valid,
  } = publishFields(input);
  const browserDetected = input.get("sensitiveAuto") === "true";

  if (
    (!fromDraft &&
      (!(image instanceof File) ||
        !acceptedTypes.has(image.type) ||
        image.size <= 0 ||
        image.size > maxInputBytes)) ||
    !valid
  ) {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }

  const limited = await hourlyRefusal(user);
  if (limited) return limited;

  let width: number;
  let height: number;
  let serverDetected: boolean;
  let uploaded: { key: string };
  // The bytes the grids' thumbnail is made from: the stored picture of a
  // draft (read back from the media origin, as a reused profile image is),
  // or the picture just processed.
  let thumbnailSource: () => Promise<Buffer> | Buffer;
  if (fromDraft?.image_url) {
    // Processed, screened and stored when the draft was saved.
    width = Number(fromDraft.image_width);
    height = Number(fromDraft.image_height);
    serverDetected = Boolean(fromDraft.image_sensitive_detected);
    uploaded = { key: fromDraft.image_url };
    const stored = fromDraft.image_url;
    thumbnailSource = () => downloadUserMedia(stored);
  } else {
    if (!(image instanceof File))
      return Response.json({ error: "invalid_input" }, { status: 400 });
    let optimized: ProcessedUserImage;
    try {
      optimized = await processUserImage(
        Buffer.from(await image.arrayBuffer()),
        "screenshot",
        image.type,
      );
    } catch {
      return Response.json({ error: "invalid_image" }, { status: 400 });
    }
    ({ width, height } = optimized);
    try {
      serverDetected = (await classifyPublishedImage(optimized.buffer))
        .sensitive;
    } catch (error) {
      if (error instanceof ImageProcessingBusyError)
        return Response.json({ error: "busy" }, { status: 503 });
      return Response.json({ error: "screening_unavailable" }, { status: 503 });
    }
    try {
      uploaded = await uploadImage(optimized, user.id, "screenshot");
    } catch {
      return Response.json({ error: "upload_failed" }, { status: 502 });
    }
    const processed = optimized.buffer;
    thumbnailSource = () => processed;
  }
  // Null when it could not be made; the capture is published either way.
  const thumbnail = await storeScreenshotThumbnail(thumbnailSource, (file) =>
    uploadImage(file, user.id, "screenshot"),
  );

  const id = crypto.randomUUID();

  const { data: screenshot, error: insertError } = await publishScreenshot(
    user,
    {
      id,
      profileId: user.id,
      igdbId: gameId,
      gameSlug: gameSlug,
      imageUrl: uploaded.key,
      remoteId: null,
      description: description || null,
      containsSpoilers: spoilers,
      sensitive: authorSensitive || browserDetected || serverDetected,
      sensitiveDetected: browserDetected || serverDetected,
      visibility,
      commentsScope: commentsScope,
      width,
      height,
      thumbnailUrl: thumbnail?.key ?? null,
      thumbnailWidth: thumbnail?.width ?? null,
      thumbnailHeight: thumbnail?.height ?? null,
    },
  );

  if (insertError || !screenshot) {
    console.error("[screenshots] database insert failed", insertError);
    // A draft's image stays with the draft; only a fresh upload is undone.
    // The thumbnail is always this request's own.
    if (!fromDraft) await rollbackMedia(uploaded.key, user.id);
    if (thumbnail) await rollbackMedia(thumbnail.key, user.id);
    return Response.json({ error: "publish_failed" }, { status: 500 });
  }
  // Published, so the draft is done. The image is the screenshot's now, and
  // the deletion queue keeps anything a screenshot still points at.
  if (fromDraft) {
    await removePublishedDraft(user, fromDraft.id);
    scheduleMediaCleanup();
  }
  return Response.json(
    { id: screenshot.public_id, kind: "shot" },
    { status: 201 },
  );
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id))
    return Response.json({ error: "invalid_input" }, { status: 400 });
  const shot = await readOwnScreenshot(user, id);
  if (!shot || shot.profile_id !== user.id)
    return Response.json({ error: "not_found" }, { status: 404 });
  const { error: deleteError } = await deleteScreenshot(user, id);
  if (deleteError)
    return Response.json({ error: "delete_failed" }, { status: 500 });
  scheduleMediaCleanup();
  return new Response(null, { status: 204 });
}
