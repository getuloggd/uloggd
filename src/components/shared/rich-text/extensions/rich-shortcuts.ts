import { Extension } from "@tiptap/core";

/**
 * The full editor's shortcuts beyond the kit's own (Ctrl+B, Ctrl+I,
 * Ctrl+E): the ones the Markdown editor had, as commands
 * (`TOOL_SHORTCUTS`). Ctrl+K asks for the link's address, so it opens the
 * toolbar's link form (`onLink`). Each applies only where the dialect holds
 * what it makes.
 */
export const RichShortcuts = Extension.create<{ onLink: () => void }>({
  name: "richShortcuts",

  addOptions() {
    return { onLink: () => {} };
  },

  addKeyboardShortcuts() {
    const editor = this.editor;
    const has = (name: string) =>
      Boolean(editor.schema.nodes[name] ?? editor.schema.marks[name]);
    return {
      "Mod-k": () => {
        if (!has("link")) return false;
        this.options.onLink();
        return true;
      },
      "Mod-Shift-x": () => has("strike") && editor.commands.toggleStrike(),
      "Mod-Shift-l": () =>
        has("bulletList") && editor.commands.toggleBulletList(),
      "Mod-Shift-o": () =>
        has("orderedList") && editor.commands.toggleOrderedList(),
      "Mod-Shift-c": () =>
        has("codeBlock") && editor.commands.toggleCodeBlock(),
    };
  },
});
