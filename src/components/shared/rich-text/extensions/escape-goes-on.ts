import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { isComposingKey } from "../enter-policy";

export type EscapeGoesOnOptions = {
  /** Whether a people or emoji list is open, whose Escape closes it. */
  listing: () => boolean;
};

export const escapeGoesOnKey = new PluginKey("escapeGoesOn");

/**
 * The long editor's Escape, left to what holds the editor.
 *
 * ProseMirror cancels every Escape typed in the text (`captureKeyDown`)
 * though the text has no use for one, and what holds the editor reads a
 * cancelled key as taken: the Studio gives the focus back to the block on
 * an Escape from any of its fields unless it was cancelled, which it did
 * from the text under CodeMirror, whose Escape on a plain caret did
 * nothing. A plain Escape with no list open is now answered here, so
 * ProseMirror's own handler does not run and the key goes on as typed:
 * full screen, the dialog or the Studio decides (`onEscape` in
 * `full-editor.tsx`). With a list open it is the list's, as before (the
 * compact keymap stops it there), and never while composing. Not in the
 * compact keymap: the compact fields keep their own Escape.
 */
export function escapeGoesOnPlugin({ listing }: EscapeGoesOnOptions) {
  return new Plugin({
    key: escapeGoesOnKey,
    props: {
      handleDOMEvents: {
        keydown: (view, event) =>
          event.key === "Escape" &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          !view.composing &&
          !isComposingKey(event) &&
          !listing(),
      },
    },
  });
}

/** `escapeGoesOnPlugin` as an extension, for the long editor. */
export const EscapeGoesOn = Extension.create<EscapeGoesOnOptions>({
  name: "escapeGoesOn",

  addOptions() {
    return { listing: () => false };
  },

  addProseMirrorPlugins() {
    return [escapeGoesOnPlugin(this.options)];
  },
});
