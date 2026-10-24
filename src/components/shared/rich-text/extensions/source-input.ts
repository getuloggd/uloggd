import { Extension } from "@tiptap/core";
import type { Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { measureText, type DialectName } from "@/shared/text/markdown/dialects";
import { allowsLength } from "../length";
import { sourceSlice, sourceText } from "./source-document";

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

/**
 * A paste's text as the field writes it: line endings as `\n`, and in a
 * one-line field every line break (with the spaces around it) a space.
 */
export function pastedText(text: string, multiline: boolean) {
  const lines = text.replace(/\r\n?/g, "\n");
  return multiline ? lines : lines.replace(/[ \t]*\n+[ \t]*/g, " ");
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
 *   as typed (a paste with only HTML gives that HTML's text). A drop of
 *   text too.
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
    props: {
      handlePaste(view, event) {
        const data = event.clipboardData;
        if (!data) return false;
        const plain = data.getData("text/plain");
        const html = plain ? "" : data.getData("text/html");
        const text = plain || (html ? htmlText(html) : "");
        if (!text) return false;
        view.dispatch(
          view.state.tr
            .replaceSelection(slice(text, view.state.schema))
            .scrollIntoView()
            .setMeta("paste", true)
            .setMeta("uiEvent", "paste"),
        );
        return true;
      },
      clipboardTextParser: (text, $context): Slice =>
        slice(text, $context.doc.type.schema),
    },
  });
}

/** The compact field's input rules of its own: paste, copy, the limit. */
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
