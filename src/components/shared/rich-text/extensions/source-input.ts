import { Extension } from "@tiptap/core";
import type { Slice } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
} from "@tiptap/pm/state";
import {
  DIALECTS,
  measureText,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { allowsLength } from "../length";
import { offsetOf, sourceSlice, sourceText } from "./source-document";
import { sourceReadingOf } from "./source-formatting";

/**
 * A transaction carrying this meta is let through whatever its length: the
 * stored text loaded into the field, which may already be over the limit.
 */
export const SOURCE_LIMIT_SKIP = "sourceLengthLimitSkip";

/** HTML's text, a line per block, for a paste that brought no plain text. */
export function htmlText(html: string) {
  const body = new DOMParser().parseFromString(
    html.replace(/<br\s*\/?>/gi, "\n"),
    "text/html",
  ).body;
  body
    .querySelectorAll("p, div, li, tr, h1, h2, h3, h4, h5, h6, pre, blockquote")
    .forEach((block) => block.append("\n"));
  return (body.textContent ?? "").replace(/\n$/, "");
}

// The control characters a stored text never keeps (`bodyText` in the
// Studio, the layout's rules): all but tab and the line breaks.
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/gu;

/**
 * A paste's text as the field writes it: line endings as `\n`, no control
 * character (a form would take it out again, and the text then came back
 * as if loaded from outside), and in a one-line field every line break
 * (with the spaces around it) a space.
 */
export function pastedText(text: string, multiline: boolean) {
  const lines = text.replace(/\r\n?/g, "\n").replace(CONTROLS, "");
  return multiline ? lines : lines.replace(/[ \t]*\n+[ \t]*/g, " ");
}

// An address a paste over words makes their link, as CodeMirror's
// `pasteURLAsLink` did: a web address or an email one, alone.
const ADDRESS = /^(?:https?:\/\/|mailto:|www\.)\S+$/i;

/**
 * A pasted address over selected words, as their link: `[words](address)`.
 * Only where the page draws Markdown links (the review renderer's dialects
 * and the showcase), over words on one line, and never where the page would
 * not read a link: in code, inside a link already, or across the edge of a
 * formatted run (`**a b**` with only `b` selected).
 */
function linkOver(state: EditorState, text: string, dialect: DialectName) {
  const address = text.trim();
  const { selection } = state;
  if (DIALECTS[dialect].renderer === "compact" || !ADDRESS.test(address))
    return null;
  if (selection.empty || !selection.$from.sameParent(selection.$to))
    return null;
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const from = offsetOf(state.doc, selection.from);
  const to = offsetOf(state.doc, selection.to);
  const meets = (start: number, end: number) => start < to && end > from;
  const crosses = (start: number, end: number) =>
    (start < from && end > from && end < to) ||
    (start > from && start < to && end > to);
  if (
    reading.code.some(([start, end]) => meets(start, end)) ||
    reading.marks.some(
      ({ look, from: start, to: end }) =>
        (look === "link" || look === "url") && meets(start, end),
    ) ||
    reading.spans.some(({ from: start, to: end }) => crosses(start, end))
  )
    return null;
  // A bare `www.` address would be a path on the page.
  const href = /^www\./i.test(address) ? `https://${address}` : address;
  const close = `](${href})`;
  const tr = state.tr
    .insertText(close, selection.to)
    .insertText("[", selection.from);
  return tr.setSelection(
    TextSelection.create(tr.doc, selection.to + 1 + close.length),
  );
}

export type SourceInputOptions = {
  dialect: DialectName;
  multiline: boolean;
  /** The limit now; null for none. */
  max: () => number | null | undefined;
  /** Called when a change is refused, for the field's short notice. */
  onRefuse: () => void;
};

export const sourceInputKey = new PluginKey("sourceInput");

/**
 * The plugin: what comes in is text, and the text keeps to its limit.
 *
 * - A paste is its plain text, never its HTML: a web page's formatting and
 *   a code editor's coloured spans are left behind, and the text comes in
 *   as typed (a paste with only HTML gives that HTML's text). A drop too:
 *   its plain text (or its HTML's), pasted at the text nearest the
 *   pointer, and a drag inside the field moves the lines as text. Control
 *   characters are left out of all of them (`pastedText`).
 * - An address pasted over selected words makes them its link
 *   (`linkOver`), where the page draws one; a drop never does.
 * - A copy is the text as stored, a line per line (the editor's own
 *   `clipboardTextSerializer`, told to join the lines with `\n`).
 * - A change whose text would pass the limit, as the dialect counts it
 *   (the stored text, `**` included), is refused whole, typed or pasted;
 *   a text loaded over the limit can still be cut down (`allowsLength`).
 */
export function sourceInputPlugin(options: SourceInputOptions) {
  const slice = (text: string, schema: Parameters<typeof sourceSlice>[0]) =>
    sourceSlice(schema, pastedText(text, options.multiline));
  return new Plugin({
    key: sourceInputKey,
    filterTransaction(tr, state) {
      if (!tr.docChanged || tr.getMeta(SOURCE_LIMIT_SKIP)) return true;
      const max = options.max();
      if (max == null) return true;
      const after = measureText(options.dialect, sourceText(tr.doc));
      if (after <= max) return true;
      const before = measureText(options.dialect, sourceText(state.doc));
      if (allowsLength(before, after, max)) return true;
      options.onRefuse();
      return false;
    },
    // A line never holds a line break, yet one can come from the browser
    // rather than from a key the editor handled: on Chrome for Android
    // ProseMirror leaves Enter to the browser and reads back what it did,
    // and a Shift+Enter there (or a keyboard's own correction) writes `\n`
    // inside the line, where every look after it would shift (`positionOf`).
    // It becomes the break it means: a line of its own, or a space in a
    // one-line field, as a paste's would. Never while a keyboard is still
    // composing a word, whose line a split would redraw under it: the next
    // change after the composition finds the break all the same.
    appendTransaction(transactions, _before, state) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      if (transactions.some((tr) => tr.getMeta("composition") !== undefined))
        return null;
      const breaks: number[] = [];
      state.doc.descendants((node, position) => {
        const text = node.text ?? "";
        for (
          let at = text.indexOf("\n");
          at !== -1;
          at = text.indexOf("\n", at + 1)
        )
          breaks.push(position + at);
      });
      if (!breaks.length) return null;
      const tr = state.tr;
      for (const at of breaks.reverse())
        if (options.multiline) tr.delete(at, at + 1).split(at);
        else tr.insertText(" ", at, at + 1);
      return tr;
    },
    props: {
      handlePaste(view, event) {
        const data = event.clipboardData;
        if (!data) return false;
        const plain = data.getData("text/plain");
        const html = plain ? "" : data.getData("text/html");
        const text = plain || (html ? htmlText(html) : "");
        if (!text) return false;
        const { state } = view;
        const tr =
          linkOver(
            state,
            pastedText(text, options.multiline),
            options.dialect,
          ) ?? state.tr.replaceSelection(slice(text, state.schema));
        view.dispatch(
          tr
            .scrollIntoView()
            .setMeta("paste", true)
            .setMeta("uiEvent", "paste"),
        );
        return true;
      },
      clipboardTextParser: (text, $context): Slice =>
        slice(text, $context.doc.type.schema),
      handleDOMEvents: {
        // A drop from outside the field goes in as a paste would, at the
        // text nearest the pointer. Left to ProseMirror, its HTML kept its
        // line breaks inside a line (a line keeps its spaces, `whitespace:
        // "pre"`), whose `\n` then shifted every look after it; and its
        // lines were set beside the line under the pointer when the pointer
        // was past the text (below the last line, in the padding), leaving
        // an empty line before or after them.
        drop(view, event) {
          const data = event.dataTransfer;
          // ProseMirror asks this before it checks that the field is
          // editable, so a field turned off takes no drop.
          if (!data || view.dragging || !view.editable) return false;
          const plain = data.getData("text/plain");
          const html = plain ? "" : data.getData("text/html");
          const text = plain || (html ? htmlText(html) : "");
          if (!text) return false;
          event.preventDefault();
          const { doc, selection } = view.state;
          const found = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          view.focus();
          view.dispatch(
            view.state.tr
              .setSelection(
                TextSelection.near(doc.resolve(found?.pos ?? selection.from)),
              )
              .replaceSelection(slice(text, view.state.schema))
              .scrollIntoView()
              .setMeta("uiEvent", "drop"),
          );
          return true;
        },
      },
      // What ProseMirror parsed for a paste `handlePaste` did not take, or
      // for a drag inside the field, becomes text again: the lines it moves.
      transformPasted(pasted, view): Slice {
        return slice(
          pasted.content.textBetween(0, pasted.content.size, "\n"),
          view.state.schema,
        );
      },
    },
  });
}

/** The source editors' input rules of their own: paste, copy, the limit. */
export const SourceInput = Extension.create<SourceInputOptions>({
  name: "sourceInput",

  addOptions() {
    return {
      dialect: "comment",
      multiline: true,
      max: () => null,
      onRefuse: () => {},
    };
  },

  addProseMirrorPlugins() {
    return [sourceInputPlugin(this.options)];
  },
});
