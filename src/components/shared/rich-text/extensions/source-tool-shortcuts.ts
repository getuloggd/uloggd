import { Extension } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { DialectName } from "@/shared/text/markdown/dialects";
import { indentLines, toggleCodeFence, toggleLines } from "../source-commands";
import { TOOL_SHORTCUTS, toolbarFor, toolsOf } from "../toolbar-tools";

export type SourceToolShortcutsOptions = {
  dialect: DialectName;
  /** Opens the link form, as the bar's link button does. */
  onLink: () => void;
};

/**
 * The long editor's own shortcuts (docs/architecture/rich-text.md, section
 * 3, "Full editor"), beside the formats every source field has
 * (`SourceShortcuts`): Ctrl/Cmd+K opens the link form, +Shift+L and
 * +Shift+O make the lines a list or a numbered one (or take it away),
 * +Shift+C fences them as code (or takes the fences away), and +] and +[
 * indent and outdent them, as Tab leaves the field.
 *
 * Each tool's key only where the dialect's bar offers the tool, from the
 * keys its label names (`TOOL_SHORTCUTS`): the review has no code block,
 * so there Ctrl+Shift+C stays the browser's. Indenting is no tool of the
 * bar and is there in both. A key that is ours is taken even when it
 * changes nothing, so the browser never acts on it in the text.
 */
export const SourceToolShortcuts = Extension.create<SourceToolShortcutsOptions>(
  {
    name: "sourceToolShortcuts",

    addOptions() {
      return { dialect: "review", onLink: () => {} };
    },

    addKeyboardShortcuts() {
      const tools = new Set(toolsOf(toolbarFor(this.options.dialect)));
      const run = (edit: (state: EditorState) => Transaction | null) => () => {
        const tr = edit(this.editor.state);
        if (tr) this.editor.view.dispatch(tr.scrollIntoView());
        return true;
      };
      const keys: Record<string, () => boolean> = {
        "Mod-]": run((state) => indentLines(state, 1)),
        "Mod-[": run((state) => indentLines(state, -1)),
      };
      const bind = (
        tool: "link" | "ul" | "ol" | "codeblock",
        command: () => boolean,
      ) => {
        const key = TOOL_SHORTCUTS[tool];
        if (key && tools.has(tool)) keys[key] = command;
      };
      bind("link", () => {
        this.options.onLink();
        return true;
      });
      bind(
        "ul",
        run((state) => toggleLines(state, "bullet")),
      );
      bind(
        "ol",
        run((state) => toggleLines(state, "ordered")),
      );
      bind(
        "codeblock",
        run((state) => toggleCodeFence(state)),
      );
      return keys;
    },
  },
);
