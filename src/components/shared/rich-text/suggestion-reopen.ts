import type { PluginKey, Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/*
 * The people and emoji lists open again where they were closed, as
 * Discord's do (the owner's request of 2026-10-24): "@er", a click
 * elsewhere, then a click back anywhere in "@er" lists the people again,
 * and ":fi" its emoji. The suggestion plugin keeps a list closed by
 * leaving the text or by Escape closed for that `@` or `:` until a space
 * is typed (`dismissedRange`); a click or a tap in the text lifts that.
 */

/**
 * The suggestion plugin's `shouldResetDismissed`: a caret put by a click
 * or a tap (ProseMirror's `pointer`), or `reopenSuggestion`'s own, lifts a
 * closed list's hold on its `@` or `:`. A caret moved by a key does not,
 * so Escape then an arrow keeps it closed.
 */
export function reopensSuggestion(
  transaction: Transaction,
  pluginKey: PluginKey,
) {
  return Boolean(
    transaction.getMeta("pointer") ||
    (transaction.getMeta(pluginKey) as { reopen?: boolean } | undefined)
      ?.reopen,
  );
}

/**
 * A click back where the caret already was moves nothing, so ProseMirror
 * dispatches nothing for it: this reads the caret again, marked to reopen
 * the list it is in (if any).
 */
export function reopenSuggestion(view: EditorView, pluginKey: PluginKey) {
  view.dispatch(view.state.tr.setMeta(pluginKey, { reopen: true }));
}
