import type { CommentGif } from "./comment-types";

/**
 * KLIPY's media hosts. A comment's GIF points only here, over https: the
 * routes refuse anything else and the database repeats the check
 * (`private.comment_gif_valid`, migration 0140).
 */
const KLIPY_MEDIA = /^https:\/\/static[12]?\.klipy\.com\/[^\s"'<>\\]{1,500}$/;
const SLUG = /^[A-Za-z0-9_-]{1,100}$/;
const KEYS = [
  "provider",
  "slug",
  "title",
  "width",
  "height",
  "mp4",
  "webp",
  "poster",
] as const;

const side = (value: unknown) =>
  Number.isInteger(value) &&
  (value as number) >= 1 &&
  (value as number) <= 4096;

/** A GIF a comment may carry, in exactly the stored shape and nothing more. */
export function isCommentGif(value: unknown): value is CommentGif {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const gif = value as Record<string, unknown>;
  const keys = Object.keys(gif);
  return (
    keys.length === KEYS.length &&
    KEYS.every((key) => keys.includes(key)) &&
    gif.provider === "klipy" &&
    typeof gif.slug === "string" &&
    SLUG.test(gif.slug) &&
    typeof gif.title === "string" &&
    Array.from(gif.title).length <= 200 &&
    side(gif.width) &&
    side(gif.height) &&
    [gif.mp4, gif.webp, gif.poster].every(
      (url) => typeof url === "string" && KLIPY_MEDIA.test(url),
    )
  );
}
