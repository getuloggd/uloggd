import { Extension } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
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
    const options = this.options;
    const editor = this.editor;
    return [
      new Plugin({
        key: compactKeymapKey,
        props: {
          handleKeyDown(view, event) {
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
                return editor.commands.setHardBreak();
            }
          },
        },
      }),
    ];
  },
});
