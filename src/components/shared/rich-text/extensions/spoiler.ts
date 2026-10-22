import {
  Mark,
  markInputRule,
  mergeAttributes,
  type InputRuleMatch,
} from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    spoiler: {
      /** Covers the selection. */
      setSpoiler: () => ReturnType;
      /** Covers the selection, or uncovers it when it is covered. */
      toggleSpoiler: () => ReturnType;
      /** Uncovers the selection. */
      unsetSpoiler: () => ReturnType;
    };
  }
}

/**
 * `||texto||` typed in full, the way Discord reads it: the two pairs of bars
 * around at least one character that is not a space, with no `||` inside and
 * no third bar against either pair (`|||` is not a spoiler being closed).
 * The covered text keeps a single bar (`||a|b||`), as the page reads it.
 */
export function spoilerInputMatch(text: string): InputRuleMatch | null {
  const match = /(?<!\|)\|\|([^|]+(?:\|[^|]+)*)\|\|$/.exec(text);
  if (!match || !match[1].trim()) return null;
  return { index: match.index, text: match[0], replaceWith: match[1] };
}

/**
 * Inline `||texto||` (docs/architecture/rich-text.md, section 2). `group`
 * names the spoiler a covered piece belongs to: one `||...||` across a list
 * or a code block is a mark on each block, all with the same group, so the
 * page reveals them together. A spoiler written inside one block has none.
 *
 * Not inclusive: what is typed right after a spoiler is not covered.
 */
export const Spoiler = Mark.create({
  name: "spoiler",

  inclusive: false,

  addAttributes() {
    return {
      group: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-group"),
        renderHTML: (attributes) =>
          attributes.group == null ? {} : { "data-group": attributes.group },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="spoiler"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes({ "data-type": "spoiler" }, HTMLAttributes),
      0,
    ];
  },

  addCommands() {
    return {
      setSpoiler:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleSpoiler:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetSpoiler:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },

  addInputRules() {
    return [markInputRule({ find: spoilerInputMatch, type: this.type })];
  },
});
