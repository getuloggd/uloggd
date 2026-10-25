import type { CommentOn } from "./comment-types";

/**
 * The page of each kind of item, under `/{lang}/`. A screenshot is a shot or
 * a clip, each with its own page; a wall is its owner's profile, keyed by
 * username. Written once here: the notifications route, push targets and
 * the moderation console each kept their own copy.
 */
const POST_ROUTE: Record<Exclude<CommentOn, "profile">, string> = {
  review: "review",
  list: "lists",
  screenshot: "shot",
  diary: "entry",
  award: "awards",
};

/** `review/aB3xY7kQ2m`, `clip/aB3xY7kQ2m`, `u/ana`. */
export function postPath(on: CommentOn, key: string, variant?: string | null) {
  if (on === "profile") return `u/${key}`;
  if (on === "screenshot" && variant === "clip") return `clip/${key}`;
  return `${POST_ROUTE[on]}/${key}`;
}

/** A comment's own page under `/{lang}/`. */
export function commentPath(publicId: string) {
  return `comment/${publicId}`;
}

/** A comment's own page, from the site's root. */
export function commentHref(lang: string, publicId: string) {
  return `/${lang}/${commentPath(publicId)}`;
}
