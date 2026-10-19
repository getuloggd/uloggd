import {
  PutObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { ownsMedia, MEDIA_KEY, getMediaUrl } from "@/features/media/media-url";
import type {
  ProcessedUserImage,
  UserMediaKind,
} from "@/server/media/user-image";
export type BlobTransport = Pick<S3Client, "send">;
/**
 * The type each stored extension is uploaded as. Square derives the served
 * Content-Type from the key's extension anyway; sending the same keeps the
 * two from ever disagreeing.
 */
export const MEDIA_CONTENT_TYPES = {
  avif: "image/avif",
  webp: "image/webp",
  webm: "video/webm",
  mp4: "video/mp4",
} as const;
export type MediaExtension = keyof typeof MEDIA_CONTENT_TYPES;
export type MediaContentType = (typeof MEDIA_CONTENT_TYPES)[MediaExtension];
/**
 * What an upload reads of a file: a processed picture, a capture's
 * thumbnail, or a clip's video, poster or thumbnail. The extension and the
 * type must agree (MEDIA_CONTENT_TYPES); the upload refuses a pair that
 * does not.
 */
export type StoredMediaInput = {
  buffer: Buffer;
  extension: MediaExtension;
  contentType: MediaContentType;
  optimizedBytes: number;
};
/** What an upload reads of a picture: a processed image or a capture's thumbnail. */
export type StoredImageInput = Pick<
  ProcessedUserImage,
  "buffer" | "extension" | "contentType" | "optimizedBytes"
>;
/** A clip's three files, each stored under its own random key. */
export type StoredClipInput = {
  video: StoredMediaInput & {
    extension: "webm" | "mp4";
    contentType: "video/webm" | "video/mp4";
  };
  poster: StoredMediaInput & { extension: "avif"; contentType: "image/avif" };
  thumbnail: StoredMediaInput & {
    extension: "webp";
    contentType: "image/webp";
  };
};
const MEDIA_KEY_PREFIX: Record<UserMediaKind, string> = {
  avatar: "avatars",
  banner: "banners",
  screenshot: "screenshots",
  journal: "journal",
  layout: "layout",
  clip: "clips",
};
/** Keys this application may delete: its own prefixes, never a legacy URL. */
export const OWN_MEDIA_PREFIX =
  /^(avatars|banners|screenshots|journal|layout|clips)\//;
/**
 * A new key for one file: `<prefix>/<owner>/<random uuid>.<extension>`.
 * Video extensions exist under `clips/` only; anything MEDIA_KEY would not
 * accept is refused here, before an upload.
 */
export function newMediaKey(
  kind: UserMediaKind,
  userId: string,
  extension: MediaExtension,
) {
  const key = `${MEDIA_KEY_PREFIX[kind]}/${userId}/${randomUUID()}.${extension}`;
  if (!MEDIA_KEY.test(key)) throw new Error("invalid media key");
  return key;
}
/**
 * Keeps a key whose compensating delete failed, for a later retry. The
 * application passes the delete queue (square-blob.ts); without one, or
 * when it fails too, the key is logged as `media.upload.orphan`.
 */
export type RetainMedia = (key: string, owner: string) => Promise<void>;
export function createBlobStore(
  backend: BlobTransport,
  bucket: string,
  retain?: RetainMedia,
) {
  /**
   * Deletes a key an upload that failed may have left, which no row will
   * name. Only failures reach it, so a stored upload waits for nothing; a
   * delete that fails hands the key to `retain` instead of leaving it in
   * Blob for good.
   */
  async function discard(key: string, userId: string) {
    try {
      await backend.send(
        new DeleteObjectCommand({ Bucket: bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
    } catch {
      try {
        if (!retain) throw new Error("no retry queue");
        await retain(key, userId);
      } catch {
        console.error("media.upload.orphan", { key });
      }
    }
  }
  async function upload(
    file: StoredMediaInput,
    userId: string,
    kind: UserMediaKind,
  ) {
    if (MEDIA_CONTENT_TYPES[file.extension] !== file.contentType)
      throw new Error("media content type does not match its extension");
    const key = newMediaKey(kind, userId, file.extension);
    console.info("media.upload.start", {
      type: kind,
      storageKey: key,
      bytes: file.optimizedBytes,
    });
    try {
      await backend.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.contentType,
          CacheControl: "public, max-age=31536000, immutable",
          IfNoneMatch: "*",
        }),
        { abortSignal: AbortSignal.timeout(20_000) },
      );
      console.info("media.upload.success", { storageKey: key });
      return { key, url: getMediaUrl(key) };
    } catch (error) {
      console.error("media.upload.failed", {
        storageKey: key,
        name: error instanceof Error ? error.name : "unknown",
      });
      // A timeout may follow an accepted upload. Compensate without overwriting another UUID.
      await discard(key, userId);
      throw error;
    }
  }
  return {
    upload,
    /**
     * A clip's video, poster and thumbnail, side by side. All three or
     * none: when one fails, the ones already stored are deleted (each failed
     * one compensated itself) and the first error is thrown. A delete that
     * fails too leaves its key to `retain`, like the failed one's own.
     */
    async uploadClip(clip: StoredClipInput, userId: string) {
      const parts = ["video", "poster", "thumbnail"] as const;
      const settled = await Promise.allSettled(
        parts.map((part) => upload(clip[part], userId, "clip")),
      );
      const failed = settled.find((result) => result.status === "rejected");
      if (failed) {
        await Promise.all(
          settled.map(async (result) => {
            if (result.status !== "fulfilled") return;
            await discard(result.value.key, userId);
          }),
        );
        throw failed.reason;
      }
      const [video, poster, thumbnail] = settled.map(
        (result) =>
          (
            result as PromiseFulfilledResult<{
              key: string;
              url: string;
            }>
          ).value,
      );
      return { video, poster, thumbnail };
    },
    async remove(key: string | null, userId: string) {
      if (!key || !MEDIA_KEY.test(key)) return;
      if (!ownsMedia(key, userId)) throw new Error("media ownership mismatch");
      try {
        await backend.send(
          new DeleteObjectCommand({ Bucket: bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(10_000) },
        );
        console.info("media.delete.success", { storageKey: key });
      } catch (error) {
        console.error("media.delete.failed", {
          storageKey: key,
          name: error instanceof Error ? error.name : "unknown",
        });
        throw error;
      }
    },
    async verify(key: string) {
      if (!MEDIA_KEY.test(key)) throw new Error("invalid media key");
      return backend.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(10_000),
      });
    },
  };
}
