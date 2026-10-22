import { mergeAttributes, Node } from "@tiptap/core";
import { IMAGE_PROTOCOLS, usesProtocol } from "@/shared/text/markdown/dialects";

const number = (value: string | null) =>
  value !== null && /^\d+$/.test(value.trim()) ? Number(value) : null;

// A `>` inside the quotes would end the tag where the page looks for its
// `/>` (`processContent`), so it goes as an entity with the rest.
const quoted = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/**
 * How a spoiler image is written fresh (docs/architecture/rich-text.md,
 * section 2): `<spoilerimg src="" alt=""[ width][ height] />`, in that
 * order, with `&`, `"`, `<` and `>` as entities inside the quotes.
 */
export function spoilerImageSource(attributes: {
  src?: string | null;
  alt?: string | null;
  width?: number | null;
  height?: number | null;
}) {
  const size = (name: string, value: number | null | undefined) =>
    value == null ? "" : ` ${name}="${value}"`;
  return `<spoilerimg src="${quoted(attributes.src ?? "")}" alt="${quoted(attributes.alt ?? "")}"${size("width", attributes.width)}${size("height", attributes.height)} />`;
}

/**
 * `<spoilerimg ... />`: a picture the page keeps covered until it is
 * revealed. An inline atom; its view in the editor comes with the editors.
 * The review drops a size (`Dialect.imageSize`).
 */
export const SpoilerImage = Node.create({
  name: "spoilerImage",

  group: "inline",

  inline: true,

  atom: true,

  draggable: true,

  addAttributes() {
    return {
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
        tag: 'img[data-type="spoiler-image"]',
        // Before the image's own `img[src]`.
        priority: 60,
        getAttrs: (element) =>
          usesProtocol(element.getAttribute("src") ?? "", IMAGE_PROTOCOLS)
            ? null
            : false,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "img",
      mergeAttributes({ "data-type": "spoiler-image" }, HTMLAttributes),
    ];
  },

  renderText({ node }) {
    return spoilerImageSource(node.attrs);
  },
});
