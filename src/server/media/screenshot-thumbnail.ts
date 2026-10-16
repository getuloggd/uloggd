import { acquireImageSlot, loadSharp } from "./image-processing";
import {
  IMAGE_MIME_TYPES,
  InvalidUserImageError,
  MAX_IMAGE_INPUT_BYTES,
} from "./user-image";

/**
 * Capture thumbnails (migration 0133): a roughly 640px wide WebP stored next
 * to each screenshot. The gallery grid, the profile block and the feed show
 * a capture in a tile a few hundred pixels wide, and without a thumbnail
 * they load the stored picture of up to 1920x1080 for it, 48 to a page, on
 * phones too. The capture's page and the lightbox keep the full picture.
 *
 * Shared by the upload routes and the backfill (`npm run
 * media:screenshot-thumbnails`), so it carries no server-only marker.
 */
export const SCREENSHOT_THUMBNAIL = {
  width: 640,
  // A bound for very tall pictures (legacy captures were never resized);
  // the tiles crop to 16:9, so the height past this is never seen.
  height: 1280,
  quality: 72,
  effort: 4,
} as const;

/** The shape `uploadImage` stores, so a thumbnail is uploaded like a picture. */
export type ScreenshotThumbnail = {
  buffer: Buffer;
  extension: "webp";
  contentType: "image/webp";
  width: number;
  height: number;
  optimizedBytes: number;
};

/**
 * A thumbnail of `source`: the processed capture at upload, or the stored
 * picture (an owned AVIF or a legacy ImgChest file) in the backfill. Never
 * enlarged, oriented as the picture is shown, sRGB, no metadata, and only
 * the first frame of an animated legacy file. Only the image slot's owner
 * calls this.
 */
export async function makeScreenshotThumbnailInSlot(
  source: Buffer,
): Promise<ScreenshotThumbnail> {
  if (!source.length || source.length > MAX_IMAGE_INPUT_BYTES)
    throw new InvalidUserImageError("image exceeds input limit", "too_large");
  const sharp = await loadSharp();
  try {
    // The source is a picture already published and shown, so a warning a
    // browser draws past (a truncated legacy JPEG) does not keep it from a
    // thumbnail; a real decoding error still does.
    const image = sharp(source, {
      failOn: "error",
      limitInputPixels: 40_000_000,
      sequentialRead: true,
    });
    const metadata = await image.metadata();
    const avif = metadata.format === "heif" && metadata.compression === "av1";
    const mime = avif ? "image/avif" : `image/${metadata.format}`;
    if (!metadata.width || !metadata.height || !IMAGE_MIME_TYPES.has(mime))
      throw new InvalidUserImageError(
        "unsupported image format",
        "invalid_format",
      );
    const { data, info } = await image
      .autoOrient()
      .resize({
        width: SCREENSHOT_THUMBNAIL.width,
        height: SCREENSHOT_THUMBNAIL.height,
        fit: "inside",
        withoutEnlargement: true,
      })
      .toColourspace("srgb")
      .webp({
        quality: SCREENSHOT_THUMBNAIL.quality,
        effort: SCREENSHOT_THUMBNAIL.effort,
        smartSubsample: true,
      })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: data,
      extension: "webp",
      contentType: "image/webp",
      width: info.width,
      height: info.height,
      optimizedBytes: data.length,
    };
  } catch (error) {
    if (error instanceof InvalidUserImageError) throw error;
    throw new InvalidUserImageError("image could not be decoded");
  }
}

/** The same, waiting for the worker's image slot like every other encode. */
export async function makeScreenshotThumbnail(source: Buffer) {
  const release = await acquireImageSlot({ timeoutMs: 2000, maxQueued: 2 });
  try {
    return await makeScreenshotThumbnailInSlot(source);
  } finally {
    release();
  }
}

export type StoredScreenshotThumbnail = {
  key: string;
  width: number;
  height: number;
};

/**
 * At upload, a thumbnail is a convenience, not part of the capture: the
 * grids show the full picture when there is none, and the backfill makes
 * the missing ones. So a failure here (the image slot busy, the draft's
 * stored picture unreachable, storage refusing the file) is logged and the
 * capture is published without a thumbnail rather than refused. `upload`
 * stores the file under the uploader's screenshots/ prefix and removes its
 * own half-written object when it fails.
 */
export async function storeScreenshotThumbnail(
  source: () => Buffer | Promise<Buffer>,
  upload: (image: ScreenshotThumbnail) => Promise<{ key: string }>,
  make: (
    source: Buffer,
  ) => Promise<ScreenshotThumbnail> = makeScreenshotThumbnail,
): Promise<StoredScreenshotThumbnail | null> {
  let thumbnail: ScreenshotThumbnail;
  try {
    thumbnail = await make(await source());
  } catch (error) {
    console.warn("media.thumbnail.skipped", {
      step: "process",
      name: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
  try {
    const { key } = await upload(thumbnail);
    console.info("media.thumbnail.stored", {
      storageKey: key,
      width: thumbnail.width,
      height: thumbnail.height,
      bytes: thumbnail.optimizedBytes,
    });
    return { key, width: thumbnail.width, height: thumbnail.height };
  } catch (error) {
    console.warn("media.thumbnail.skipped", {
      step: "upload",
      name: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
}
