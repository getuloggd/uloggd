import { mergeAttributes, Node } from "@tiptap/core";

/**
 * Exact source the dialect has no node for (docs/architecture/rich-text.md,
 * section 2, "Source atom contract"): a table, raw HTML, a footnote, an
 * inline `<pt>`, or anything the page's sanitizer would change. The codec
 * writes `source` back byte for byte.
 *
 * - Selectable and deletable like any atom.
 * - Shown as text only, never as HTML: the source is the element's text, so
 *   the browser never reads it as markup.
 * - Copied as plain text, it is the source; copied inside the editor, it is
 *   the same atom again.
 *
 * "Editar código" and the textarea it opens come with the editors' views.
 */
const source = {
  default: "",
  rendered: false,
  parseHTML: (element: HTMLElement) => element.textContent ?? "",
};

/** A block of source: one or more whole blocks of the text. */
export const SourceBlock = Node.create({
  name: "sourceBlock",

  group: "block",

  atom: true,

  selectable: true,

  draggable: true,

  addAttributes() {
    return { source };
  },

  parseHTML() {
    // Before the code block's own `pre`.
    return [{ tag: 'pre[data-type="source-block"]', priority: 60 }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "pre",
      mergeAttributes({ "data-type": "source-block" }, HTMLAttributes),
      node.attrs.source,
    ];
  },

  renderText({ node }) {
    return node.attrs.source;
  },
});

/** Source inside a line. */
export const SourceInline = Node.create({
  name: "sourceInline",

  group: "inline",

  inline: true,

  atom: true,

  selectable: true,

  draggable: true,

  addAttributes() {
    return { source };
  },

  parseHTML() {
    // Before the inline code mark's `code`.
    return [{ tag: 'code[data-type="source-inline"]', priority: 60 }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "code",
      mergeAttributes({ "data-type": "source-inline" }, HTMLAttributes),
      node.attrs.source,
    ];
  },

  renderText({ node }) {
    return node.attrs.source;
  },
});
