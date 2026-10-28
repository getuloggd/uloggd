import { commentPlainText } from "@/features/comments/comment-text";
import { COMMENT_KINDS } from "@/features/notifications/notification-line";

/** How much of a comment the database keeps as a notification's title. */
export const COMMENT_TITLE_CUT = 80;

/**
 * A notification's title as the inbox and a push show it. On the kinds about
 * a comment (`COMMENT_KINDS`) it is the start of the comment's words: for a
 * comment or a reply to the person, `private.comment_notification_title`
 * keeps the comment's first 80 characters with each spoiler an ellipsis, or
 * none when code can decide what a spoiler is (a backtick and two pipes);
 * for a like on their comment, the comment's first 80. It is stored as
 * written, in the comment dialect, so it is read as its thread reads it:
 * `**x**` is its words and a code block is left out. Null when nothing worth
 * saying is left (a comment that is all code), so the sentence stands alone.
 * Every other kind's title is already words.
 */
export function notificationTitle(kind: string, title: string | null) {
  if (!title || !COMMENT_KINDS.has(kind)) return title;
  return commentPlainText(title, COMMENT_TITLE_CUT) || null;
}
