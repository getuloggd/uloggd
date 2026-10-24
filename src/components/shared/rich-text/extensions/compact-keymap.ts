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

/**
 * A line of code Tab acts on: its index, and where the code's own text
 * starts on it, past a list's indent or a quote's `>` (null where the
 * reading cannot place it).
 */
export type TabLine = { line: number; codeFrom: number | null };

// What opens a fenced block: three backticks or three tildes.
const FENCE_OPENING = /^(?:```|~~~)/;

/**
 * The lines of code Tab indents: the caret's line, or each line the
 * selection covers (a selection ending at a line's start leaves that line
 * out), when every one of them is in a fenced code block and at least one
 * is a line of its code. Null anywhere else, where Tab leaves the field.
 *
 * The fences themselves are never indented: a tab before a fence makes it
 * four columns deep, no longer a fence, and one after it goes into the
 * fence's language. A block left open keeps every line after its fence,
 * the empty one Enter just wrote included, as the page reads it once that
 * line holds code. An indented code block (four spaces, the long editor's
 * Markdown) is not a fence and keeps Tab for leaving the field.
 */
export function tabLines(state: EditorState): TabLine[] | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text, lineStarts } = reading;
  const lineOf = (at: number) =>
    lineStarts.findLastIndex((start) => start <= at);
  const start = offsetOf(state.doc, state.selection.from);
  const end = offsetOf(state.doc, state.selection.to);
  const first = lineOf(start);
  let last = lineOf(end);
  if (last > first && lineStarts[last] === end) last -= 1;
  const fenced = reading.codeBlocks.flatMap((block) => {
    if (!FENCE_OPENING.test(text.slice(block.from, block.from + 3))) return [];
    const opening = lineOf(block.from);
    const lastCode =
      block.closingLine !== null
        ? block.closingLine - 1
        : block.to >= text.length
          ? lineStarts.length - 1
          : lineOf(Math.max(block.from, block.to - 1));
    return [{ block, opening, lastCode, end: block.closingLine ?? lastCode }];
  });
  const lines: TabLine[] = [];
  for (let line = first; line <= last; line++) {
    const owner = fenced.find(
      (each) => line >= each.opening && line <= each.end,
    );
    if (!owner) return null;
    if (line === owner.opening || line > owner.lastCode) continue;
    const code = owner.block.lines[line - owner.opening - 1];
    // A line the reading has no code for (the empty one after an open
    // fence) starts its code at its start when the fence starts its own
    // line, with no list or quote around it.
    const codeFrom = code
      ? code.from
      : owner.block.from === lineStarts[owner.opening]
        ? lineStarts[line]
        : null;
    lines.push({ line, codeFrom });
  }
  return lines.length > 0 ? lines : null;
}

// One level of indent at a line's code start: a tab, or up to four spaces.
const INDENT_LEVEL = /^(?:\t| {1,4})/;

/**
 * Tab in a fenced code block: a tab at the caret (in place of words
 * selected on one line), or one at the code's start of each line a
 * selection covers. Shift+Tab takes one level, a tab or up to four spaces,
 * from the code's start of each of those lines. Null where Tab is not the
 * code's (`tabLines`).
 */
export function indentCode(
  state: EditorState,
  outdent: boolean,
): Transaction | null {
  const lines = tabLines(state);
  if (!lines) return null;
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const tr = state.tr;
  const { doc } = state;
  const start = offsetOf(doc, state.selection.from);
  const end = offsetOf(doc, state.selection.to);
  if (!outdent && lines.length === 1 && lineEnd(reading.text, start) >= end) {
    const { codeFrom } = lines[0];
    // A caret in a list's indent or before a quote's `>` writes the tab
    // where the code starts, so the line stays in its list or quote.
    if (codeFrom !== null && start < codeFrom)
      return tr.insertText("\t", positionOf(doc, codeFrom));
    return tr.insertText("\t");
  }
  // From the last line up, so each offset still stands where it was read.
  for (const { codeFrom } of [...lines].reverse()) {
    if (codeFrom === null) continue;
    const at = positionOf(doc, codeFrom);
    if (!outdent) {
      tr.insertText("\t", at);
      continue;
    }
    const level = INDENT_LEVEL.exec(
      reading.text.slice(codeFrom, lineEnd(reading.text, codeFrom)),
    );
    if (level) tr.delete(at, at + level[0].length);
  }
  return tr;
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
 *
 * Tab in a fenced code block indents and Shift+Tab outdents (`indentCode`,
 * the owner's request of 2026-10-24), in every field. Anywhere else Tab is
 * left alone and leaves the field, as a keyboard expects; while composing
 * it is the IME's, and while a list is open it picks from the list. Read
 * from `handleKeyDown` only: unlike Enter, Chrome for Android delivers it.
 */
export function compactKeymapPlugin(options: CompactKeymapOptions) {
  const handleTab = (view: EditorView, event: KeyboardEvent) => {
    if (event.key !== "Tab") return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (isComposingKey(event) || view.composing) return false;
    if (options.suggesting()) return false;
    const tr = indentCode(view.state, event.shiftKey);
    if (!tr) return false;
    // A Shift+Tab with nothing left to take still keeps the key, so it
    // never jumps out of the field in the middle of the code.
    if (tr.docChanged) view.dispatch(tr.scrollIntoView());
    return true;
  };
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
        handleEnter(view, event) ||
        handleBackspace(view, event) ||
        handleTab(view, event),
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
