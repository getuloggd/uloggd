/**
 * The kinds whose sentence ends on a comment: one written to the person, a
 * reply to theirs, a like on theirs. Their title is the comment's words
 * (`notification-title.ts` reads it as the thread does), quoted after a
 * colon: "curtiu seu comentário no clip: Boa!". The title module reads this
 * one list, so the words and the colon cannot disagree about a seventh kind;
 * it lives here because this module imports nothing, and the inbox, on every
 * page, would otherwise bring the title's Markdown reader along.
 */
export const COMMENT_KINDS = new Set([
  "profile_comment",
  "screenshot_comment",
  "post_comment",
  "profile_comment_like",
  "screenshot_comment_like",
  "post_comment_like",
]);

/** What the inbox says after a notification's label. */
export type NotificationLineEnd = {
  /** Whether the label ends in a colon, which only a comment's ever does. */
  colon: boolean;
  /** The title after the label, or null when there is none to show. */
  words: string | null;
  /** Whether a "GIF" tag stands where a comment's words would be. */
  gif: boolean;
};

/**
 * What follows a notification's label, and whether a colon introduces it.
 *
 * A comment's notice quotes its words after a colon. Some comments have none
 * to quote (a GIF alone, only code, a comment or reply marked as a spoiler),
 * their title is null, and the line used to end on the colon, which read as
 * a bug. So the colon is said only when something follows it: the words, or
 * for a GIF with no words a small "GIF" tag in their place. Never the GIF
 * itself: the inbox loads no media, and KLIPY's attribution would come with
 * any GIF shown. `comment_gif` says the comment has a GIF, not that it has
 * nothing else, so a spoiler with words and a GIF reads as the tag alone
 * too: its words are withheld either way, and the tag shows none of them. A
 * server from before `comment_gif` sends none, which counts as no GIF.
 * Every other kind's title follows its label with no colon ("curtiu sua
 * avaliação de Hades").
 */
export function notificationLineEnd(item: {
  kind: string;
  target_title: string | null;
  comment_gif?: boolean;
}): NotificationLineEnd {
  const words = item.target_title?.trim() ? item.target_title : null;
  if (!COMMENT_KINDS.has(item.kind)) return { colon: false, words, gif: false };
  const gif = !words && item.comment_gif === true;
  return { colon: Boolean(words) || gif, words, gif };
}
