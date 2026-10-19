import {
  readScreenshotDraft,
  saveDraftImage,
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
import { getAuthUser } from "@/server/auth/session";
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

/**
 * The picture of a screenshot draft.
 *
 * The same pipeline a published screenshot goes through, run when the draft
 * is saved rather than when it is published: decoded, re-encoded, screened,
 * stored. Publishing the draft later hands this stored image to the new
 * screenshot instead of asking for the file again, so the screening result is
 * the server's from the start and never the browser's word.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const key = contentKey((await params).id);
  if (!key) return Response.json({ error: "invalid_input" }, { status: 400 });

  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  // Read under the caller's identity: the policy answers with their drafts
  // alone, so a draft that is not theirs is simply not found.
  const draft = await readScreenshotDraft(user, key);
  if (!draft || draft.kind !== "screenshot")
    return Response.json({ error: "not_found" }, { status: 404 });

  if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
    return Response.json({ error: "invalid_input" }, { status: 400 });
  const input = await request.formData();
  const image = input.get("image");
  if (
    !(image instanceof File) ||
    !IMAGE_MIME_TYPES.has(image.type) ||
    image.size <= 0 ||
    image.size > MAX_IMAGE_INPUT_BYTES
  )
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

  let detected: boolean;
  try {
    detected = (await classifyPublishedImage(optimized.buffer)).sensitive;
  } catch (error) {
    if (error instanceof ImageProcessingBusyError)
      return Response.json({ error: "busy" }, { status: 503 });
    return Response.json({ error: "screening_unavailable" }, { status: 503 });
  }

  let uploaded;
  try {
    uploaded = await uploadImage(optimized, user.id, "screenshot");
  } catch {
    return Response.json({ error: "upload_failed" }, { status: 502 });
  }

  const { error, data: saved } = await saveDraftImage(user, draft.id, {
    imageUrl: uploaded.key,
    imageWidth: optimized.width,
    imageHeight: optimized.height,
    imageSensitiveDetected: detected,
  });
  if (error || !saved) {
    await rollbackMedia(uploaded.key, user.id);
    return Response.json({ error: "save_failed" }, { status: 500 });
  }
  // The image this one replaced, if any, is in the deletion queue now.
  scheduleMediaCleanup();
  return Response.json(
    {
      image_url: uploaded.key,
      width: optimized.width,
      height: optimized.height,
    },
    { status: 201 },
  );
}
