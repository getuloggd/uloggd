import type {
  ClipProbe,
  MediaNative,
} from "@/integrations/media-native/native";
import type { StoredClipInput } from "@/integrations/square/blob-storage-core";
import {
  isClipErrorCode,
  MAX_CLIP_BYTES,
  type ClipErrorCode,
} from "@/features/media/clip-limits";
import {
  acquireClipSlot,
  loadSharp,
  type ImageSlotOptions,
} from "./image-processing";
import { classifyFrames } from "./server-image-screening";
import type { ScreeningFrame } from "./server-image-views";
import { SCREENSHOT_THUMBNAIL } from "./screenshot-thumbnail";
import { AVIF_EFFORT, AVIF_QUALITIES, IMAGE_PRESETS } from "./user-image";

/**
 * A clip upload, from the bytes the browser sent to the three files that
 * are published: the video as it was encoded but in a new file without any
 * metadata, its poster and its thumbnail. Sibling of `user-image.ts`; the
 * native module (media-native/) does the reading, the remux and the
 * decoding, and refuses anything outside the rules with a stable code.
 *
 * 1. probe: the clip is what it says (VP9 + Opus in WebM, or H.264 + AAC in
 *    MP4), within 60 s, 7 MiB, 1920 pixels and 60 frames a second, with a
 *    keyframe at least every 2.5 s;
 * 2. sanitize: the remuxed copy, which is what is screened and published;
 * 3. frames: the keyframes at six moments spread over the clip and at the
 *    poster's, decoded by the server itself (a poster from the browser is
 *    never trusted);
 * 4. screening: those frames through the server's nsfwjs, as a picture's
 *    views are. A sensitive verdict flags the clip, as it flags a capture;
 * 5. the poster (AVIF, the screenshot preset) and its 640 px WebP thumbnail.
 *
 * One clip at a time per worker (`acquireClipSlot`): a second one is
 * refused with ClipProcessingBusyError, which a route answers 503 busy.
 */

/** Moments spread over the clip whose keyframes are screened. */
export const CLIP_SCREENING_MOMENTS = 6;
/** Screening frames are decoded no larger than this; the views shrink them anyway. */
const SCREENING_SIDE = 768;
const POSTER = IMAGE_PRESETS.screenshot;

export class InvalidUserClipError extends Error {
  constructor(
    readonly code: ClipErrorCode | "too_heavy",
    message: string,
  ) {
    super(message);
    this.name = "InvalidUserClipError";
  }
}

export type ProcessUserClipOptions = {
  /** The moment the author picked for the poster, in milliseconds; held inside the clip. */
  posterMs?: number;
  /** How long a clip may wait for the worker's clip slot (default: not at all). */
  slot?: ImageSlotOptions;
};

/** For tests: the module and the classifier, real unless replaced. */
export type UserClipDependencies = {
  native?: MediaNative;
  classify?: typeof classifyFrames;
};

export type ProcessedUserClip = {
  video: StoredClipInput["video"] & {
    /** The sanitized copy's probe: what is published. */
    probe: ClipProbe;
    container: ClipProbe["container"];
    codec: ClipProbe["videoCodec"];
    audioCodec: ClipProbe["audioCodec"];
    /** As shown (the database's width and height). */
    width: number;
    height: number;
    durationMs: number;
    frameRate: number;
  };
  poster: StoredClipInput["poster"] & { width: number; height: number };
  thumbnail: StoredClipInput["thumbnail"] & { width: number; height: number };
  sensitive: boolean;
  sensitiveReason: string | null;
  /** Distinct frames screened. */
  frames: number;
  timings: {
    probeMs: number;
    sanitizeMs: number;
    decodeMs: number;
    screenMs: number;
    encodeMs: number;
    totalMs: number;
  };
};

/** The native module's refusals become InvalidUserClipError; anything else is a fault. */
async function refusing<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (isClipErrorCode(code))
      throw new InvalidUserClipError(
        code,
        error instanceof Error ? error.message : code,
      );
    throw error;
  }
}

/**
 * The moments screened: six spread from the first frame to the last
 * (the keyframe at or before each is what is decoded), then the poster's.
 */
export function clipScreeningMoments(durationMs: number, posterMs: number) {
  const moments = Array.from({ length: CLIP_SCREENING_MOMENTS }, (_, index) =>
    Math.round((index * durationMs) / (CLIP_SCREENING_MOMENTS - 1)),
  );
  return [...moments, posterMs];
}

async function encodePoster(frame: {
  rgba: Buffer;
  width: number;
  height: number;
}) {
  const sharp = await loadSharp();
  const resized = await sharp(frame.rgba, {
    raw: { width: frame.width, height: frame.height, channels: 4 },
  })
    .resize({
      width: POSTER.width,
      height: POSTER.height,
      fit: "inside",
      withoutEnlargement: true,
    })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raw = {
    width: resized.info.width,
    height: resized.info.height,
    channels: resized.info.channels,
  };
  let poster: Buffer | undefined;
  for (const quality of AVIF_QUALITIES) {
    // 4:2:0 like the video it comes from: 4:4:4, the screenshot preset's,
    // would only spend bytes on chroma the decoder never had.
    poster = await sharp(resized.data, { raw })
      .avif({ quality, effort: AVIF_EFFORT, chromaSubsampling: "4:2:0" })
      .toBuffer();
    if (poster.length <= POSTER.target) break;
  }
  if (!poster || poster.length > POSTER.hard)
    throw new InvalidUserClipError("too_heavy", "the poster exceeds its limit");
  const thumbnail = await sharp(resized.data, { raw })
    .resize({
      width: SCREENSHOT_THUMBNAIL.width,
      height: SCREENSHOT_THUMBNAIL.height,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({
      quality: SCREENSHOT_THUMBNAIL.quality,
      effort: SCREENSHOT_THUMBNAIL.effort,
      smartSubsample: true,
    })
    .toBuffer({ resolveWithObject: true });
  return {
    poster: {
      buffer: poster,
      extension: "avif" as const,
      contentType: "image/avif" as const,
      optimizedBytes: poster.length,
      width: raw.width,
      height: raw.height,
    },
    thumbnail: {
      buffer: thumbnail.data,
      extension: "webp" as const,
      contentType: "image/webp" as const,
      optimizedBytes: thumbnail.data.length,
      width: thumbnail.info.width,
      height: thumbnail.info.height,
    },
  };
}

export async function processUserClip(
  input: Buffer,
  options: ProcessUserClipOptions = {},
  dependencies: UserClipDependencies = {},
): Promise<ProcessedUserClip> {
  const started = performance.now();
  if (!input.length)
    throw new InvalidUserClipError("clip_container", "the clip is empty");
  if (input.length > MAX_CLIP_BYTES)
    throw new InvalidUserClipError("clip_size", "the clip exceeds 7 MiB");
  const release = await acquireClipSlot(options.slot);
  try {
    const native =
      dependencies.native ??
      (await (
        await import("@/integrations/media-native/native")
      ).loadMediaNative());
    const classify = dependencies.classify ?? classifyFrames;

    let mark = performance.now();
    await refusing(() => native.probeClip(input));
    const probeMs = performance.now() - mark;

    mark = performance.now();
    const video = await refusing(() => native.sanitizeClip(input));
    const probe = await refusing(() => native.probeClip(video));
    const sanitizeMs = performance.now() - mark;

    const posterMs = Math.min(
      Math.max(0, Number.isFinite(options.posterMs) ? options.posterMs! : 0),
      probe.durationMs,
    );
    mark = performance.now();
    const screening = await refusing(() =>
      native.clipFrames(
        video,
        clipScreeningMoments(probe.durationMs, posterMs),
        SCREENING_SIDE,
      ),
    );
    const [posterFrame] = await refusing(() =>
      native.clipFrames(video, [posterMs], POSTER.width),
    );
    const decodeMs = performance.now() - mark;

    mark = performance.now();
    const frames: ScreeningFrame[] = screening.map((frame) => ({
      data: frame.rgba,
      width: frame.width,
      height: frame.height,
      channels: 4,
    }));
    const screened = await classify(frames);
    const screenMs = performance.now() - mark;

    mark = performance.now();
    const { poster, thumbnail } = await encodePoster(posterFrame);
    const encodeMs = performance.now() - mark;

    const result: ProcessedUserClip = {
      video: {
        buffer: video,
        ...(probe.container === "webm"
          ? { extension: "webm" as const, contentType: "video/webm" as const }
          : { extension: "mp4" as const, contentType: "video/mp4" as const }),
        optimizedBytes: video.length,
        probe,
        container: probe.container,
        codec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        width: probe.displayWidth,
        height: probe.displayHeight,
        durationMs: probe.durationMs,
        frameRate: probe.frameRate,
      },
      poster,
      thumbnail,
      sensitive: screened.verdict.sensitive,
      sensitiveReason: screened.verdict.reason ?? null,
      frames: screened.metrics.frames,
      timings: {
        probeMs: Math.round(probeMs),
        sanitizeMs: Math.round(sanitizeMs),
        decodeMs: Math.round(decodeMs),
        screenMs: Math.round(screenMs),
        encodeMs: Math.round(encodeMs),
        totalMs: Math.round(performance.now() - started),
      },
    };
    console.info("media.clip.complete", {
      container: probe.container,
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      inputBytes: input.length,
      videoBytes: video.length,
      durationMs: probe.durationMs,
      frames: result.frames,
      sensitive: result.sensitive,
      ...result.timings,
    });
    return result;
  } finally {
    release();
  }
}
