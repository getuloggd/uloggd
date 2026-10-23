import { mergeAttributes, Node } from "@tiptap/core";

/** The showcase's game shortcodes, by what the page draws for each. */
export const GAME_EMBED_KINDS = ["card", "mini", "grid", "grid-auto"] as const;
export type GameEmbedKind = (typeof GAME_EMBED_KINDS)[number];

const PREFIX: Record<GameEmbedKind, string> = {
  card: "!game",
  mini: "!game:mini",
  grid: "!game:grid",
  "grid-auto": "!game:grid-auto",
};

/**
 * The shortcode as written: `!game(s)`, `!game:mini(s)`, `!game:grid(a, b+)`
 * or `!game:grid-auto(...)`. `slugsRaw` is what stood between the
 * parentheses, exactly, so the text comes back byte for byte.
 */
export function gameEmbedSource(attributes: {
  kind?: string | null;
  slugsRaw?: string | null;
}) {
  const kind = GAME_EMBED_KINDS.includes(attributes.kind as GameEmbedKind)
    ? (attributes.kind as GameEmbedKind)
    : "card";
  return `${PREFIX[kind]}(${attributes.slugsRaw ?? ""})`;
}

/**
 * A game card or grid in a showcase (docs/architecture/rich-text.md,
 * section 2): an inline atom holding the shortcode's parts. Its view (the
 * card, and the game search that changes it) comes with the showcase
 * editor; without one it shows its shortcode.
 */
export const GameEmbed = Node.create({
  name: "gameEmbed",

  group: "inline",

  inline: true,

  atom: true,

  draggable: true,

  addAttributes() {
    return {
      kind: {
        default: "card" satisfies GameEmbedKind,
        parseHTML: (element) => element.getAttribute("data-kind"),
        renderHTML: (attributes) => ({ "data-kind": attributes.kind }),
      },
      slugsRaw: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-slugs") ?? "",
        renderHTML: (attributes) => ({ "data-slugs": attributes.slugsRaw }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-type="game-embed"]',
        getAttrs: (element) =>
          GAME_EMBED_KINDS.includes(
            element.getAttribute("data-kind") as GameEmbedKind,
          )
            ? null
            : false,
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes({ "data-type": "game-embed" }, HTMLAttributes),
      gameEmbedSource(node.attrs),
    ];
  },

  renderText({ node }) {
    return gameEmbedSource(node.attrs);
  },
});
