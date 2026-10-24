import { Extension } from "@tiptap/core";
import { splitBlock } from "@tiptap/pm/commands";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { EnterPolicy } from "@/shared/text/markdown/dialects";
import type { ListItemReading } from "@/shared/text/markdown/source-reading";
import { enterAction, isComposingKey } from "../enter-policy";
import { offsetOf, positionOf } from "./source-document";
import { sourceReadingOf } from "./source-formatting";

export type CompactKeymapOptions = {
  policy: EnterPolicy;
  /** A suggestion list is open with people in it. */
  suggesting: () => boolean;
  /** The field has somewhere to send to. */
  canSend: () => boolean;
  send: () => void;
  /** The main pointer is fine (a mouse), read when Enter is pressed. */
  finePointer: () => boolean;
};

/** A quote's line: where it starts and its `>` markers as typed. */
export type QuoteLine = { from: number; prefix: string };

// The quote markers a line starts with, with the indent before them.
const QUOTE_MARKERS = /^[ \t]*(?:>[ \t]?)+/;

/**
 * Where the caret is, as the page reads the text: in a list item (past its
 * marker), in a code block (any of its lines but the closing fence, so a
 * fence left open keeps taking lines until it is closed) and on a quote's
 * line (past its `>` markers; a line the quote took without one has none
 * to continue).
 */
export function caretContext(state: EditorState): {
  item: ListItemReading | null;
  inCode: boolean;
  quote: QuoteLine | null;
} {
  const reading = sourceReadingOf(state);
  if (!reading) return { item: null, inCode: false, quote: null };
  const offset = offsetOf(state.doc, state.selection.from);
  const lineOf = (at: number) =>
    reading.lineStarts.findLastIndex((start) => start <= at);
  const line = lineOf(offset);
  const inCode = reading.codeBlocks.some(
    (block) =>
      line >= lineOf(block.from) &&
      line <= lineOf(Math.max(block.from, block.to - 1)) &&
      line !== block.closingLine,
  );
  // The innermost item the caret is in.
  const item =
    reading.listItems
      .filter((each) => offset >= each.contentFrom && offset <= each.to)
      .sort((one, other) => other.from - one.from)[0] ?? null;
  const from = reading.lineStarts[line];
  const prefix = reading.lines.get(line)?.has("quote")
    ? QUOTE_MARKERS.exec(reading.text.slice(from, lineEnd(reading.text, from)))
    : null;
  const quote =
    prefix && offset >= from + prefix[0].length
      ? { from, prefix: prefix[0] }
      : null;
  return { item, inCode, quote };
}

/** Where the line holding `offset` ends. */
function lineEnd(text: string, offset: number) {
  const newline = text.indexOf("\n", offset);
  return newline === -1 ? text.length : newline;
}

/**
 * Where an item's marker ends: past its box and, in the long editor
 * (`bareBox`), past a box the page does not read as one because nothing
 * follows it yet (`- [ ] `, which Enter writes for the next task), so that
 * item counts as empty. The compact fields keep such a box as the item's
 * words: a comment shows it as text, and Enter there continues the list.
 */
function markerEnd(item: ListItemReading, text: string, bareBox: boolean) {
  if (item.task || !bareBox) return item.contentFrom;
  const end = lineEnd(text, item.from);
  return /^\[[ xX]\][ \t]*$/.test(text.slice(item.contentFrom, end))
    ? end
    : item.contentFrom;
}

// What a line can hold before the caret when the caret is right after a
// list's or a quote's marker: indents, `>`, bullets with their boxes and a
// footnote's label, nothing else. Unambiguous, so it runs in linear time.
const MARKERS_ONLY =
  /^[ \t>]*(?:(?:[*+-]|\d{1,9}[.)]|\[\^[^\]\s]+\]:)(?:[ \t]+\[[ xX]\])?[ \t>]*)*$/;

/** A quote's markers one level shallower: `> > ` to `> `, `> ` to none. */
function outerQuote(prefix: string) {
  const outer = prefix.replace(/>[ \t]?$/, "");
  return outer.includes(">") ? outer : "";
}

/** The marker the list's next item starts with, after the item's prefix. */
export function nextMarker(item: ListItemReading, text: string) {
  const number = /^(\d+)([.)])$/.exec(item.bullet);
  const bullet = number ? `${Number(number[1]) + 1}${number[2]}` : item.bullet;
  if (item.task) return `${item.prefix}${bullet} [ ] `;
  const gap = text.slice(item.from + item.bullet.length, item.contentFrom);
  return `${item.prefix}${bullet}${gap || " "}`;
}

/**
 * Enter in a list item, as in a text editor: the line is cut at the caret
 * and the next item's marker written at the start of the new line; in an
 * item with no words, its marker goes instead and the list ends there.
 * `bareBox`: a box with nothing after it counts as no words (the long
 * editor, `markerEnd`).
 */
export function continueList(
  state: EditorState,
  item: ListItemReading,
  bareBox = false,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text } = reading;
  const itemLineEnd = lineEnd(text, item.from);
  const tr = state.tr;
  if (markerEnd(item, text, bareBox) >= itemLineEnd && item.to <= itemLineEnd) {
    tr.delete(
      positionOf(state.doc, item.from - item.prefix.length),
      positionOf(state.doc, itemLineEnd),
    );
    return tr;
  }
  if (!state.selection.empty) tr.deleteSelection();
  const at = tr.selection.from;
  tr.split(at);
  // The new line's text starts past the two edges the split made.
  const marker = nextMarker(item, text);
  tr.insertText(marker, at + 2);
  return tr.setSelection(TextSelection.create(tr.doc, at + 2 + marker.length));
}

/**
 * Enter on a quote's line: the line is cut at the caret and the new line
 * starts with the same `>` markers, as typed; on a line with nothing past
 * its markers, one level of them goes instead (the quote, or the inner
 * one, ends there).
 */
export function continueQuote(
  state: EditorState,
  quote: QuoteLine,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const end = lineEnd(reading.text, quote.from);
  const tr = state.tr;
  if (!/\S/.test(reading.text.slice(quote.from + quote.prefix.length, end))) {
    const from = positionOf(state.doc, quote.from);
    const outer = outerQuote(quote.prefix);
    tr.delete(from, positionOf(state.doc, end));
    if (outer) tr.insertText(outer, from);
    return tr.setSelection(TextSelection.create(tr.doc, from + outer.length));
  }
  if (!state.selection.empty) tr.deleteSelection();
  const at = tr.selection.from;
  tr.split(at);
  tr.insertText(quote.prefix, at + 2);
  return tr.setSelection(
    TextSelection.create(tr.doc, at + 2 + quote.prefix.length),
  );
}

/**
 * Backspace with the caret right after a list item's marker (its box
 * included) or a quote's `>` markers: the whole marker goes, or one level
 * of the quote, rather than its last character.
 *
 * The line's own text before the caret is looked at first: while a long
 * text's drawing waits, a reading is a parse of the whole text, so one is
 * made only where a marker may stand, never for each Backspace in words.
 */
export function removeMarker(state: EditorState): Transaction | null {
  const { empty, $from } = state.selection;
  if (!empty) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset);
  if (!/\S/.test(before) || !MARKERS_ONLY.test(before)) return null;
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { item, inCode, quote } = caretContext(state);
  if (inCode) return null;
  const offset = offsetOf(state.doc, state.selection.from);
  const tr = state.tr;
  if (item) {
    if (offset !== markerEnd(item, reading.text, true)) return null;
    return tr.delete(
      positionOf(state.doc, item.from),
      positionOf(state.doc, offset),
    );
  }
  if (!quote || offset !== quote.from + quote.prefix.length) return null;
  const from = positionOf(state.doc, quote.from);
  const outer = outerQuote(quote.prefix);
  tr.delete(from, positionOf(state.doc, offset));
  if (outer) tr.insertText(outer, from);
  return tr.setSelection(TextSelection.create(tr.doc, from + outer.length));
}

export const compactKeymapKey = new PluginKey("compactKeymap");

/** A new line at the caret: the line split in two. */
function newLine(view: EditorView) {
  return splitBlock(view.state, (tr) => view.dispatch(tr.scrollIntoView()));
}

/**
 * The plugin `CompactKeymap` adds, on its own so a test can press keys on
 * it.
 *
 * Mod+Enter is also taken from the DOM's keydown, before ProseMirror's own
 * handler: on Chrome for Android ProseMirror drops every Enter keydown and
 * reads Enter back from the change it makes to the page, as a plain Enter,
 * so Mod+Enter, which changes nothing there, never reached `handleKeyDown`,
 * and a keyboard on an Android phone or tablet could not send with it.
 * Shift+Enter too: left to that browser it wrote two `\n` inside the line
 * (one to break it, one to show the empty line after a trailing break),
 * so the text gained an empty line. Only a keyboard sends Shift+Enter; a
 * composing one is still the IME's (`handleEnter` checks).
 *
 * Escape while people are listed closes the list (the suggestion plugin's
 * own Escape, which ProseMirror runs next) and goes no further: a dialog
 * around the field closes on an Escape that reaches it, whether or not
 * something took it first, so the key is stopped here, in every field.
 *
 * The long editor (`paragraph`) also continues a quote on Enter, writes a
 * plain line on Shift+Enter, and takes a list's or a quote's marker away
 * whole on Backspace; the compact fields keep Backspace's one character.
 */
export function compactKeymapPlugin(options: CompactKeymapOptions) {
  const handleBackspace = (view: EditorView, event: KeyboardEvent) => {
    if (event.key !== "Backspace" || options.policy !== "paragraph")
      return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (isComposingKey(event) || view.composing) return false;
    const tr = removeMarker(view.state);
    if (!tr) return false;
    view.dispatch(tr.scrollIntoView());
    return true;
  };
  const handleEnter = (view: EditorView, event: KeyboardEvent) => {
    if (event.key !== "Enter") return false;
    const { item, inCode, quote } = caretContext(view.state);
    const mod = event.ctrlKey || event.metaKey;
    const composing = isComposingKey(event) || view.composing;
    const action = enterAction({
      policy: options.policy,
      shift: event.shiftKey,
      mod,
      alt: event.altKey,
      composing,
      suggesting: options.suggesting(),
      inList: Boolean(item),
      inCode,
      finePointer: options.finePointer(),
      canSend: options.canSend(),
    });
    switch (action) {
      case "none":
        return true;
      case "send":
        options.send();
        return true;
      case "default": {
        // While people are listed, Enter is the list's; while composing,
        // the IME's; with Alt or Ctrl, the editor's own.
        if (options.suggesting() || composing || event.altKey || mod)
          return false;
        // Only the long editor gets here with Shift (`paragraph`): a plain
        // line, no marker.
        const tr =
          event.shiftKey || inCode
            ? null
            : item
              ? continueList(view.state, item, options.policy === "paragraph")
              : quote
                ? continueQuote(view.state, quote)
                : null;
        if (!tr) return newLine(view);
        view.dispatch(tr.scrollIntoView());
        return true;
      }
      case "newline":
      case "break":
        return newLine(view);
    }
  };
  return new Plugin({
    key: compactKeymapKey,
    props: {
      handleKeyDown: (view, event) =>
        handleEnter(view, event) || handleBackspace(view, event),
      handleDOMEvents: {
        keydown(view, event) {
          if (event.key === "Escape" && options.suggesting()) {
            event.stopPropagation();
            return false;
          }
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey) return false;
          if (!handleEnter(view, event)) return false;
          // ProseMirror prevents what `handleKeyDown` takes; a DOM handler
          // prevents it itself.
          event.preventDefault();
          return true;
        },
      },
    },
  });
}

/**
 * Enter in the compact field, as the dialect's policy says (`enterAction`),
 * read from the key event itself, which a keymap's command does not get,
 * so a composing IME (`keyCode` 229) is never taken for a send. A line
 * break is a new line of the text, from Enter or Shift+Enter alike; in a
 * list Enter writes the next item's marker, and in an open code block it
 * adds a line of code. A one-line field's line never splits.
 */
export const CompactKeymap = Extension.create<CompactKeymapOptions>({
  name: "compactKeymap",

  priority: 1000,

  addOptions() {
    return {
      policy: "break",
      suggesting: () => false,
      canSend: () => false,
      send: () => {},
      finePointer: () => false,
    };
  },

  addProseMirrorPlugins() {
    return [compactKeymapPlugin(this.options)];
  },
});
