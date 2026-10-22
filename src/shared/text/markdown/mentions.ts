import { shieldCode } from "./spoiler-syntax";

/**
 * What an `@mention` is, for every reader of one: the Markdown renderer, the
 * plain-text comments (`MentionText`), the editor's highlight and suggestion
 * trigger, and the server.
 *
 * A name is what the database lets a username be (3 to 32 letters, digits
 * and single underscores, starting and ending with a letter or a digit), so
 * a mention is linked whole or not at all: each reader had a pattern of its
 * own, and a name of 25 to 32 characters was linked only in part, or one
 * with a dot or a hyphen was linked to nobody. An `@` right after a word
 * character, another `@`, a slash or a dot is part of something else (an
 * address, a URL), not a mention: `ana@example.com` linked "example.com".
 * Read without regard to case; the link is lower-cased, as usernames are.
 */
const NOT_AFTER = String.raw`(?<![\w@/.])`;
const NAME = String.raw`[a-z0-9](?:[a-z0-9]|_(?!_)){1,30}[a-z0-9]`;

/** A fresh global pattern (a global one keeps state between uses). */
export function mentionPattern() {
  return new RegExp(String.raw`${NOT_AFTER}@(${NAME})(?!\w)`, "gi");
}

/**
 * A mention being typed, ending where the caret is: an `@` where a mention
 * can start and the start of a name. The editor anchors it to the caret.
 */
export const MENTION_QUERY = new RegExp(
  String.raw`${NOT_AFTER}@(?:[a-z0-9][a-z0-9_]{0,31})?`,
  "i",
);

/** The profile a mention links to. */
export function mentionTarget(username: string) {
  return username.toLowerCase();
}

/**
 * The people a Markdown text mentions, lower-cased, once each, in the order
 * they first appear. Code is code, as on the page: a name in backticks is
 * not a mention.
 */
export function extractMentions(text: string) {
  const { shielded } = shieldCode(text);
  return [
    ...new Set(
      Array.from(shielded.matchAll(mentionPattern()), (match) =>
        mentionTarget(match[1]),
      ),
    ),
  ];
}
