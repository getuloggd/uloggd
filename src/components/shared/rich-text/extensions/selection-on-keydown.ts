import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { isComposingKey } from "../enter-policy";

/**
 * ProseMirror's reader of the page (its `DOMObserver`), left out of its
 * types. `flush` reads what changed on the page since it last looked, the
 * selection included, as its `selectionchange` listener does; TipTap's own
 * React package calls the pair the same way before it replays an Enter.
 */
type ObservedView = EditorView & {
  domObserver?: { forceFlush?: () => void; flush?: () => void };
};

export const selectionOnKeydownKey = new PluginKey("selectionOnKeydown");

/**
 * The plugin `SelectionOnKeydown` adds, on its own so a test can press
 * keys on it.
 *
 * ProseMirror learns of a caret the browser moved by itself (End, Home,
 * Shift+Home, Ctrl+End) from `selectionchange`, which the browser fires a
 * moment later, and its keydown only reads what is already queued. A key
 * pressed before that moment (Enter after End, Ctrl+K after Shift+Home, on
 * a busy phone or from a quick hand) acted on the old caret: Enter after
 * Ctrl+A then End replaced the whole text. Each keydown now reads the
 * page's selection first, from the DOM event, before any keymap and before
 * ProseMirror's own handler, which on Chrome for Android never reads an
 * Enter keydown at all. Never while a composition is open: those keys are
 * the IME's, and ProseMirror reads them when it ends.
 */
export function selectionOnKeydownPlugin() {
  return new Plugin({
    key: selectionOnKeydownKey,
    props: {
      handleDOMEvents: {
        keydown(view, event) {
          if (view.composing || isComposingKey(event)) return false;
          const observer = (view as ObservedView).domObserver;
          observer?.forceFlush?.();
          observer?.flush?.();
          return false;
        },
      },
    },
  });
}

/**
 * Both editors' keys act on the caret the page shows
 * (`selectionOnKeydownPlugin`). Ahead of every other extension, whose
 * keymaps read the selection: the highest of theirs is 1000 (the
 * paragraph, the link, the compact keymap).
 */
export const SelectionOnKeydown = Extension.create({
  name: "selectionOnKeydown",

  priority: 10_000,

  addProseMirrorPlugins() {
    return [selectionOnKeydownPlugin()];
  },
});
