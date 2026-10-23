import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/**
 * How many source atoms sit below the top of the document: a source block
 * inside a quote, a list or a box, or a source inline in a line that is.
 */
export function nestedSources(doc: Node) {
  let count = 0;
  doc.descendants((node, pos) => {
    const name = node.type.name;
    if (name !== "sourceBlock" && name !== "sourceInline") return true;
    const depth = doc.resolve(pos).depth;
    if (name === "sourceBlock" ? depth > 0 : depth > 1) count += 1;
    return false;
  });
  return count;
}

export const topLevelSourcesKey = new PluginKey("topLevelSources");

/** The plugin: a change adding a nested source atom is refused. */
export function topLevelSourcesPlugin() {
  return new Plugin({
    key: topLevelSourcesKey,
    filterTransaction(tr, state) {
      if (!tr.docChanged) return true;
      return nestedSources(tr.doc) <= nestedSources(state.doc);
    },
  });
}

/**
 * Keeps source atoms where the codec can write them back
 * (docs/architecture/rich-text.md, section 2, "Limits found"): a source
 * atom dragged, wrapped or pasted into a quote, a list or a box made the
 * whole container read as one atom, and the save was blocked. A change
 * that would put one there is refused; one already there (never parsed so,
 * but possible in a pasted copy) may stay or leave.
 */
export const TopLevelSources = Extension.create({
  name: "topLevelSources",

  addProseMirrorPlugins() {
    return [topLevelSourcesPlugin()];
  },
});
