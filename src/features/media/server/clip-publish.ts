import "server-only";
import type { AuthUser } from "@/server/auth/session";
import type { Visibility } from "@/features/privacy/visibility";
import {
  MAX_CLIP_DURATION_MS,
  MAX_CLIP_FRAME_RATE,
  type ClipErrorCode,
} from "@/features/media/clip-limits";
import { uploadClip } from "@/integrations/square/square-blob";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import { rollbackMedia } from "@/server/media/media-cleanup";
import {
  InvalidUserClipError,
  processUserClip,
  type ProcessedUserClip,
} from "@/server/media/user-clip";
import {
  publishScreenshot,
  readClipQuota,
  type ClipQuota,
  type DatabaseRefusal,
} from "./media-records";

/**
 * Publishing a clip, for the two routes that take one: the website's
 * `POST /api/screenshots` and `POST /api/v1/screenshots`. Each checks its own
 * form and the 20 shots and clips an hour first, and answers a refusal in
 * its own envelope; this is everything after, in the order that spends the
 * least on a clip that cannot be published:
 *
 * 1. the account's clip quota (`public.clip_quota()`), before any decoding:
 *    a full account is refused for the price of one read;
 * 2. the pipeline (`processUserClip`, in the worker's clip slot): the probe,
 *    the metadata-free copy, the keyframes, the screening, the poster and
 *    its thumbnail;
 * 3. the three files on Blob (`uploadClip`, all or none);
 * 4. the row, whose insert counts the quota again under the account's lock;
 *    a refused or failed insert takes the three files down again.
 *
 * Nothing from the browser decides whether a clip is sensitive: there is no
 * browser verdict for video, so it is the author's mark or the server's.
 */

export type ClipRefusal =
  /** The probe's code, or `clip_poster` when the poster frame stayed too heavy. */
  | { code: ClipErrorCode | "clip_poster" }
  | { code: "clip_quota_daily"; retryAfter: number }
  | { code: "clip_quota_total"; limit: "clips" | "bytes" }
  | {
      code:
        | "busy"
        | "screening_unavailable"
        | "upload_failed"
        | "publish_failed"
        | "quota_unavailable";
    };

export type ClipPost = {
  video: Blob;
  posterMs: number;
  igdbId: number;
  gameSlug: string;
  description: string | null;
  containsSpoilers: boolean;
  authorSensitive: boolean;
  visibility: Visibility;
  /** The website's form sends one; the API leaves the column's default. */
  commentsScope?: string;
};

type Owner = Pick<AuthUser, "id" | "mfaVerified">;
type Published = NonNullable<
  Awaited<ReturnType<typeof publishScreenshot>>["data"]
>;

/**
 * The poster's moment from a form field, in milliseconds on the clip's
 * timeline: absent is the first frame; anything but a number from 0 to 60 s
 * is null, for the route to refuse.
 */
export function readPosterMs(value: FormDataEntryValue | null) {
  if (value === null || value === "") return 0;
  if (typeof value !== "string") return null;
  const moment = Number(value.trim());
  return Number.isFinite(moment) &&
    moment >= 0 &&
    moment <= MAX_CLIP_DURATION_MS
    ? Math.round(moment)
    : null;
}

/**
 * The frame rate as the column takes it: two decimals (numeric(5,2)), above
 * zero and at most 60. The probe measures 29.97 as 29.97002997.
 */
export function clipFrameRate(measured: number) {
  return Math.min(
    MAX_CLIP_FRAME_RATE,
    Math.max(0.01, Math.round(measured * 100) / 100),
  );
}

/**
 * What the quota says of one more clip of `bytes`, in the order the insert's
 * trigger checks it: a full account before a full day, since waiting would
 * not help it.
 */
export function clipQuotaRefusal(
  quota: ClipQuota,
  bytes: number,
): ClipRefusal | null {
  if (quota.clips >= quota.clips_limit)
    return { code: "clip_quota_total", limit: "clips" };
  if (quota.bytes + bytes > quota.bytes_limit)
    return { code: "clip_quota_total", limit: "bytes" };
  if (quota.today >= quota.today_limit)
    return { code: "clip_quota_daily", retryAfter: quota.retry_after ?? 60 };
  return null;
}

/**
 * The quota refusals the insert raises (0136): 53400 `clip_quota_daily` with
 * the seconds to wait in HINT, 22023 `clip_quota_total` with `clips` or
 * `bytes` in DETAIL. Anything else is not a quota.
 */
export function clipInsertRefusal(
  error: DatabaseRefusal | null,
): ClipRefusal | null {
  if (error?.code === "53400" && error.message === "clip_quota_daily")
    return {
      code: "clip_quota_daily",
      retryAfter: Math.max(1, Number(error.hint) || 60),
    };
  if (error?.code === "22023" && error.message === "clip_quota_total")
    return {
      code: "clip_quota_total",
      limit: error.detail === "bytes" ? "bytes" : "clips",
    };
  return null;
}

export async function publishClip(
  owner: Owner,
  post: ClipPost,
): Promise<
  { ok: true; clip: Published } | { ok: false; refusal: ClipRefusal }
> {
  const refuse = (refusal: ClipRefusal) => ({ ok: false as const, refusal });

  const quota = await readClipQuota(owner);
  if (quota.error) {
    console.error("[clips] quota read failed", quota.error);
    return refuse({ code: "quota_unavailable" });
  }
  const held = clipQuotaRefusal(quota.data, post.video.size);
  if (held) return refuse(held);

  let clip: ProcessedUserClip;
  try {
    clip = await processUserClip(Buffer.from(await post.video.arrayBuffer()), {
      posterMs: post.posterMs,
    });
  } catch (error) {
    if (error instanceof InvalidUserClipError)
      return refuse({
        code: error.code === "too_heavy" ? "clip_poster" : error.code,
      });
    // The clip slot (ClipProcessingBusyError) or the screening's own.
    if (error instanceof ImageProcessingBusyError)
      return refuse({ code: "busy" });
    console.error("[clips] processing failed", error);
    return refuse({ code: "screening_unavailable" });
  }

  let stored: Awaited<ReturnType<typeof uploadClip>>;
  try {
    stored = await uploadClip(clip, owner.id);
  } catch (error) {
    console.error("[clips] upload failed", error);
    return refuse({ code: "upload_failed" });
  }

  const { data, error } = await publishScreenshot(owner, {
    id: crypto.randomUUID(),
    profileId: owner.id,
    igdbId: post.igdbId,
    gameSlug: post.gameSlug,
    imageUrl: stored.poster.key,
    remoteId: null,
    description: post.description,
    containsSpoilers: post.containsSpoilers,
    sensitive: post.authorSensitive || clip.sensitive,
    sensitiveDetected: clip.sensitive,
    visibility: post.visibility,
    ...(post.commentsScope ? { commentsScope: post.commentsScope } : {}),
    // As shown: the database's width and height of a clip.
    width: clip.video.width,
    height: clip.video.height,
    thumbnailUrl: stored.thumbnail.key,
    thumbnailWidth: clip.thumbnail.width,
    thumbnailHeight: clip.thumbnail.height,
    mediaKind: "video",
    videoUrl: stored.video.key,
    videoContainer: clip.video.container,
    videoCodec: clip.video.codec,
    audioCodec: clip.video.audioCodec,
    durationMs: clip.video.durationMs,
    videoBytes: clip.video.optimizedBytes,
    frameRate: clipFrameRate(clip.video.frameRate),
  });
  if (error || !data) {
    console.error("[clips] database insert failed", error);
    // The three files are on Blob and no row names them: nothing could
    // reach them and nothing would ever remove them.
    for (const file of [stored.video, stored.poster, stored.thumbnail])
      await rollbackMedia(file.key, owner.id);
    return refuse(clipInsertRefusal(error) ?? { code: "publish_failed" });
  }
  return { ok: true, clip: data };
}
