import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import {
  claimLayoutMediaSlot,
  LAYOUT_MEDIA_BYTES_LIMIT,
  layoutMediaQuotaRefusal,
  listLayoutMedia,
  quotaExceeded,
  readLayoutMediaQuota,
  recordLayoutMedia,
  type LayoutMediaQuota,
} from "@/features/profile/server/api/profile-layout-media";
import {
  squareBlobConfigured,
  uploadImage,
} from "@/integrations/square/square-blob";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { sessionFromHeaders } from "@/server/auth/session";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import { rollbackMedia } from "@/server/media/media-cleanup";
import {
  InvalidProfileImageError,
  screenProfileImage,
} from "@/server/media/server-image-screening";
import {
  IMAGE_MIME_TYPES,
  MAX_IMAGE_INPUT_BYTES,
  type ProcessedUserImage,
} from "@/server/media/user-image";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The images the owner has uploaded for their layout, newest first, each
 * with whether the draft or the published layout names it, and how much of
 * the quota they take.
 */
export const GET = apiRoute({
  sessionOnly: true,
  scope: "profile.read",
  bucket: "read",
  handle: async ({ identity, db }) =>
    db(async (client) => ({
      data: await listLayoutMedia(client, identity.profileId),
      quota: await readLayoutMediaQuota(client, identity.profileId),
    })),
});

/**
 * One more image for the layout, as `multipart/form-data` with the file in
 * `image`.
 *
 * Session only: an upload costs processing and storage against the account's
 * own quota, as an avatar does, and a key was never given that. A session
 * that still owes its second factor is turned away first, as the account
 * routes do. The cheap refusals come before the allowance is charged, so a
 * wrong file type does not spend one of the slots; then the database counts
 * the slot and the quota, the image is decoded, re-encoded and screened (a
 * sensitive picture is refused: a profile page cannot veil a background),
 * stored, and recorded. Anything that fails after the file is on the image
 * host takes the file down again.
 */
export const POST = apiRoute({
  sessionOnly: true,
  scope: "profile.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    if (mfaChallengeRequired(await sessionFromHeaders(request.headers)))
      throw new ApiFailure(
        "forbidden",
        "Complete two-factor verification to continue.",
        { reason: "mfa_required" },
      );
    if (
      !/^multipart\/form-data/.test(request.headers.get("content-type") ?? "")
    )
      throw new ApiFailure(
        "invalid_request",
        "Send multipart/form-data with the picture in `image`.",
      );
    if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
      throw new ApiFailure("invalid_request", "image must be under 15 MB.", {
        reason: "too_large",
      });
    const form = await request.formData().catch(() => null);
    if (!form) throw new ApiFailure("invalid_request", "That is not a form.");
    const image = form.get("image");
    if (!(image instanceof File) || image.size <= 0)
      throw new ApiFailure("invalid_request", "image is required.");
    if (!IMAGE_MIME_TYPES.has(image.type))
      throw new ApiFailure(
        "invalid_request",
        "image must be a JPEG, PNG, AVIF, GIF or WebP.",
        { reason: "invalid_format" },
      );
    if (image.size > MAX_IMAGE_INPUT_BYTES)
      throw new ApiFailure("invalid_request", "image must be under 15 MB.", {
        reason: "too_large",
      });
    if (!squareBlobConfigured())
      throw new ApiFailure("internal", "Uploads are unavailable right now.", {
        reason: "upload_unavailable",
      });

    // The allowance and the count are the database's; the quota is read in
    // the same transaction so a refusal can say what the account holds. The
    // read comes first because a raised claim ends the transaction.
    const quota: LayoutMediaQuota = await db(async (client) => {
      const held = await readLayoutMediaQuota(client, identity.profileId);
      if (held.bytes >= LAYOUT_MEDIA_BYTES_LIMIT) throw quotaExceeded(held);
      try {
        await claimLayoutMediaSlot(client);
      } catch (error) {
        throw layoutMediaQuotaRefusal(error, held) ?? error;
      }
      return held;
    });

    let optimized: ProcessedUserImage;
    try {
      const screened = await screenProfileImage(
        Buffer.from(await image.arrayBuffer()),
        "layout",
        image.type,
      );
      if (screened.verdict.sensitive)
        throw new ApiFailure(
          "invalid_request",
          "This image cannot be used in a layout.",
          { reason: "sensitive_image" },
        );
      optimized = screened.image;
    } catch (error) {
      if (error instanceof ApiFailure) throw error;
      if (error instanceof InvalidProfileImageError)
        throw new ApiFailure(
          "invalid_request",
          error.code === "too_heavy"
            ? "That image is still too heavy after optimization. Use a shorter or smaller animation."
            : "That image could not be read.",
          {
            reason: error.code,
          },
        );
      if (error instanceof ImageProcessingBusyError)
        throw new ApiFailure(
          "rate_limited",
          "Image processing is busy. Try again in a moment.",
          { reason: "busy", retry_after: 5 },
        );
      throw new ApiFailure(
        "internal",
        "Image screening is unavailable. Try again shortly.",
        { reason: "screening_unavailable" },
      );
    }
    // The stored size is only known once the image is encoded; the bytes
    // ceiling is checked here, before the file travels anywhere.
    if (quota.bytes + optimized.optimizedBytes > LAYOUT_MEDIA_BYTES_LIMIT)
      throw quotaExceeded(quota);

    let uploaded;
    try {
      uploaded = await uploadImage(optimized, identity.profileId, "layout");
    } catch {
      throw new ApiFailure("internal", "The picture could not be stored.", {
        reason: "upload_failed",
      });
    }
    try {
      return {
        data: await db((client) =>
          recordLayoutMedia(client, {
            key: uploaded.key,
            width: optimized.width,
            height: optimized.height,
            bytes: optimized.optimizedBytes,
            animated: optimized.animated,
          }),
        ),
      };
    } catch (error) {
      // The file is on the image host and no row points at it: nothing could
      // reach it and nothing would ever remove it.
      await rollbackMedia(uploaded.key, identity.profileId);
      throw layoutMediaQuotaRefusal(error, quota) ?? error;
    }
  },
});
