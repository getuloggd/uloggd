import { shieldCode } from "./spoiler-syntax";

/**
 * What an `@mention` is, for every reader of one: the Markdown renderer, the
 * compact texts (`RichText`) and the plain ones still drawn by `MentionText`,
 * the editor's highlight and suggestion trigger, and the server.
 *
 * A name is what the database lets a username be (3 to 32 letters, digits
 * and single underscores, starting and ending with a letter or a digit), so
 * a mention is linked whole or not at all: each reader had a pattern of its
 * own, and a name of 25 to 32 characters was linked only in part, or one
 * with a dot or a hyphen was linked to nobody. An `@` right after a letter,
 * a digit, a combining mark, an underscore, another `@`, a slash or a dot is
 * part of something else (an address, a URL), not a mention:
 * `ana@example.com` linked "example.com". Letters are any script's, so
 * `josé@example.com` is an address too, and a name followed by one (`@anaé`)
 * is a longer word, not a mention. A variation selector and an enclosing
 * mark (the keycap's) end an emoji rather than a word, so `❤️@ana` and
 * `1️⃣@ana` mention ana as `😀@ana` does.
 *
 * Read without regard to case, written out as `A-Z` rather than with the `i`
 * flag: under `iu` an ASCII class also matches the Kelvin sign and the long
 * s, which no username holds. The link is lower-cased, as usernames are.
 */
const WORD = String.raw`\p{L}\p{N}\p{M}_`;
// The lookahead inside the look-behind leaves those emoji marks out.
const NOT_AFTER = String.raw`(?<!(?![\p{Variation_Selector}\p{Me}])[${WORD}@/.])`;
const NOT_BEFORE = String.raw`(?![${WORD}])`;
const NAME = String.raw`[a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9]`;

/** A fresh global pattern (a global one keeps state between uses). */
export function mentionPattern() {
  return new RegExp(String.raw`${NOT_AFTER}@(${NAME})${NOT_BEFORE}`, "gu");
}

/**
 * A mention being typed, ending where the caret is: an `@` where a mention
 * can start and the start of a name. The editor anchors it to the caret.
 */
export const MENTION_QUERY = new RegExp(
  String.raw`${NOT_AFTER}@(?:[a-zA-Z0-9][a-zA-Z0-9_]{0,31})?`,
  "u",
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
