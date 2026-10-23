import { mergeAttributes, Node } from "@tiptap/core";

/**
 * How a callout is written: `:::type` ... `:::` around blocks (`container`)
 * or `::type[...]` on one line (`leaf`).
 */
export const CALLOUT_FORMS = ["container", "leaf"] as const;
export type CalloutForm = (typeof CALLOUT_FORMS)[number];

/**
 * A showcase callout (`alert-box` on the page, docs/architecture/rich-text.md
 * section 2). `type` is the directive's name as written (`info`, `tip`,
 * `warning`...; the page draws a name it does not know as `neutral`), and
 * `form` is kept so the callout is written back the way it was. A leaf's
 * one line is its single paragraph here.
 */
export const Callout = Node.create({
  name: "callout",

  group: "block",

  content: "block+",

  defining: true,

  addAttributes() {
    return {
      type: {
        default: "info",
        parseHTML: (element) => element.getAttribute("data-callout") || "info",
        renderHTML: (attributes) => ({ "data-callout": attributes.type }),
      },
      form: {
        default: "container" satisfies CalloutForm,
        parseHTML: (element) =>
          element.getAttribute("data-form") === "leaf" ? "leaf" : "container",
        renderHTML: (attributes) => ({ "data-form": attributes.form }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ "data-type": "callout" }, HTMLAttributes),
      0,
    ];
  },
});
