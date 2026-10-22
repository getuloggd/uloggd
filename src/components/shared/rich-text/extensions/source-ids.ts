import { callOrReturn, Extension, getExtensionField } from "@tiptap/core";

/**
 * `srcId` on every block that can stand at the top of a document
 * (docs/architecture/rich-text.md, section 2, "Serializing" (b)): the codec
 * gives each parsed block the id of its slice of the original text, and a
 * block whose content is still what was parsed is written back as that
 * slice, byte for byte.
 *
 * Never rendered and never read from HTML, so a pasted block cannot claim
 * an id, and not kept on split: the half that moves away is a new block.
 * The id means nothing outside the document it was parsed into.
 */
export const SourceIds = Extension.create({
  name: "sourceIds",

  addGlobalAttributes() {
    // The node types in the `block` group, whichever the dialect holds.
    const blocks = this.extensions
      .filter((extension) => {
        if (extension.type !== "node") return false;
        const group: unknown = callOrReturn(
          getExtensionField(extension, "group", {
            name: extension.name,
            options: extension.options,
            storage: extension.storage,
          }),
        );
        return typeof group === "string" && group.split(" ").includes("block");
      })
      .map((extension) => extension.name);
    return [
      {
        types: blocks,
        attributes: {
          srcId: {
            default: null,
            rendered: false,
            keepOnSplit: false,
            parseHTML: () => null,
          },
        },
      },
    ];
  },
});
