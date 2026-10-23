import { commentPlainText } from "@/features/comments/comment-text";

/**
 * The kinds whose title is the start of a comment's words: a comment or a
 * reply to the person (`private.comment_notification_title`, the comment's
 * first 80 characters with each spoiler an ellipsis, or none when code can
 * decide what a spoiler is: a backtick and two pipes) and a like on their
 * comment (the comment's first 80).
 */
const COMMENT_TITLED = new Set([
  "profile_comment",
  "screenshot_comment",
  "post_comment",
  "profile_comment_like",
  "screenshot_comment_like",
  "post_comment_like",
]);

/** How much of a comment the database keeps as a notification's title. */
export const COMMENT_TITLE_CUT = 80;

/**
 * A notification's title as the inbox and a push show it. A comment's is
 * stored as written, in the comment dialect, so it is read as its thread
 * reads it: `**x**` is its words and a code block is left out. Null when
 * nothing worth saying is left (a comment that is all code), so the
 * sentence stands alone. Every other kind's title is already words.
 */
export function notificationTitle(kind: string, title: string | null) {
  if (!title || !COMMENT_TITLED.has(kind)) return title;
  return commentPlainText(title, COMMENT_TITLE_CUT) || null;
}
