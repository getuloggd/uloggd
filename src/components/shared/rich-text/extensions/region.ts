import { mergeAttributes, Node } from "@tiptap/core";

/**
 * The showcase's wrapper tags: centred, shown on one device, in one theme,
 * or in one language. The same list the page's sanitizer keeps.
 */
export const REGION_TAGS = [
  "center",
  "desktop",
  "mobile",
  "dark",
  "light",
  "pt",
  "en",
  "es",
] as const;
export type RegionTag = (typeof REGION_TAGS)[number];

const isRegionTag = (value: string | null): value is RegionTag =>
  REGION_TAGS.includes(value as RegionTag);

/**
 * `<tag>` ... `</tag>` around blocks in a showcase
 * (docs/architecture/rich-text.md, section 2), written back as
 * `<tag>\n\n...\n\n</tag>`. Its view (the language, theme or device badge)
 * comes with the showcase editor.
 */
export const Region = Node.create({
  name: "region",

  group: "block",

  content: "block+",

  defining: true,

  addAttributes() {
    return {
      tag: {
        default: "center" satisfies RegionTag,
        parseHTML: (element) => element.getAttribute("data-tag"),
        renderHTML: (attributes) => ({ "data-tag": attributes.tag }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="region"]',
        getAttrs: (element) =>
          isRegionTag(element.getAttribute("data-tag")) ? null : false,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ "data-type": "region" }, HTMLAttributes),
      0,
    ];
  },
});
