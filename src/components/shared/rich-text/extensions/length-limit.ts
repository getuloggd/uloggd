import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { markdownLength } from "@/shared/text/markdown/codec/markdown-codec";
import type { DialectName } from "@/shared/text/markdown/dialects";
import { allowsLength } from "../length";

/**
 * A transaction carrying this meta is let through whatever its length: the
 * stored text loaded into the editor, which may already be over the limit
 * (it was written before the limit, or under a looser one).
 */
export const LENGTH_LIMIT_SKIP = "richTextLengthLimitSkip";

export type LengthLimitOptions = {
  dialect: DialectName;
  /** The limit now; null for none. */
  max: () => number | null | undefined;
  /** The text the document was loaded from, so its blocks are reused. */
  original: () => string | undefined;
  /** Called when a change is refused, for the editor's short notice. */
  onRefuse: () => void;
};

export const lengthLimitKey = new PluginKey("richTextLengthLimit");

/**
 * The plugin: a change whose written text (the stored form, measured as
 * the dialect's limit counts it, so a `**` counts) would pass the limit is
 * refused, typed or pasted alike. The codec caches by node, so measuring
 * costs the blocks the change touched.
 */
export function lengthLimitPlugin(options: LengthLimitOptions) {
  return new Plugin({
    key: lengthLimitKey,
    filterTransaction(tr, state) {
      if (!tr.docChanged || tr.getMeta(LENGTH_LIMIT_SKIP)) return true;
      const max = options.max();
      if (max == null) return true;
      const original = options.original();
      const after = markdownLength(tr.doc, options.dialect, original);
      if (after <= max) return true;
      const before = markdownLength(state.doc, options.dialect, original);
      if (allowsLength(before, after, max)) return true;
      options.onRefuse();
      return false;
    },
  });
}

/**
 * The counter's limit, enforced (docs/architecture/rich-text.md, section 3):
 * not part of the schema; each editor adds it with its own options.
 */
export const LengthLimit = Extension.create<LengthLimitOptions>({
  name: "lengthLimit",

  addOptions() {
    return {
      dialect: "review",
      max: () => null,
      original: () => undefined,
      onRefuse: () => {},
    };
  },

  addProseMirrorPlugins() {
    return [lengthLimitPlugin(this.options)];
  },
});
