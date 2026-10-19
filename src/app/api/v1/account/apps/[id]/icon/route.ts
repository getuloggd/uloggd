import { segmentBefore, UUID } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { readApp, setAppIcon } from "@/features/developers/server/apps";
import {
  squareBlobConfigured,
  uploadImage,
} from "@/integrations/square/square-blob";
import {
  rollbackMedia,
  scheduleMediaCleanup,
} from "@/server/media/media-cleanup";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import { MAX_IMAGE_INPUT_BYTES } from "@/server/media/user-image";
import {
  InvalidProfileImageError,
  screenProfileImage,
} from "@/server/media/server-image-screening";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

/**
 * An app's icon: the image as an avatar is made, square, processed and
 * screened for adult content, stored under the owner's avatars/ prefix. The
 * previous icon is queued for cleanup by the table's trigger.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  handle: async ({ request, identity, db }) => {
    const id = segmentBefore(request, 1, "app id", UUID);
    if (!squareBlobConfigured())
      throw new ApiFailure("internal", "Uploads are unavailable right now.");
    if (!(await db((client) => readApp(client, id))))
      throw new ApiFailure("not_found", "No app of yours with that id.");

    if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
      throw new ApiFailure("invalid_request", "The image is too large.");
    let image: FormDataEntryValue | null;
    try {
      image = (await request.formData()).get("image");
    } catch {
      throw new ApiFailure("invalid_request", "Send the image as form data.");
    }
    if (!(image instanceof File))
      throw new ApiFailure("invalid_request", "image is required.");
    if (!ALLOWED.has(image.type) || image.size <= 0)
      throw new ApiFailure(
        "invalid_request",
        "The icon must be a JPEG, PNG, WebP, GIF or AVIF image.",
      );
    if (image.size > MAX_IMAGE_INPUT_BYTES)
      throw new ApiFailure("invalid_request", "The image is too large.");

    let processed;
    try {
      const screened = await screenProfileImage(
        Buffer.from(await image.arrayBuffer()),
        "avatar",
        image.type,
      );
      if (screened.verdict.sensitive)
        throw new ApiFailure(
          "invalid_request",
          "This image cannot be used as an icon.",
        );
      processed = screened.image;
    } catch (error) {
      if (error instanceof ApiFailure) throw error;
      // The decoder's code goes out as the reason, as the layout media
      // route sends it; the portal shows the message.
      if (error instanceof InvalidProfileImageError)
        throw new ApiFailure(
          "invalid_request",
          error.code === "too_heavy"
            ? "The icon is still too heavy after optimization. Use a shorter or smaller animation."
            : "That image could not be read.",
          { reason: error.code },
        );
      if (error instanceof ImageProcessingBusyError)
        throw new ApiFailure("rate_limited", "Busy; try again in a moment.");
      throw new ApiFailure("internal", "The image could not be checked.");
    }

    const uploaded = await uploadImage(processed, identity.profileId, "avatar");
    const saved = await db((client) => setAppIcon(client, id, uploaded.key));
    if (!saved) {
      await rollbackMedia(uploaded.key, identity.profileId);
      throw new ApiFailure("not_found", "No app of yours with that id.");
    }
    scheduleMediaCleanup();
    return { data: { id, icon_url: uploaded.key } };
  },
});

/** Back to the app's initials. */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = segmentBefore(request, 1, "app id", UUID);
    const saved = await db((client) => setAppIcon(client, id, null));
    if (!saved)
      throw new ApiFailure("not_found", "No app of yours with that id.");
    scheduleMediaCleanup();
    return { data: { id, icon_url: null } };
  },
});
