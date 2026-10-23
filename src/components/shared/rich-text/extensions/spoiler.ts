import {
  isMarkActive,
  Mark,
  markInputRule,
  mergeAttributes,
  type InputRuleMatch,
} from "@tiptap/core";
import type { MarkType } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { Transform } from "@tiptap/pm/transform";
import { coveredCodeSaves } from "@/shared/text/markdown/codec/markdown-codec";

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
 * Whether covering the selection would leave a code block that could never
 * be saved (`coveredCodeSaves`: code holding `||` is the common case,
 * `if (a || b)`). Tried on a scratch transform of the document: the
 * selection covered, or, when it is empty inside code, one letter typed
 * covered. Not on `state.tr`: inside a command that is the command's own
 * transaction, which TipTap dispatches even when the command answers false,
 * so the refused cover went on anyway.
 */
export function spoilerBarred(state: EditorState, type: MarkType) {
  const { from, to, empty, $from } = state.selection;
  if (empty && !$from.parent.type.spec.code) return false;
  const tr = new Transform(state.doc);
  if (empty) tr.insert(from, type.schema.text("x", [type.create()]));
  else tr.addMark(from, to, type.create());
  let barred = false;
  tr.doc.nodesBetween(from, empty ? from + 1 : to, (node) => {
    if (barred) return false;
    if (!node.type.spec.code) return true;
    barred = !coveredCodeSaves(node);
    return false;
  });
  return barred;
}

export type SpoilerOptions = {
  /** Called when covering is refused (`spoilerBarred`), for the editor's short notice. */
  onRefuse: () => void;
};

/**
 * Inline `||texto||` (docs/architecture/rich-text.md, section 2). `group`
 * names the spoiler a covered piece belongs to: one `||...||` across a list
 * or a code block is a mark on each block, all with the same group, so the
 * page reveals them together. A spoiler written inside one block has none.
 *
 * Not inclusive: what is typed right after a spoiler is not covered.
 */
export const Spoiler = Mark.create<SpoilerOptions>({
  name: "spoiler",

  inclusive: false,

  addOptions() {
    return { onRefuse: () => {} };
  },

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
    // Over code it could never be saved in, a spoiler is refused with no
    // change, rather than leaving the author with a blocked text, and the
    // editor says why. A dry run (`editor.can()`) has no dispatch and says
    // nothing.
    const refused = (state: EditorState, dispatch: unknown) => {
      if (!spoilerBarred(state, this.type)) return false;
      if (dispatch) this.options.onRefuse();
      return true;
    };
    return {
      setSpoiler:
        () =>
        ({ state, dispatch, commands }) =>
          !refused(state, dispatch) && commands.setMark(this.name),
      toggleSpoiler:
        () =>
        ({ state, dispatch, commands }) =>
          isMarkActive(state, this.type)
            ? commands.unsetMark(this.name)
            : !refused(state, dispatch) && commands.setMark(this.name),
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
