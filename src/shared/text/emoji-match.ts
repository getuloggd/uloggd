import twemoji from "@twemoji/api";

/**
 * Where the emoji in a piece of text are, and which Twemoji image draws each.
 *
 * Every place that draws emoji as images reads them from here: text React
 * renders (lib/emoji.tsx), markdown (lib/rehype-emoji.ts) and the page-wide
 * pass over what neither of those covers (components/twemoji-manager.tsx).
 * They used to keep a copy each, so a fix in one left the other two drawing
 * the same text differently.
 */

const ZERO_WIDTH_JOINER = "‍";
const VARIATION_SELECTOR = /️/g;

/**
 * Emoji the bundled pattern does not recognise: ☝ ⛷ ⛹ ✌ ✍, and 🏋 🏌 🕴 🕵
 * 🖐 outside the plane of the first five (found when the emoji picker's
 * whole set was held to this matcher).
 *
 * All ten can take a skin tone, and @twemoji/api 17.0.3 (the latest) only
 * matches what follows them, so "✌️" came back as a lone variation selector
 * with no image, and "✌🏽" as a bare skin-tone swatch next to a plain ✌.
 * When a match starts right after one of these, the base belongs to it.
 */
const MISSED_BASES = new Set([
  0x261d, 0x26f7, 0x26f9, 0x270c, 0x270d, 0x1f3cb, 0x1f3cc, 0x1f574, 0x1f575,
  0x1f590,
]);
const SKIN_TONE = /^[\u{1F3FB}-\u{1F3FF}]/u;

/** How many UTF-16 units the code point ending at `offset` takes. */
function widthBefore(text: string, offset: number) {
  const low = text.charCodeAt(offset - 1);
  const high = text.charCodeAt(offset - 2);
  return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff
    ? 2
    : 1;
}

export type EmojiMatch = {
  /** The characters as written, for the image's alt text. */
  raw: string;
  /** Where they start in the text, in UTF-16 units. */
  offset: number;
  src: string;
};

/**
 * Joined sequences whose Twemoji file is named without their U+FE0F, unlike
 * every other: the name twemoji's rule gives (`1f441-fe0f-200d-1f5e8-fe0f`
 * for the eye in a speech bubble) does not exist, and the image never drew.
 * `build-emoji-sheet.mjs` names any other it meets.
 */
const RENAMED = new Map([["1f441-fe0f-200d-1f5e8-fe0f", "1f441-200d-1f5e8"]]);

/**
 * The name of an emoji's Twemoji image, as twemoji names it: the code points
 * in hex joined by "-", without U+FE0F unless the emoji is a joined
 * sequence. The emoji picker's images and the sprite sheet built by
 * `scripts/maintenance/build-emoji-sheet.mjs` (held to this by its test) use
 * it too, so the picker shows the art the page will draw.
 */
export function iconId(raw: string) {
  const id = twemoji.convert.toCodePoint(
    raw.includes(ZERO_WIDTH_JOINER) ? raw : raw.replace(VARIATION_SELECTOR, ""),
  );
  return RENAMED.get(id) ?? id;
}

/** Where the Twemoji SVG named `id` is served from. */
export function twemojiSrc(id: string) {
  return `${twemoji.base}svg/${id}.svg`;
}

export function findEmoji(text: string): EmojiMatch[] {
  const found: EmojiMatch[] = [];
  twemoji.replace(text, (...args: unknown[]) => {
    let raw = args[0] as string;
    let offset = args[args.length - 2] as number;
    const width = offset > 0 ? widthBefore(text, offset) : 0;
    const before = width ? (text.codePointAt(offset - width) ?? -1) : -1;
    if (
      MISSED_BASES.has(before) &&
      (raw.startsWith("️") || SKIN_TONE.test(raw))
    ) {
      raw = text.slice(offset - width, offset) + raw;
      offset -= width;
    }
    const id = iconId(raw);
    if (id) found.push({ raw, offset, src: twemojiSrc(id) });
    return raw;
  });
  return found;
}

/**
 * The text cut at its emoji: plain runs as strings, emoji as their match.
 * Null when there is nothing to draw, so callers can leave the text alone.
 */
export function splitEmoji(text: string): (string | EmojiMatch)[] | null {
  const matches = findEmoji(text);
  if (matches.length === 0) return null;
  const parts: (string | EmojiMatch)[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.offset > cursor) parts.push(text.slice(cursor, match.offset));
    parts.push(match);
    cursor = match.offset + match.raw.length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
