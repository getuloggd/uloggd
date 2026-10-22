import { mergeAttributes, Node } from "@tiptap/core";

/**
 * A showcase's `<details><summary>...</summary>...</details>`
 * (docs/architecture/rich-text.md, section 2): the summary's line, then the
 * blocks it opens. Drawn open in the editor, as plain boxes rather than the
 * browser's `<details>`, which would hide what is being written; its view
 * comes with the showcase editor.
 *
 * Isolating, so Backspace at the start of the summary or the body does not
 * pull text out of the box.
 */
export const Details = Node.create({
  name: "details",

  group: "block",

  content: "detailsSummary block+",

  defining: true,

  isolating: true,

  parseHTML() {
    return [{ tag: 'div[data-type="details"]' }, { tag: "details" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ "data-type": "details" }, HTMLAttributes),
      0,
    ];
  },
});

/** The line a `details` box shows when it is closed: inline content. */
export const DetailsSummary = Node.create({
  name: "detailsSummary",

  content: "inline*",

  defining: true,

  isolating: true,

  parseHTML() {
    return [{ tag: 'div[data-type="details-summary"]' }, { tag: "summary" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ "data-type": "details-summary" }, HTMLAttributes),
      0,
    ];
  },
});
