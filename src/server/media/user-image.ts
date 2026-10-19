import { acquireImageSlot, loadSharp } from "./image-processing";
import { encodeWebpWithExactFrames } from "./webp-animation";
import {
  profileCropPixels,
  type ProfileCrop,
} from "@/features/media/profile-crop";
import {
  IMAGE_INPUT_TYPES,
  MAX_IMAGE_INPUT_BYTES,
} from "@/features/media/image-input";
export type ImageProcessingPhase =
  "validating" | "cropping" | "optimizing" | "screening" | "publishing";
export type ImageProcessingOptions = {
  crop?: ProfileCrop;
  onPhase?: (phase: ImageProcessingPhase) => void;
  forceScreening?: boolean;
};

export type UserImageKind =
  "avatar" | "banner" | "screenshot" | "journal" | "layout";
/**
 * Everything stored under an owner's prefix: the pictures, and clips (a
 * video with its poster and thumbnail, `user-clip.ts`), which this
 * pipeline never decodes.
 */
export type UserMediaKind = UserImageKind | "clip";
// The browser refuses the same files before sending them, from the same values.
export { MAX_IMAGE_INPUT_BYTES };
export const IMAGE_MIME_TYPES = new Set<string>(IMAGE_INPUT_TYPES);
export const IMAGE_PRESETS = {
  avatar: {
    width: 512,
    height: 512,
    target: 100 * 1024,
    hard: 500 * 1024,
    animatedHard: 4 * 1024 * 1024,
    duration: 15_000,
  },
  banner: {
    width: 1600,
    height: 600,
    target: 320 * 1024,
    hard: 1024 * 1024,
    animatedHard: 6 * 1024 * 1024,
    duration: 20_000,
  },
  screenshot: {
    width: 1920,
    height: 1080,
    target: 650 * 1024,
    hard: 2 * 1024 * 1024,
    animatedHard: 0,
    duration: 0,
  },
  journal: {
    width: 1920,
    height: 1080,
    target: 650 * 1024,
    hard: 2 * 1024 * 1024,
    animatedHard: 0,
    duration: 0,
  },
  // Images placed in a Profile Studio layout: any shape, so a square bound
  // fitted inside, as wide as a banner. An account keeps 15 of them in 10 MB
  // (profile-layout-media.ts), so they are kept small. The static hard limit
  // is a ceiling for pathological input, not a target: opaque noise filling
  // the whole bound still fits at the last quality step (about 0.9 MB), while
  // one still image never takes more than a tenth of the account's bytes.
  layout: {
    width: 1600,
    height: 1600,
    target: 300 * 1024,
    hard: 1024 * 1024,
    animatedHard: 3 * 1024 * 1024,
    duration: 10_000,
  },
} as const;
export const AVIF_QUALITIES = [58, 54, 50, 46] as const;
export const WEBP_QUALITIES = [82, 78, 75] as const;
export const AVIF_EFFORT = 3;
export const WEBP_EFFORT = 4;
export type UserImageErrorCode =
  | "invalid_image"
  | "invalid_crop"
  | "too_large"
  | "invalid_format"
  | "too_many_frames"
  | "too_many_pixels"
  | "animation_too_long"
  | "unsupported_animation"
  // Decoded fine, but still over the kind's hard limit at the last quality
  // step: in practice a long or large animation.
  | "too_heavy";
export class InvalidUserImageError extends Error {
  constructor(
    message: string,
    readonly code: UserImageErrorCode = "invalid_image",
  ) {
    super(message);
  }
}

function isAnimatedPng(input: Buffer) {
  for (let offset = 8; offset + 12 <= input.length;) {
    const length = input.readUInt32BE(offset);
    if (offset + 12 + length > input.length) return false;
    if (input.toString("ascii", offset + 4, offset + 8) === "acTL") return true;
    offset += length + 12;
  }
  return false;
}

export type ProcessedUserImage = {
  buffer: Buffer;
  extension: "avif" | "webp";
  contentType: "image/avif" | "image/webp";
  width: number;
  height: number;
  animated: boolean;
  frames: number;
  originalBytes: number;
  optimizedBytes: number;
  compressionRatio: number;
  processingMs: number;
  timings: {
    metadataMs: number;
    decodeMs: number | null;
    cropMs: number;
    decodeResizeMs: number;
    encodeMs: number;
  };
};

/** Only the semaphore owner calls this; inference and encoding can share one slot. */
export async function processUserImageInSlot(
  input: Buffer,
  kind: UserImageKind,
  mime?: string,
  options: ImageProcessingOptions = {},
): Promise<ProcessedUserImage> {
  const started = performance.now();
  if (!input.length || input.length > MAX_IMAGE_INPUT_BYTES)
    throw new InvalidUserImageError("image exceeds input limit", "too_large");
  const sharp = await loadSharp();
  try {
    options.onPhase?.("validating");
    const source = sharp(input, {
      failOn: "warning",
      limitInputPixels: 40_000_000,
      sequentialRead: true,
      animated: true,
    });
    const metadata = await source.metadata();
    const metadataMs = performance.now() - started;
    let decodeMs: number | null = null;
    let cropMs = 0;
    const frames = metadata.pages ?? 1;
    const width = metadata.width ?? 0;
    const height = metadata.pageHeight ?? metadata.height ?? 0;
    const avif = metadata.format === "heif" && metadata.compression === "av1";
    const realMime = avif ? "image/avif" : `image/${metadata.format}`;
    if (
      !width ||
      !height ||
      !IMAGE_MIME_TYPES.has(realMime) ||
      (mime && mime !== realMime)
    )
      throw new InvalidUserImageError(
        "unsupported image format",
        "invalid_format",
      );
    if (frames > 300)
      throw new InvalidUserImageError(
        "too many animation frames",
        "too_many_frames",
      );
    if (width * height * frames > 40_000_000)
      throw new InvalidUserImageError(
        "image pixel limit exceeded",
        "too_many_pixels",
      );
    // libvips cannot decode AVIF sequences or APNG reliably in this build. Never flatten them silently.
    if (
      frames === 1 &&
      ((avif && input.subarray(0, 64).includes(Buffer.from("avis"))) ||
        (metadata.format === "png" && isAnimatedPng(input)))
    )
      throw new InvalidUserImageError(
        "unsupported animation sequence",
        "unsupported_animation",
      );
    const animated = frames > 1;
    const preset = IMAGE_PRESETS[kind];
    const delay = metadata.delay;
    if (
      animated &&
      (!preset.animatedHard ||
        !delay ||
        delay.length !== frames ||
        delay.some((ms) => !Number.isInteger(ms) || ms <= 0))
    )
      throw new InvalidUserImageError(
        "animation unsupported",
        "unsupported_animation",
      );
    if (animated && delay!.reduce((a, b) => a + b, 0) > preset.duration)
      throw new InvalidUserImageError(
        "animation exceeds duration limit",
        "animation_too_long",
      );
    // Raw resized pixels avoid decoding the original on each quality step. Sharp handles per-frame resizing.
    const oriented = animated ? source : source.rotate();
    let pixels = oriented;
    if (options.crop) {
      if (kind !== "avatar" && kind !== "banner")
        throw new InvalidUserImageError("invalid_crop", "invalid_crop");
      options.onPhase?.("cropping");
      // Decode/coalesce all frames once, then extract the same rectangle from every frame.
      // Extracting a rectangle from a stacked animation directly would lose its later frames.
      const decodeStarted = performance.now();
      const decoded = await oriented
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      decodeMs = performance.now() - decodeStarted;
      const cropStarted = performance.now();
      const frameHeight = decoded.info.pageHeight ?? decoded.info.height;
      const box = profileCropPixels(
        options.crop,
        decoded.info.width,
        frameHeight,
        kind,
      );
      const rowBytes = box.width * 4;
      const frameBytes = rowBytes * box.height;
      const cropped = Buffer.allocUnsafe(frameBytes * frames);
      for (let frame = 0; frame < frames; frame++) {
        for (let row = 0; row < box.height; row++) {
          const start =
            ((frame * frameHeight + box.top + row) * decoded.info.width +
              box.left) *
            4;
          decoded.data.copy(
            cropped,
            frame * frameBytes + row * rowBytes,
            start,
            start + rowBytes,
          );
        }
      }
      pixels = sharp(cropped, {
        animated,
        raw: {
          width: box.width,
          height: box.height * frames,
          channels: 4,
          ...(animated ? { pageHeight: box.height } : {}),
        },
      });
      cropMs = performance.now() - cropStarted;
      console.info("media.crop.complete", {
        kind,
        frames,
        decodeMs: Math.round(decodeMs),
        cropMs: Math.round(cropMs),
      });
    }
    options.onPhase?.("optimizing");
    const resizeStarted = performance.now();
    const resized = await pixels
      .resize({
        width: preset.width,
        height: preset.height,
        fit: "inside",
        withoutEnlargement: true,
      })
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Without a crop libvips fuses decode and resize. Report that combined cost
    // instead of adding an extra decode merely to produce separate measurements.
    const decodeResizeMs = performance.now() - resizeStarted;
    const pageHeight = resized.info.pageHeight ?? resized.info.height;
    const qualities = animated ? WEBP_QUALITIES : AVIF_QUALITIES;
    const hard = animated ? preset.animatedHard : preset.hard;
    let output: Buffer | undefined;
    const encodeStarted = performance.now();
    for (const quality of qualities) {
      const encoder = sharp(resized.data, {
        animated,
        raw: {
          width: resized.info.width,
          height: resized.info.height,
          channels: resized.info.channels,
          ...(animated ? { pageHeight } : {}),
        },
      });
      output = await (
        animated
          ? encoder.webp({
              quality,
              effort: WEBP_EFFORT,
              alphaQuality: 100,
              smartSubsample: true,
              delay,
              loop: metadata.loop ?? 0,
            })
          : encoder.avif({
              quality,
              effort: AVIF_EFFORT,
              chromaSubsampling: "4:4:4",
            })
      ).toBuffer();
      if (animated) {
        const encoded = await sharp(output).metadata();
        if (
          encoded.pages !== frames ||
          JSON.stringify(encoded.delay) !== JSON.stringify(delay) ||
          (encoded.loop ?? 0) !== (metadata.loop ?? 0)
        ) {
          output =
            (await encodeWebpWithExactFrames(sharp, resized.data, {
              width: resized.info.width,
              height: pageHeight,
              channels: resized.info.channels as 3 | 4,
              delay: delay!,
              loop: metadata.loop ?? 0,
              quality,
              effort: WEBP_EFFORT,
              maxBytes: hard,
            })) ?? undefined;
          if (!output) continue;
        }
      }
      if (output.length <= (animated ? hard : preset.target)) break;
    }
    if (!output || output.length > hard)
      throw new InvalidUserImageError(
        "optimized image exceeds hard limit",
        "too_heavy",
      );
    const encodeMs = performance.now() - encodeStarted;
    console.info("media.encode.complete", {
      kind,
      animated,
      frames,
      encodeMs: Math.round(encodeMs),
      inputBytes: input.length,
      outputBytes: output.length,
    });
    const final = await sharp(output).metadata();
    if (
      (final.pages ?? 1) !== frames ||
      (animated &&
        (JSON.stringify(final.delay) !== JSON.stringify(delay) ||
          (final.loop ?? 0) !== (metadata.loop ?? 0)))
    )
      throw new InvalidUserImageError("animation could not be preserved");
    const result: ProcessedUserImage = {
      buffer: output,
      extension: animated ? "webp" : "avif",
      contentType: animated ? "image/webp" : "image/avif",
      width: final.width!,
      height: final.pageHeight ?? final.height!,
      animated,
      frames,
      originalBytes: input.length,
      optimizedBytes: output.length,
      compressionRatio: output.length / input.length,
      processingMs: Math.round(performance.now() - started),
      timings: {
        metadataMs: Math.round(metadataMs),
        decodeMs: decodeMs === null ? null : Math.round(decodeMs),
        cropMs: Math.round(cropMs),
        decodeResizeMs: Math.round(decodeResizeMs),
        encodeMs: Math.round(encodeMs),
      },
    };
    console.info("media.process.complete", {
      type: kind,
      ...result,
      buffer: undefined,
    });
    return result;
  } catch (error) {
    if (error instanceof InvalidUserImageError) throw error;
    if (error instanceof Error && error.message === "invalid_crop")
      throw new InvalidUserImageError("invalid_crop", "invalid_crop");
    throw new InvalidUserImageError("image could not be decoded");
  }
}
export async function processUserImage(
  input: Buffer,
  kind: UserImageKind,
  mime?: string,
) {
  const release = await acquireImageSlot({ timeoutMs: 2000, maxQueued: 2 });
  try {
    return await processUserImageInSlot(input, kind, mime);
  } finally {
    release();
  }
}
