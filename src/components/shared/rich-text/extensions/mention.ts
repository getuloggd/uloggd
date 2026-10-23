import { mergeAttributes } from "@tiptap/core";
import { Mention } from "@tiptap/extension-mention";

/**
 * `@username` as one atom (docs/architecture/rich-text.md, section 5),
 * drawn as the page draws a mention (`.md-mention`) and written back as
 * `@username`. `username` keeps the case it was written in; the link is
 * lower-cased (`mentionTarget`). `id` is the profile's, when the person was
 * picked from the suggestions; the stored text never holds it.
 *
 * The suggestion list is the editors' to attach
 * (`.configure({ suggestion })`), with `MENTION_QUERY`'s rule for where a
 * mention can start.
 */
export const RichMention = Mention.extend({
  addAttributes() {
    return {
      username: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-username"),
        renderHTML: (attributes) =>
          attributes.username ? { "data-username": attributes.username } : {},
      },
      id: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-id"),
        renderHTML: (attributes) =>
          attributes.id ? { "data-id": attributes.id } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: `span[data-type="${this.name}"]` }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(
        { "data-type": this.name, class: "md-mention" },
        HTMLAttributes,
      ),
      `@${node.attrs.username ?? ""}`,
    ];
  },

  renderText({ node }) {
    return `@${node.attrs.username ?? ""}`;
  },

  addKeyboardShortcuts() {
    return {
      // Backspace against a mention turns it back into the text it was,
      // less the character Backspace takes, so the name can be corrected
      // and the suggestions open again on what is left.
      Backspace: () =>
        this.editor.commands.command(({ tr, state }) => {
          const { empty, $anchor } = state.selection;
          const before = $anchor.nodeBefore;
          if (!empty || before?.type.name !== this.name) return false;
          const text = `@${before.attrs.username ?? ""}`;
          tr.insertText(
            text.slice(0, -1),
            $anchor.pos - before.nodeSize,
            $anchor.pos,
          );
          return true;
        }),
    };
  },
});
