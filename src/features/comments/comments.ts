export const COMMENT_MAX_CHARACTERS = 500;

/**
 * How many levels a thread holds, the comment answered by none counting as
 * the first: the database refuses a reply below the last
 * (`create_content_comment`, `create_profile_comment`), so Reply shows only
 * above it.
 */
export const COMMENT_LEVELS = { content: 6, profile: 6 } as const;

/**
 * Levels a thread draws in place; below them a comment ends in "Continuar
 * conversa", a link to its own page.
 */
export const INLINE_LEVELS = 3;

/** More replies than this fold, leaving the first `COLLAPSED_SHOWN` open. */
export const COLLAPSE_AFTER = 3;
export const COLLAPSED_SHOWN = 2;

/** PostgreSQL char_length counts Unicode code points, not UTF-16 units. */
export function commentCharacterCount(value: string) {
  return Array.from(value).length;
}

export function normalizeCommentBody(value: string) {
  return value.replace(/\r\n?/g, "\n").replace(/^[ \t\n]+|[ \t\n]+$/g, "");
}

export function limitCommentInput(
  value: string,
  maximum = COMMENT_MAX_CHARACTERS,
) {
  const characters = Array.from(value.replace(/\r\n?/g, "\n"));
  return characters.length > maximum
    ? characters.slice(0, maximum).join("")
    : characters.join("");
}

export function containsDisallowedCommentControls(value: string) {
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value);
}

export function isValidCommentBody(value: string) {
  const normalized = normalizeCommentBody(value);
  const length = commentCharacterCount(normalized);
  return (
    length >= 1 &&
    length <= COMMENT_MAX_CHARACTERS &&
    !containsDisallowedCommentControls(normalized)
  );
}

/**
 * A comment's two spoiler marks as the routes send them: the author's own
 * and staff's, which readers see combined as `contains_spoilers`. Absent
 * from an answer by a build from before the two were kept apart (a replica
 * not yet replaced in a rolling deploy): read as unmarked.
 */
type CommentSpoilerMarks = {
  author_spoilers?: boolean;
  staff_spoilers?: boolean;
};

/**
 * Where the edit form's spoiler switch starts. The author's own mark, never
 * the combined flag: on a comment staff marked, the flag read as the
 * author's, and switching it off saved nothing (an author cannot lift staff's
 * mark), so the comment came back covered with no reason given. `staff` says
 * that moderation keeps it covered whatever the switch says.
 */
export function editSpoilerMark(comment: CommentSpoilerMarks) {
  const own = comment.author_spoilers === true;
  return { from: own, to: own, staff: comment.staff_spoilers === true };
}
