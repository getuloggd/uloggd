import type { ResolvedPos } from "@tiptap/pm/model";
import {
  PluginKey,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import { loadEmojiData, searchEmoji, type EmojiFound } from "./emoji-data";
import { reopensSuggestion } from "./suggestion-reopen";

/**
 * Emoji by `:`, as Discord offers them (docs/architecture/rich-text.md,
 * section 5), without React: the suggestion plugin's options and a small
 * store its render callbacks feed, as `mention-suggestion.ts` does for
 * people. Typing `:` and two letters of a shortcode lists the emoji it
 * names; the one picked is written as the emoji itself, which is what the
 * text stores. The list is `EmojiSuggestions`, and a whole `:shortcode:`
 * typed out becomes its emoji in `extensions/source-emoji.ts`.
 */

export type EmojiSnapshot = {
  /** Emoji are listed: the list is on screen. */
  open: boolean;
  query: string;
  items: EmojiFound[];
  /** The highlighted emoji's index. */
  active: number;
  /** The listed emoji are for an earlier query; a newer search is coming. */
  loading: boolean;
  /** Where the `:` being typed is on screen. */
  anchor: (() => DOMRect | null) | null;
  /** Changes on every update, so the popup follows the caret. */
  version: number;
};

const CLOSED: EmojiSnapshot = {
  open: false,
  query: "",
  items: [],
  active: 0,
  loading: false,
  anchor: null,
  version: 0,
};

type PickEmoji = (emoji: EmojiFound) => void;

export type EmojiStore = ReturnType<typeof createEmojiStore>;

/**
 * The list's state, kept as the people list keeps its own: while the next
 * query is searched (the emoji's first download, mostly), the last emoji
 * stay listed and Enter and Tab wait for the new ones.
 */
export function createEmojiStore() {
  let snapshot = CLOSED;
  let pick: PickEmoji | null = null;
  const listeners = new Set<() => void>();
  const emit = (next: EmojiSnapshot) => {
    snapshot = { ...next, version: snapshot.version + 1 };
    listeners.forEach((listener) => listener());
  };

  const store = {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,

    /** The plugin's `onStart` and `onUpdate`. */
    update(props: {
      query: string;
      items: EmojiFound[];
      loading: boolean;
      clientRect?: (() => DOMRect | null) | null;
      command: PickEmoji;
    }) {
      pick = props.command;
      const items =
        props.loading && props.items.length === 0
          ? snapshot.items
          : props.items;
      const same =
        items.length === snapshot.items.length &&
        items.every((emoji, index) => emoji.id === snapshot.items[index]?.id);
      emit({
        ...snapshot,
        open: items.length > 0,
        query: props.query,
        items,
        active: same ? Math.min(snapshot.active, items.length - 1) : 0,
        loading: props.loading,
        anchor: props.clientRect ?? snapshot.anchor,
      });
    },

    /** The plugin's `onExit`. */
    close() {
      pick = null;
      if (snapshot.open || snapshot.query || snapshot.loading) emit(CLOSED);
    },

    highlight(index: number) {
      if (!snapshot.open || index === snapshot.active) return;
      const last = snapshot.items.length - 1;
      emit({ ...snapshot, active: Math.max(0, Math.min(last, index)) });
    },

    /** Writes the emoji; false when there is none to write. */
    choose(index = snapshot.active) {
      const emoji = snapshot.items[index];
      if (!snapshot.open || snapshot.loading || !emoji || !pick) return false;
      pick(emoji);
      return true;
    },

    /**
     * The plugin's `onKeyDown`, while a shortcode is being typed: true when
     * the list took the key. Escape is the plugin's own (it closes the list
     * and keeps it closed for this `:`).
     */
    keyDown(key: string) {
      if (!snapshot.open) return false;
      const last = snapshot.items.length - 1;
      switch (key) {
        case "ArrowDown":
          store.highlight(snapshot.active >= last ? 0 : snapshot.active + 1);
          return true;
        case "ArrowUp":
          store.highlight(snapshot.active <= 0 ? last : snapshot.active - 1);
          return true;
        case "Home":
          store.highlight(0);
          return true;
        case "End":
          store.highlight(last);
          return true;
        case "Enter":
        case "Tab":
          store.choose();
          return true;
        default:
          return false;
      }
    },
  };
  return store;
}

/** The letters a shortcode needs before the list opens. */
export const EMOJI_QUERY_MIN = 2;

/**
 * How far back of the caret a shortcode is looked for: longer than any of
 * emoji-mart's, so a long line is not read whole on every key.
 */
export const SHORTCODE_LOOKBACK = 64;

/**
 * A shortcode's `:` and the letters after it, at the end of a text. It
 * starts with a letter or a digit, or a sign before a digit (`:+1`, `:-1`),
 * so an emoticon (`:-D`, `:-P`) stays an emoticon.
 */
const SHORTCODE_AT_END = /:((?:[\p{L}\p{N}]|[+-](?=\p{N}))[\p{L}\p{N}_+-]*)$/u;

/**
 * What may stand right before a shortcode's `:`: a space, an opening
 * bracket or quote, a Markdown marker that opens a run (`**:fire:**`), or
 * an emoji, so `:fire::fire:` writes two. Never a letter or a digit
 * (`12:30`, `http:`) and never another colon (`:::info`).
 */
const OPENS_AFTER =
  /[\s\p{Ps}\p{Pi}"'¡¿*_~|\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u20E3\u{E007F}]$/u;

/**
 * Whether a shortcode's `:` may stand right after `before` (the text of a
 * line up to it): at the line's start, or after what `OPENS_AFTER` names.
 * `lineStart` says whether `before` starts at the line's start.
 */
export function opensShortcode(before: string, lineStart = true) {
  return before ? OPENS_AFTER.test(before) : lineStart;
}

/**
 * The shortcode at the end of `before` (the text of a line up to the
 * caret), where one may start: its `:`'s index and the letters after it.
 * `lineStart` says whether `before` starts at the line's start, so a `:`
 * at its very start begins the line.
 */
export function shortcodeAtEnd(before: string, lineStart = true) {
  const match = SHORTCODE_AT_END.exec(before);
  if (!match || !opensShortcode(before.slice(0, match.index), lineStart))
    return null;
  return { index: match.index, query: match[1] };
}

/** A shortcode's letters right after the caret. */
const SHORTCODE_AFTER = /^[\p{L}\p{N}_+-]*/u;

/** A whole shortcode's letters, as `SHORTCODE_AT_END` reads them. */
const WHOLE_SHORTCODE = /^(?:[\p{L}\p{N}]|[+-](?=\p{N}))[\p{L}\p{N}_+-]*$/u;

/**
 * The shortcode the caret is in, as the suggestion plugin asks for it:
 * where one may start, two letters long or more. The text before the caret
 * in its line, an atom counting as one character that is not a space, and
 * the shortcode's letters after it: a caret put back anywhere in ":fire",
 * right after the `:` included, asks for "fire", as Discord's list does,
 * and picking replaces the whole shortcode, its closing `:` too if it has
 * one.
 */
export function findEmojiQuery($position: ResolvedPos) {
  const parent = $position.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  const from = Math.max(0, $position.parentOffset - SHORTCODE_LOOKBACK);
  const before = parent.textBetween(
    from,
    $position.parentOffset,
    undefined,
    "\ufffc",
  );
  const found =
    shortcodeAtEnd(before, from === 0) ??
    // The caret right after the `:`, with no letters before it yet.
    (before.endsWith(":") && opensShortcode(before.slice(0, -1), from === 0)
      ? { index: before.length - 1, query: "" }
      : null);
  if (!found) return null;
  const after = parent.textBetween(
    $position.parentOffset,
    Math.min(parent.content.size, $position.parentOffset + SHORTCODE_LOOKBACK),
    undefined,
    "\ufffc",
  );
  const rest = SHORTCODE_AFTER.exec(after)![0];
  const whole = found.query + rest;
  const read = rest && WHOLE_SHORTCODE.test(whole) ? rest.length : 0;
  const query = found.query + rest.slice(0, read);
  if (query.length < EMOJI_QUERY_MIN) return null;
  const closing = after[read] === ":" ? 1 : 0;
  const start = $position.start() + from + found.index;
  return {
    range: { from: start, to: $position.pos + read + closing },
    query,
    text: before.slice(found.index) + after.slice(0, read + closing),
  };
}

/** A suggestion plugin's own key, so the editor can ask whether it is open. */
export function emojiSuggestionKey() {
  return new PluginKey("emojiSuggestion");
}

/**
 * The emoji picked, written in place of `:query` with one space after it:
 * a space already there is kept rather than doubled, as a person picked is.
 */
export function writeEmoji(
  tr: Transaction,
  range: { from: number; to: number },
  native: string,
) {
  const after = tr.doc.textBetween(
    range.to,
    Math.min(range.to + 1, tr.doc.content.size),
  );
  return tr.insertText(
    `${native} `,
    range.from,
    after === " " ? range.to + 1 : range.to,
  );
}

type EmojiOptions = Omit<SuggestionOptions<EmojiFound, EmojiFound>, "editor">;

/**
 * The options `SourceEmoji.configure({ suggestion })` takes: the trigger, a
 * search of the emoji (downloaded the first time), and render callbacks that
 * only feed `store`. The list never opens inside code, as the page reads it
 * (`inCode`), nor while a word is being composed: a keyboard's composition
 * is left alone, as Enter leaves it. Picking is `writeEmoji`.
 */
export function emojiSuggestion(
  store: EmojiStore,
  pluginKey: PluginKey,
  inCode: (state: EditorState, position: number) => boolean,
): EmojiOptions {
  return {
    pluginKey,
    char: ":",
    allowedPrefixes: null,
    minQueryLength: EMOJI_QUERY_MIN,
    findSuggestionMatch: ({ $position }) => findEmojiQuery($position),
    shouldResetDismissed: ({ transaction }) =>
      reopensSuggestion(transaction, pluginKey),
    allow: ({ editor, state, range }) =>
      !editor.view.composing && !inCode(state, range.from),
    items: async ({ query }) => searchEmoji(query, await loadEmojiData()),
    command: ({ editor, range, props }) => {
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          writeEmoji(tr, range, props.native);
          return true;
        })
        .run();
    },
    render: () => {
      const feed = (props: SuggestionProps<EmojiFound, EmojiFound>) =>
        store.update({
          query: props.query,
          items: props.items,
          loading: props.loading,
          clientRect: props.clientRect,
          command: props.command,
        });
      return {
        onStart: feed,
        onUpdate: feed,
        onExit: () => store.close(),
        onKeyDown: ({ event }) =>
          !event.isComposing && store.keyDown(event.key),
      };
    },
  };
}
