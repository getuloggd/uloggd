import {
  claimProfileImageChange,
  replaceProfileMedia,
  readProfileImageHistory,
  verifiedProfileMedia,
} from "@/features/media/server/media-records";
import { getAuthUser } from "@/server/auth/session";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import {
  parseProfileCrop,
  type ProfileCrop,
} from "@/features/media/profile-crop";
import { imageResponse } from "@/features/media/server/image-response";
import {
  squareBlobConfigured,
  uploadImage,
} from "@/integrations/square/square-blob";
import {
  mediaStorageKey,
  getMediaUrl,
  LEGACY_MEDIA_URL,
  ownsMedia,
} from "@/features/media/media-url";
import {
  scheduleMediaCleanup,
  rollbackMedia,
} from "@/server/media/media-cleanup";
import { downloadUserMedia } from "@/server/media/media-download";
import {
  MAX_IMAGE_INPUT_BYTES,
  type ProcessedUserImage,
} from "@/server/media/user-image";
import {
  InvalidProfileImageError,
  classifyPublishedImage,
  PROFILE_SCREENING_VERSION,
  screenProfileImage,
} from "@/server/media/server-image-screening";
import { createHash } from "node:crypto";
import {
  declaresBodyOver,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size";

export const runtime = "nodejs";

const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);
const maxBytes = MAX_IMAGE_INPUT_BYTES;

function isKind(
  value: FormDataEntryValue | null,
): value is "avatar" | "banner" {
  return value === "avatar" || value === "banner";
}

export async function POST(request: Request) {
  const started = performance.now();
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  if (!squareBlobConfigured())
    return Response.json({ error: "upload_unavailable" }, { status: 503 });

  if (declaresBodyOver(request, IMAGE_UPLOAD_BODY_BYTES))
    return Response.json({ error: "too_large" }, { status: 400 });
  let input: FormData;
  try {
    input = await request.formData();
  } catch {
    return Response.json({ error: "invalid_upload" }, { status: 400 });
  }
  const kind = input.get("kind");
  const image = input.get("image");
  if (!isKind(kind) || !(image instanceof File)) {
    return Response.json({ error: "invalid_upload" }, { status: 400 });
  }
  if (
    !allowedTypes.has(image.type) ||
    image.size <= 0 ||
    image.size > maxBytes
  ) {
    return Response.json(
      { error: image.size > maxBytes ? "too_large" : "invalid_format" },
      { status: 400 },
    );
  }
  let crop: ProfileCrop | undefined;
  try {
    const raw = input.get("crop");
    if (raw !== null) crop = parseProfileCrop(JSON.parse(String(raw)));
  } catch {
    return Response.json({ error: "invalid_crop" }, { status: 400 });
  }
  console.info("media.upload.received", { kind, inputBytes: image.size });

  // Charge before decoding or inference so a caller cannot flood the model.
  const { data: waitFor, error: limitError } = await claimProfileImageChange(
    user,
    kind,
  );
  if (limitError)
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  if ((waitFor ?? 0) > 0)
    return Response.json(
      { error: "rate_limited", retryAfter: waitFor },
      { status: 429, headers: { "Retry-After": String(waitFor) } },
    );

  return imageResponse(request, async (phase) => {
    let optimized: ProcessedUserImage;
    try {
      const screened = await screenProfileImage(
        Buffer.from(await image.arrayBuffer()),
        kind,
        image.type,
        { crop, onPhase: phase },
      );
      if (screened.verdict.sensitive)
        return Response.json({ error: "sensitive_image" }, { status: 422 });
      optimized = screened.image;
    } catch (error) {
      if (error instanceof InvalidProfileImageError)
        return Response.json({ error: error.code }, { status: 400 });
      if (error instanceof ImageProcessingBusyError)
        return Response.json({ error: "busy" }, { status: 503 });
      console.error("[profile-image] server screening failed");
      return Response.json({ error: "screening_unavailable" }, { status: 503 });
    }

    let uploaded;
    try {
      phase("publishing");
      const blobStarted = performance.now();
      uploaded = await uploadImage(optimized, user.id, kind);
      console.info("media.blob.complete", {
        kind,
        blobMs: Math.round(performance.now() - blobStarted),
        outputBytes: optimized.optimizedBytes,
      });
    } catch {
      return Response.json({ error: "upload_failed" }, { status: 502 });
    }
    const { data: changeWait, error } = await replaceProfileMedia(
      user,
      kind,
      uploaded.key,
      false,
      {
        digest: createHash("sha256").update(optimized.buffer).digest("hex"),
        policyVersion: PROFILE_SCREENING_VERSION,
      },
    );
    if ((changeWait ?? 0) > 0) {
      await rollbackMedia(uploaded.key, user.id);
      return Response.json(
        { error: "rate_limited", retryAfter: changeWait },
        { status: 429 },
      );
    }
    if (error) {
      await rollbackMedia(uploaded.key, user.id);
      return Response.json({ error: "profile_update_failed" }, { status: 500 });
    }
    scheduleMediaCleanup();
    console.info("media.upload.complete", {
      kind,
      animated: optimized.animated,
      frames: optimized.frames,
      totalMs: Math.round(performance.now() - started),
    });
    return Response.json({ url: uploaded.url });
  });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;
  const kind = new URL(request.url).searchParams.get("kind");
  if (kind !== "avatar" && kind !== "banner") {
    return Response.json({ error: "invalid_kind" }, { status: 400 });
  }
  const { data: changeWait, error } = await replaceProfileMedia(
    user,
    kind,
    null,
  );
  if ((changeWait ?? 0) > 0)
    return Response.json(
      { error: "rate_limited", retryAfter: changeWait },
      { status: 429 },
    );
  if (error)
    return Response.json({ error: "profile_update_failed" }, { status: 500 });
  scheduleMediaCleanup();
  return Response.json({ url: null });
}

/**
 * Reapplies a picture the account has used before.
 *
 * Separate from POST because nothing is uploaded: the URL already exists and
 * is already in this account's history, which is what makes it safe to accept
 * from the client. Anything not in that history is refused, so this cannot be
 * used to point a profile at an arbitrary URL.
 */
export async function PATCH(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }
  const { kind, url } = (body ?? {}) as { kind?: string; url?: string };
  if ((kind !== "avatar" && kind !== "banner") || typeof url !== "string")
    return Response.json({ error: "invalid_input" }, { status: 400 });

  const { data: reuseWait, error: reuseLimitError } =
    await claimProfileImageChange(user, kind);
  if (reuseLimitError)
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  if ((reuseWait ?? 0) > 0)
    return Response.json(
      { error: "rate_limited", retryAfter: reuseWait },
      { status: 429, headers: { "Retry-After": String(reuseWait) } },
    );

  const reference = mediaStorageKey(url) ?? url;
  const known = await readProfileImageHistory(user, kind, reference);
  if (
    !known ||
    !(
      LEGACY_MEDIA_URL.test(known.image_url) ||
      (mediaStorageKey(known.image_url) && ownsMedia(known.image_url, user.id))
    )
  )
    return Response.json({ error: "not_found" }, { status: 404 });

  // History predates server screening. Recheck its bytes before reuse.
  try {
    const key = mediaStorageKey(known.image_url);
    // Only our immutable storage keys can reuse a persisted server verdict.
    const trusted =
      key &&
      ownsMedia(key, user.id) &&
      (await verifiedProfileMedia(user, kind, key, PROFILE_SCREENING_VERSION));
    if (trusted)
      console.info("media.history.reuse", {
        kind,
        cacheHit: true,
        screeningInputs: 0,
      });
    const verdict = trusted
      ? null
      : await classifyPublishedImage(await downloadUserMedia(known.image_url));
    if (verdict?.sensitive)
      return Response.json({ error: "sensitive_image" }, { status: 422 });
  } catch (error) {
    if (error instanceof InvalidProfileImageError)
      return Response.json({ error: "invalid_image" }, { status: 400 });
    console.error("[profile-image] history screening failed");
    return Response.json({ error: "screening_unavailable" }, { status: 503 });
  }

  const { data: changeWait, error } = await replaceProfileMedia(
    user,
    kind,
    reference,
    true,
  );
  if ((changeWait ?? 0) > 0)
    return Response.json(
      { error: "rate_limited", retryAfter: changeWait },
      { status: 429 },
    );
  if (error)
    return Response.json({ error: "profile_update_failed" }, { status: 500 });
  scheduleMediaCleanup();
  return Response.json({ url: getMediaUrl(reference) });
}
