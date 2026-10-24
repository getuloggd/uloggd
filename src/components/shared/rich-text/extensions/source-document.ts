import { Node, type AnyExtension } from "@tiptap/core";
import type { Node as PmNode, Schema, Slice } from "@tiptap/pm/model";

/**
 * The compact field's document (docs/architecture/rich-text.md, section 3,
 * "Compact field"): the stored text itself, one `line` node per line of it,
 * holding only text. No marks and no other node, so what is typed is what
 * is stored, every `**` and `||` included, and nothing turns the text into
 * something else as it is typed. A one-line dialect (the thought) holds
 * exactly one line.
 *
 * A line is its own block so a code block's or a quote's lines can take a
 * look across the field's width (`extensions/source-formatting.ts`).
 */
export function sourceDocument(multiline: boolean): AnyExtension[] {
  return [
    Node.create({
      name: "doc",
      topNode: true,
      content: multiline ? "line+" : "line",
    }),
    Node.create({
      name: "line",
      group: "block",
      content: "text*",
      marks: "",
      // Spaces are the text's, never collapsed.
      whitespace: "pre",
      parseHTML: () => [{ tag: "div" }, { tag: "p" }],
      renderHTML: () => ["div", { "data-line": "" }, 0],
    }),
    Node.create({ name: "text", group: "inline" }),
  ];
}

/** The stored text a document holds: its lines, joined by `\n`. */
export function sourceText(doc: PmNode) {
  const lines: string[] = [];
  doc.forEach((line) => lines.push(line.textContent));
  return lines.join("\n");
}

/** A text as the document's lines, for `schema.nodeFromJSON`. */
export function sourceJSON(text: string) {
  return {
    type: "doc",
    content: text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => ({
        type: "line",
        ...(line ? { content: [{ type: "text", text: line }] } : {}),
      })),
  };
}

/**
 * The document position of an offset in the stored text: each line before
 * it adds the two positions of its node's edges, less its `\n`.
 */
export function positionOf(doc: PmNode, offset: number) {
  let at = Math.max(0, offset);
  let position = 0;
  for (let index = 0; index < doc.childCount; index++) {
    const size = doc.child(index).content.size;
    if (at <= size || index === doc.childCount - 1)
      return position + 1 + Math.min(at, size);
    at -= size + 1;
    position += size + 2;
  }
  return 1;
}

/** The offset in the stored text of a document position. */
export function offsetOf(doc: PmNode, position: number) {
  const to = Math.max(0, Math.min(position, doc.content.size));
  return doc.textBetween(0, to, "\n").length;
}

/**
 * Text as a slice of lines that flows into the line at the caret: its
 * first line joins the text before the caret, its last the text after.
 * Built from the schema's own document (`nodeFromJSON`, then `slice`), so
 * the slice is the schema's own kind.
 */
export function sourceSlice(schema: Schema, text: string): Slice {
  const doc = schema.nodeFromJSON(sourceJSON(text));
  return doc.slice(1, doc.content.size - 1);
}
