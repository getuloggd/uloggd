import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";
import {
  emojiById,
  emojiDataLoaded,
  loadEmojiData,
  type EmojiData,
} from "../emoji-data";
import {
  opensShortcode,
  SHORTCODE_LOOKBACK,
  shortcodeAtEnd,
} from "../emoji-suggestion";

type InCode = (state: EditorState, position: number) => boolean;

export type EmojiShortcodeOptions = {
  inCode: InCode;
  /** The emoji, when they are here (`emojiDataLoaded`; a test's own). */
  data?: () => EmojiData | null;
  /** Starts their download (`loadEmojiData`; a test's own). */
  load?: () => void;
};

const download = () => void loadEmojiData().catch(() => {});

/**
 * A whole `:shortcode:` typed out becomes its emoji as its closing `:` is
 * typed, as Discord's field does: `:fire:` is 🔥, `:thumbsup:` 👍, and the
 * text stores the emoji. Only where the list would open (`shortcodeAtEnd`),
 * never in code and never while a word is being composed; a shortcode no
 * emoji has (`:notreal:`) stays as typed.
 *
 * The emoji are downloaded from the `:` that may begin a shortcode, so they
 * are here by its closing `:`. That holds while a word is being composed
 * too (a phone keyboard such as Gboard composes every letter), since a
 * download changes no text. Until they are here, the colon is typed as it
 * is.
 */
export function emojiShortcodePlugin({
  inCode,
  data = emojiDataLoaded,
  load = download,
}: EmojiShortcodeOptions) {
  return new Plugin({
    key: new PluginKey("emojiShortcode"),
    props: {
      handleTextInput(view, from, to, text) {
        if (!text) return false;
        const $from = view.state.doc.resolve(from);
        const line = $from.parent;
        if (!line.isTextblock || line.type.spec.code) return false;
        const start = Math.max(0, $from.parentOffset - SHORTCODE_LOOKBACK);
        const lineStart = start === 0;
        const before = line.textBetween(
          start,
          $from.parentOffset,
          undefined,
          "\ufffc",
        );
        const typed = before + text;
        const closing = text.endsWith(":");
        const found = closing
          ? shortcodeAtEnd(typed.slice(0, -1), lineStart)
          : null;
        if (
          found ||
          (closing
            ? opensShortcode(typed.slice(0, -1), lineStart)
            : shortcodeAtEnd(typed, lineStart))
        )
          load();
        if (view.composing || !found) return false;
        const emojis = data();
        const emoji = emojis ? emojiById(found.query, emojis) : null;
        if (!emoji) return false;
        // The shortcode's `:` is in the text already, or in what is typed
        // now (a keyboard can hand over a word and its colon at once).
        const typedFrom = found.index - before.length;
        const at = typedFrom < 0 ? $from.start() + start + found.index : from;
        if (inCode(view.state, at)) return false;
        view.dispatch(
          view.state.tr.insertText(
            typedFrom < 0
              ? emoji.native
              : text.slice(0, typedFrom) + emoji.native,
            at,
            to,
          ),
        );
        return true;
      },
    },
  });
}

export type SourceEmojiOptions = {
  /** The `:` list's options (`emojiSuggestion`), or none. */
  suggestion: Omit<SuggestionOptions, "editor"> | null;
  /** Whether a position is inside code, as the page reads it. */
  inCode: InCode;
};

/**
 * Emoji by `:` in a source field (docs/architecture/rich-text.md, section
 * 5): the suggestion plugin listing them, as `SourceMentions` lists people,
 * and the whole shortcode turned into its emoji as it is typed.
 */
export const SourceEmoji = Extension.create<SourceEmojiOptions>({
  name: "sourceEmoji",

  addOptions() {
    return { suggestion: null, inCode: () => false };
  },

  addProseMirrorPlugins() {
    const { suggestion, inCode } = this.options;
    return [
      ...(suggestion
        ? [Suggestion({ editor: this.editor, ...suggestion })]
        : []),
      emojiShortcodePlugin({ inCode }),
    ];
  },
});
