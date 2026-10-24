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

/**
 * Where the caret is, as the page reads the text: in a list item (past its
 * marker) and in a code block (any of its lines but the closing fence, so
 * a fence left open keeps taking lines until it is closed).
 */
export function caretContext(state: EditorState) {
  const reading = sourceReadingOf(state);
  if (!reading) return { item: null, inCode: false };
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
  return { item, inCode };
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
 */
export function continueList(
  state: EditorState,
  item: ListItemReading,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text } = reading;
  const newline = text.indexOf("\n", item.from);
  const itemLineEnd = newline === -1 ? text.length : newline;
  const tr = state.tr;
  if (item.contentFrom >= itemLineEnd && item.to <= itemLineEnd) {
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
 */
export function compactKeymapPlugin(options: CompactKeymapOptions) {
  const handleEnter = (view: EditorView, event: KeyboardEvent) => {
    if (event.key !== "Enter") return false;
    const { item, inCode } = caretContext(view.state);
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
        const tr = item && !inCode ? continueList(view.state, item) : null;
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
      handleKeyDown: handleEnter,
      handleDOMEvents: {
        keydown(view, event) {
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
