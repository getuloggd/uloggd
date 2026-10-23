import { Extension } from "@tiptap/core";
import type { Node, Schema, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { parseMarkdown } from "@/shared/text/markdown/codec/markdown-codec";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";

/**
 * HTML that carries formatting of its own (a web page, a word processor),
 * which the schema reads: what it has no node for is dropped, and a picture
 * stays only with an `https` address where the dialect has pictures
 * (`RichImage`). HTML with none (a code editor's coloured spans, a plain
 * `<div>` per line) is only the text in a wrapper, and the text is read as
 * Markdown instead.
 */
const FORMATTING =
  /<(?:b|strong|i|em|s|del|strike|a|ul|ol|li|h[1-6]|blockquote|pre|code|img|table|hr)\b/i;

export function htmlHasFormatting(html: string) {
  return FORMATTING.test(html);
}

/**
 * Pasted text read as Markdown, the way the page reads the dialect: what
 * the dialect cannot hold comes in as source atoms holding its exact text.
 * A one-line dialect takes line breaks as spaces. A paragraph at either end
 * flows into the line the caret is in; a list, a code block or an atom
 * stays a block of its own.
 */
export function pastedSlice(
  text: string,
  dialect: DialectName,
  schema: Schema,
): Slice | null {
  const lines = text.replace(/\r\n?/g, "\n");
  const source = DIALECTS[dialect].multiline
    ? lines
    : lines.replace(/[ \t]*\n+[ \t]*/g, " ");
  if (!source.trim()) return null;
  let doc: Node;
  try {
    doc = schema.nodeFromJSON(parseMarkdown(source, dialect, { ids: false }));
  } catch {
    // Never expected (the codec's documents fit the schema, tested), but a
    // paste then falls back to the editor's own plain text.
    return null;
  }
  // Cut from the document itself, so the slice is the schema's own kind.
  const flows = (node: Node | null) => node?.type.name === "paragraph";
  return doc.slice(
    flows(doc.firstChild) ? 1 : 0,
    doc.content.size - (flows(doc.lastChild) ? 1 : 0),
  );
}

export const richPasteKey = new PluginKey("richPaste");

/**
 * Paste (docs/architecture/rich-text.md, section 3): HTML with formatting
 * through the schema, ProseMirror's own copies as they are, and plain text
 * (or Markdown-looking text in a bare wrapper) through the codec. Inside a
 * code block a paste stays code. A paste past the limit is refused by
 * `LengthLimit`, like any other change.
 */
export const RichPaste = Extension.create<{ dialect: DialectName }>({
  name: "richPaste",

  addOptions() {
    return { dialect: "review" };
  },

  addProseMirrorPlugins() {
    const { dialect } = this.options;
    return [
      new Plugin({
        key: richPasteKey,
        props: {
          handlePaste(view, event) {
            const data = event.clipboardData;
            if (!data) return false;
            if (view.state.selection.$from.parent.type.spec.code) return false;
            const html = data.getData("text/html");
            if (
              html &&
              (html.includes("data-pm-slice") || htmlHasFormatting(html))
            )
              return false;
            const text = data.getData("text/plain");
            if (!text) return false;
            const slice = pastedSlice(text, dialect, view.state.schema);
            if (!slice) return false;
            view.dispatch(
              view.state.tr
                .replaceSelection(slice)
                .scrollIntoView()
                .setMeta("paste", true)
                .setMeta("uiEvent", "paste"),
            );
            return true;
          },
        },
      }),
    ];
  },
});
