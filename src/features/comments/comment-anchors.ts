/**
 * The places in a conversation a link can land on, named by the URL's hash:
 * the heading a thread starts at, on an item's page (`ContentComments`) or a
 * profile (`ProfileComments`), and one comment, `comment-<public id>`, which
 * older notifications and reports point at. `CommentAnchor` reads the hash
 * and takes the reader there; the thread opens the way to the comment, or
 * sends the reader to its own page when it is not drawn in place
 * (`useCommentLanding`).
 *
 * Plain values, apart from the components that draw them, so a server card
 * builds the link and the root layout's anchor reads it without pulling
 * either component in.
 */

/** Where a thread starts on an item's page (`ContentComments`). */
export const COMMENTS_ANCHOR = "content-comments-title";

/** Where the wall starts on a profile (`ProfileComments`). */
export const PROFILE_COMMENTS_ANCHOR = "profile-comments-title";

const COMMENT_HASH = /^#comment-([A-Za-z0-9_-]{1,64})$/;

export type CommentAnchorTarget = {
  /** The id of the element to land on. */
  id: string;
  /**
   * One comment rather than a thread: it is marked, and held in the middle
   * of the window with what it answers above it; a thread lands at its
   * heading, under the site's header.
   */
  comment: boolean;
};

/**
 * The public id of the comment a URL's hash names, if it names one: what a
 * thread looks for among its rows, and what the comment's own page is
 * addressed by.
 */
export function linkedCommentId(hash: string): string | null {
  return COMMENT_HASH.exec(hash)?.[1] ?? null;
}

/** What a URL's hash (`location.hash`, with its "#") asks to land on, if anything here. */
export function commentAnchorTarget(hash: string): CommentAnchorTarget | null {
  const match = COMMENT_HASH.exec(hash);
  if (match) return { id: `comment-${match[1]}`, comment: true };
  const id = hash.slice(1);
  return id === COMMENTS_ANCHOR || id === PROFILE_COMMENTS_ANCHOR
    ? { id, comment: false }
    : null;
}
