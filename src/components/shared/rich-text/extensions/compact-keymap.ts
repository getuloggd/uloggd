import { Extension } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { EnterPolicy } from "@/shared/text/markdown/dialects";
import { enterAction, isComposingKey } from "../enter-policy";

export type CompactKeymapOptions = {
  policy: EnterPolicy;
  /** A suggestion list is open with people in it. */
  suggesting: () => boolean;
  /** The field has somewhere to send to. */
  canSend: () => boolean;
  send: () => void;
  /** The main pointer is fine (a mouse), read when Enter is pressed. */
  finePointer: () => boolean;
};

/** Whether the caret is inside a list item. */
function inList($from: ResolvedPos) {
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === "listItem" || name === "taskItem") return true;
  }
  return false;
}

export const compactKeymapKey = new PluginKey("compactKeymap");

/**
 * The plugin `CompactKeymap` adds, on its own so a test can press keys on
 * it: `setHardBreak` is the editor's command for a line break.
 *
 * Mod+Enter is also taken from the DOM's keydown, before ProseMirror's own
 * handler: on Chrome for Android ProseMirror drops every Enter keydown and
 * reads Enter back from the change it makes to the page, as a plain Enter,
 * so Mod+Enter, which changes nothing there, never reached `handleKeyDown`,
 * and a keyboard on an Android phone or tablet could not send with it.
 */
export function compactKeymapPlugin(
  options: CompactKeymapOptions,
  setHardBreak: () => boolean,
) {
  const handleEnter = (view: EditorView, event: KeyboardEvent) => {
    if (event.key !== "Enter") return false;
    const { $from } = view.state.selection;
    const action = enterAction({
      policy: options.policy,
      shift: event.shiftKey,
      mod: event.ctrlKey || event.metaKey,
      alt: event.altKey,
      composing: isComposingKey(event) || view.composing,
      suggesting: options.suggesting(),
      inList: inList($from),
      inCode: Boolean($from.parent.type.spec.code),
      finePointer: options.finePointer(),
      canSend: options.canSend(),
    });
    switch (action) {
      case "default":
        return false;
      case "none":
        return true;
      case "send":
        options.send();
        return true;
      case "newline":
        view.dispatch(view.state.tr.insertText("\n").scrollIntoView());
        return true;
      case "break":
        return setHardBreak();
    }
  };
  return new Plugin({
    key: compactKeymapKey,
    props: {
      handleKeyDown: handleEnter,
      handleDOMEvents: {
        keydown(view, event) {
          if (!event.ctrlKey && !event.metaKey) return false;
          if (!handleEnter(view, event)) return false;
          // ProseMirror prevents what `handleKeyDown` takes; a DOM handler
          // prevents it itself.
          event.preventDefault();
          return true;
        },
      },
    },
  });
}

/**
 * Enter in a compact editor, as the dialect's policy says
 * (`enterAction`). Read from the key event itself, which a keymap's command
 * does not get, so a composing IME (`keyCode` 229) is never taken for a
 * send. Ahead of the kit's own Enter (lists, code blocks), which it leaves
 * to them by declining.
 */
export const CompactKeymap = Extension.create<CompactKeymapOptions>({
  name: "compactKeymap",

  priority: 1000,

  addOptions() {
    return {
      policy: "break",
      suggesting: () => false,
      canSend: () => false,
      send: () => {},
      finePointer: () => false,
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      compactKeymapPlugin(this.options, () => editor.commands.setHardBreak()),
    ];
  },
});
