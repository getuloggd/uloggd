import { mergeAttributes, nodeInputRule } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import { IMAGE_PROTOCOLS, usesProtocol } from "@/shared/text/markdown/dialects";

/** The two ways a picture is written, kept so it is written back the same. */
export const IMAGE_FORMS = ["md", "html"] as const;
export type ImageForm = (typeof IMAGE_FORMS)[number];

const number = (value: string | null) =>
  value !== null && /^\d+$/.test(value.trim()) ? Number(value) : null;

/**
 * `![alt](https://...)` typed in full. Only an `https` address, as the page
 * shows no other, and no title: the page drops it.
 */
export const IMAGE_INPUT = /(?:^|\s)(!\[([^\]]*)\]\((https:\/\/[^\s)]+)\))$/;

/**
 * A picture inside a line (docs/architecture/rich-text.md, section 2):
 * `![alt](src)` (`form: "md"`) or `<img src alt width height>`
 * (`form: "html"`, the only form with a size). Inline, as Markdown reads it,
 * so a picture between words stays between them.
 *
 * Pasted HTML keeps an image only with an `https` address; the dialect then
 * decides whether images exist at all (`extensionsFor`).
 */
export const RichImage = Image.extend({
  addOptions() {
    return { ...this.parent!(), inline: true, allowBase64: false };
  },

  addAttributes() {
    return {
      form: {
        default: "md" satisfies ImageForm,
        // Copied inside the editor, a picture keeps its form; pasted from
        // elsewhere, one with a size can only be written as HTML.
        parseHTML: (element) => {
          const form = element.getAttribute("data-form");
          if (form === "md" || form === "html") return form;
          return element.hasAttribute("width") || element.hasAttribute("height")
            ? "html"
            : "md";
        },
        renderHTML: (attributes) => ({ "data-form": attributes.form }),
      },
      src: { default: null },
      alt: { default: null },
      width: {
        default: null,
        parseHTML: (element) => number(element.getAttribute("width")),
      },
      height: {
        default: null,
        parseHTML: (element) => number(element.getAttribute("height")),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "img[src]",
        getAttrs: (element) =>
          usesProtocol(element.getAttribute("src") ?? "", IMAGE_PROTOCOLS)
            ? null
            : false,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", mergeAttributes({ "data-type": "image" }, HTMLAttributes)];
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: IMAGE_INPUT,
        type: this.type,
        getAttributes: (match) => ({
          form: "md",
          alt: match[2],
          src: match[3],
        }),
      }),
    ];
  },
});
