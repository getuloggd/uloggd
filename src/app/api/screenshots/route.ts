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

export const runtime = "nodejs";

const acceptedTypes = IMAGE_MIME_TYPES;
const maxInputBytes = MAX_IMAGE_INPUT_BYTES;
const maxDescription = 2200;

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });

  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
    return Response.json({ error: "invalid_input" }, { status: 400 });
  const input = await request.formData();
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
  const gameId = Number(input.get("gameId"));
  const gameSlug = String(input.get("gameSlug") ?? "").trim();
  const description = String(input.get("description") ?? "").trim();
  const visibility = String(input.get("visibility") ?? "PUBLIC");
  const spoilers = input.get("spoilers") === "true";
  const authorSensitive = input.get("sensitive") === "true";
  const browserDetected = input.get("sensitiveAuto") === "true";
  const commentsScope = String(input.get("commentsScope") ?? "EVERYONE");

  if (
    (!fromDraft &&
      (!(image instanceof File) ||
        !acceptedTypes.has(image.type) ||
        image.size <= 0 ||
        image.size > maxInputBytes)) ||
    !Number.isSafeInteger(gameId) ||
    gameId <= 0 ||
    !/^[a-z0-9-]{1,80}$/.test(gameSlug) ||
    description.length > maxDescription ||
    !VISIBILITIES.includes(visibility as Visibility) ||
    !isCommentScope(commentsScope)
  ) {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }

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
      visibility: visibility as Visibility,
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
  return Response.json({ id: screenshot.public_id }, { status: 201 });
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
