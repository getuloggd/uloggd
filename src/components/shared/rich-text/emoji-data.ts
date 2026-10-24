import type { EmojiMartData } from "@emoji-mart/data";

/*
 * emoji-mart's emoji for the `:` list a source field opens
 * (docs/architecture/rich-text.md, section 4): the Twemoji set the picker
 * draws, our own chunk (Next emits the JSON as one), loaded the first time a
 * shortcode is typed and searched here without emoji-mart itself, so the
 * editor's chunk never carries the picker.
 */

/** The parts of emoji-mart's data the list reads. */
export type EmojiData = Pick<EmojiMartData, "emojis" | "aliases">;

/** One emoji the list offers. */
export type EmojiFound = {
  /** emoji-mart's id, the same for every shortcode of one emoji. */
  id: string;
  /** The shortcode found, as it is written between the colons. */
  shortcode: string;
  /** The emoji in its default skin: what the text stores. */
  native: string;
};

let loaded: EmojiData | null = null;
let loading: Promise<EmojiData> | null = null;

/**
 * The emoji, downloaded once and kept. A failed download is forgotten, so
 * the next shortcode asks again.
 */
export function loadEmojiData() {
  loading ??= import("@emoji-mart/data/sets/15/twitter.json").then(
    (module) => (loaded = module.default as EmojiData),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** The emoji if they are already here, for what cannot wait for them. */
export function emojiDataLoaded() {
  return loaded;
}

/** An emoji's shortcodes (its id first, then its aliases) and its words. */
type Entry = {
  id: string;
  native: string;
  codes: string[];
  words: string[];
};

const indexes = new WeakMap<EmojiData, Entry[]>();

/** Words as the search compares them: lower case, split at anything else. */
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}+]+/u)
    .filter(Boolean);

function entriesOf(data: EmojiData) {
  let entries = indexes.get(data);
  if (entries) return entries;
  const aliases = new Map<string, string[]>();
  for (const [alias, id] of Object.entries(data.aliases))
    aliases.set(id, [...(aliases.get(id) ?? []), alias]);
  entries = Object.entries(data.emojis).flatMap(([id, emoji]) => {
    const native = emoji.skins[0]?.native;
    if (!native) return [];
    return [
      {
        id,
        native,
        codes: [id, ...(aliases.get(id) ?? [])],
        words: [
          ...new Set([
            ...wordsOf(emoji.name),
            ...(emoji.keywords ?? []).flatMap(wordsOf),
          ]),
        ],
      },
    ];
  });
  indexes.set(data, entries);
  return entries;
}

/** The shorter shortcode first, then in code unit order: a stable order. */
const closer = (a: string, b: string) =>
  a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** How a shortcode meets the query: 0 starts with it, 1 holds it. */
const NOT_FOUND = 4;
const codeRank = (code: string, query: string) =>
  code.startsWith(query) ? 0 : code.includes(query) ? 1 : NOT_FOUND;

/**
 * The emoji a `:query` offers, at most `limit`: the shortcodes starting
 * with it first, then those holding it, then the emoji whose name or
 * keywords hold a word that is the query, then one starting with it. Each
 * group in the shorter shortcode first, so `:fi` offers 🔥 `:fire:` before
 * `:fish:`. emoji-mart's names and keywords are English (its translations
 * carry only the picker's own words), as its picker searches them.
 */
export function searchEmoji(query: string, data: EmojiData, limit = 8) {
  const wanted = query.toLowerCase();
  if (!wanted) return [];
  const ranked: { rank: number; found: EmojiFound }[] = [];
  for (const entry of entriesOf(data)) {
    let rank = NOT_FOUND;
    let shortcode = entry.id;
    for (const code of entry.codes) {
      const own = codeRank(code, wanted);
      if (own < rank || (own === rank && closer(code, shortcode) < 0)) {
        rank = own;
        shortcode = code;
      }
    }
    if (rank === NOT_FOUND) {
      if (entry.words.includes(wanted)) rank = 2;
      else if (entry.words.some((word) => word.startsWith(wanted))) rank = 3;
      else continue;
    }
    ranked.push({
      rank,
      found: { id: entry.id, shortcode, native: entry.native },
    });
  }
  return ranked
    .sort(
      (a, b) => a.rank - b.rank || closer(a.found.shortcode, b.found.shortcode),
    )
    .slice(0, limit)
    .map(({ found }) => found);
}

/**
 * The emoji a whole `:shortcode:` names, by its id or one of its aliases
 * (`:thumbsup:` is 👍), or null. Only the data's own keys count: a
 * `:constructor:` names nothing.
 */
export function emojiById(shortcode: string, data: EmojiData) {
  const code = shortcode.toLowerCase();
  const id = Object.hasOwn(data.emojis, code)
    ? code
    : Object.hasOwn(data.aliases, code)
      ? data.aliases[code]
      : null;
  const native =
    id && Object.hasOwn(data.emojis, id)
      ? data.emojis[id].skins[0]?.native
      : undefined;
  return native && id ? { id, shortcode: code, native } : null;
}
