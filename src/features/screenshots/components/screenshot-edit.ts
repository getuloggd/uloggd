/**
 * What the edit dialog sends for a shot's description, given what the shot
 * had and what the field holds now: the text, trimmed; an empty text when
 * the person emptied a description that was there, which takes it away; and
 * null when there was none and still is, which keeps what is there.
 *
 * Not the empty text every time: during a rolling deploy the page can reach
 * a replica still on the previous build, whose update writes
 * `coalesce($2, description)` and so stores the empty text, which
 * screenshots_description_check refuses. Changing only the visibility or
 * the spoilers of a shot without a description would then fail until both
 * replicas were replaced. Pure, so the rule is tested without a browser.
 */
export function editedDescription(before: string, typed: string) {
  return typed.trim() || (before ? "" : null);
}
