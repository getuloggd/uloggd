import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  squareBlobConfigured,
  uploadImage,
} from "@/integrations/square/square-blob";
import { rollbackMedia } from "@/server/media/media-cleanup";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import {
  IMAGE_MIME_TYPES,
  MAX_IMAGE_INPUT_BYTES,
  type ProcessedUserImage,
} from "@/server/media/user-image";
import {
  InvalidProfileImageError,
  screenProfileImage,
} from "@/server/media/server-image-screening";
import {
  MEDIA_SLOTS,
  mediaDeleteQuerySchema,
  mediaUploadFieldsSchema,
  type ArcadeMediaKind,
} from "@/features/arcade/contracts";
import { readOwnerView } from "@/features/arcade/server/readers";
import { setListingMedia } from "@/features/arcade/server/arcade-calls";
import {
  appIdFrom,
  fieldsRefusal,
  queryOf,
} from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Icon and tile are made as avatars are (square, small, animation allowed),
 * stored under the owner's avatars/ prefix as developer app icons are; the
 * cover and screenshots as layout images, still pictures only. No new
 * prefix, so the media pipeline and its cleanup already know them.
 */
const PRESET: Record<ArcadeMediaKind, "avatar" | "layout"> = {
  icon: "avatar",
  tile: "avatar",
  cover: "layout",
  screenshot: "layout",
};

function slotFor(kind: ArcadeMediaKind, position: number) {
  if (position >= MEDIA_SLOTS[kind])
    throw arcadeFailure("fields_invalid", { field: "position" });
}

/**
 * One image of the draft listing, in the slot named. The cheap refusals come
 * first; then the database says the game is the caller's before any work is
 * spent; then the image is decoded, re-encoded and screened (a sensitive
 * picture is refused: a store page cannot veil one), stored, and recorded,
 * which counts it against the day's 30. Anything that fails after the file
 * is on the image host takes it down again.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }) => {
    const appId = appIdFrom(request);
    if (
      !/^multipart\/form-data/.test(request.headers.get("content-type") ?? "")
    )
      throw new ApiFailure(
        "invalid_request",
        "Send multipart/form-data with kind, position and file.",
      );
    if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
      throw arcadeFailure("media_invalid", { detail: "too_large" });
    const form = await request.formData().catch(() => null);
    if (!form) throw new ApiFailure("invalid_request", "That is not a form.");
    const fields = mediaUploadFieldsSchema.safeParse({
      kind: form.get("kind"),
      position: form.get("position") ?? "0",
    });
    if (!fields.success) throw fieldsRefusal(fields.error);
    const { kind, position } = fields.data;
    slotFor(kind, position);

    const file = form.get("file");
    if (!(file instanceof File) || file.size <= 0)
      throw arcadeFailure("fields_invalid", { field: "file" });
    if (!IMAGE_MIME_TYPES.has(file.type))
      throw arcadeFailure("media_invalid", { detail: "invalid_format" });
    if (file.size > MAX_IMAGE_INPUT_BYTES)
      throw arcadeFailure("media_invalid", { detail: "too_large" });
    if (!squareBlobConfigured())
      throw new ApiFailure("internal", "Uploads are unavailable right now.", {
        reason: "upload_unavailable",
      });

    const view = await db((client) => readOwnerView(client, appId));
    if (!view) throw arcadeFailure("app_not_found");

    let image: ProcessedUserImage;
    try {
      const screened = await screenProfileImage(
        Buffer.from(await file.arrayBuffer()),
        PRESET[kind],
        file.type,
      );
      if (screened.verdict.sensitive)
        throw arcadeFailure("media_invalid", { detail: "sensitive_image" });
      if (PRESET[kind] === "layout" && screened.image.animated)
        throw arcadeFailure("media_invalid", { detail: "animated" });
      image = screened.image;
    } catch (error) {
      if (error instanceof ApiFailure) throw error;
      if (error instanceof InvalidProfileImageError)
        throw arcadeFailure("media_invalid", { detail: error.code });
      if (error instanceof ImageProcessingBusyError)
        throw new ApiFailure(
          "rate_limited",
          "Image processing is busy. Try again in a moment.",
          { reason: "rate_limited", retry_after: 5 },
        );
      throw new ApiFailure(
        "internal",
        "Image screening is unavailable. Try again shortly.",
        { reason: "screening_unavailable" },
      );
    }

    let uploaded;
    try {
      uploaded = await uploadImage(image, identity.profileId, PRESET[kind]);
    } catch {
      throw new ApiFailure("internal", "The picture could not be stored.", {
        reason: "upload_failed",
      });
    }
    try {
      return {
        data: await db((client) =>
          setListingMedia(client, appId, kind, position, uploaded.key),
        ),
      };
    } catch (error) {
      // On the image host with no row pointing at it: nothing could reach it
      // and nothing would ever remove it.
      await rollbackMedia(uploaded.key, identity.profileId);
      throw error;
    }
  },
});

/** Empties a slot of the draft listing; the file is queued for cleanup. */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const { kind, position } = queryOf(request, mediaDeleteQuerySchema);
    slotFor(kind, position);
    await db((client) => setListingMedia(client, appId, kind, position, null));
    return { data: { kind, position, image_url: null } };
  },
});
