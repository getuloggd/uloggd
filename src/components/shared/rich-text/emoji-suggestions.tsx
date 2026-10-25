"use client";

import type { Editor } from "@tiptap/core";
import type { PluginKey } from "@tiptap/pm/state";
import { exitSuggestion } from "@tiptap/suggestion";
import { useEffect, useId, useMemo, useSyncExternalStore } from "react";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { iconId, twemojiSrc } from "@/shared/text/emoji-match";
import type { EmojiStore } from "./emoji-suggestion";
import { reopenSuggestion } from "./suggestion-reopen";

/**
 * The emoji a `:` offers (docs/architecture/rich-text.md, section 5), drawn
 * as the people list is (`MentionSuggestions`): a Base UI popover anchored
 * to the `:` being typed, which keeps focus in the text, drawn through Base
 * UI's portal so it nests in the dialog an editor may be in. Each row is the
 * emoji as the page draws it (Twemoji) and its `:shortcode:`. The keys are
 * the editor's (arrows, Home, End, Enter or Tab, Escape); a pointer picks
 * without taking focus from the text.
 *
 * The editable is told about it as a combobox's input is. The people list
 * writes the same attributes on it, so this one takes away only what
 * points at its own list.
 */
export function EmojiSuggestions({
  editor,
  store,
  pluginKey,
  lang,
}: {
  editor: Editor;
  store: EmojiStore;
  pluginKey: PluginKey;
  lang: UiLang;
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;
  const { open, items, active, anchor, version, loading, query } = snapshot;

  useEffect(() => {
    const dom = editor.view.dom;
    dom.setAttribute("aria-autocomplete", "list");
    if (open) {
      dom.setAttribute("aria-controls", listId);
      dom.setAttribute("aria-activedescendant", `${listId}-option-${active}`);
    } else if (dom.getAttribute("aria-controls") === listId) {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    }
  }, [editor, open, active, listId]);

  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`${listId}-option-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  // Leaving the text closes the list, and a click or a tap back in it
  // opens it again where the caret is (`suggestion-reopen.ts`), even
  // where the caret already was, which moves nothing ProseMirror would
  // dispatch; a frame later, once the caret the click put is read.
  useEffect(() => {
    // One still loading too: its emoji would otherwise open it under
    // whatever has the focus now (a quick Escape in the Studio's text). A
    // bare `:`, which lists nothing yet, is left as it is: on a phone the
    // "+" menu takes the focus back for a moment after writing one, and
    // closing then kept the list from ever opening for it (2026-10-25).
    const leave = () => {
      const { open, loading } = store.getSnapshot();
      if (open || loading) exitSuggestion(editor.view, pluginKey);
    };
    let frame = 0;
    const back = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { view } = editor;
        if (editor.isDestroyed || !view.hasFocus() || view.composing) return;
        if (!store.getSnapshot().open) reopenSuggestion(view, pluginKey);
      });
    };
    const dom = editor.view.dom;
    editor.on("blur", leave);
    dom.addEventListener("click", back);
    return () => {
      cancelAnimationFrame(frame);
      editor.off("blur", leave);
      dom.removeEventListener("click", back);
    };
  }, [editor, pluginKey, store]);

  // A new anchor object on every update, so the popup follows the caret.
  const virtual = useMemo(
    () =>
      anchor
        ? {
            getBoundingClientRect: () => anchor() ?? new DOMRect(),
            contextElement: editor.view.dom,
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is what moves it
    [anchor, editor, version],
  );

  const count = items.length;
  const status = open
    ? tri(
        lang,
        count === 1 ? "1 emoji encontrado" : `${count} emojis encontrados`,
        count === 1 ? "1 emoji found" : `${count} emoji found`,
        count === 1 ? "1 emoji encontrado" : `${count} emojis encontrados`,
      )
    : query && !loading
      ? tri(
          lang,
          "Nenhum emoji encontrado",
          "No emoji found",
          "Ningún emoji encontrado",
        )
      : "";

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {status}
      </span>
      <Popover.Root
        open={open}
        modal={false}
        onOpenChange={(next, details) => {
          if (next) return;
          const target = details.event?.target;
          // A press in the text moves the caret; the plugin decides then.
          if (
            details.reason === "outside-press" &&
            target instanceof Node &&
            editor.view.dom.contains(target)
          ) {
            details.cancel();
            return;
          }
          exitSuggestion(editor.view, pluginKey);
        }}
      >
        <Popover.Portal>
          <Popover.Content
            anchor={virtual}
            side="bottom"
            align="start"
            sideOffset={6}
            initialFocus={false}
            finalFocus={false}
            role="presentation"
            className={menuPanelClass("w-72 min-w-0")}
          >
            <div
              id={listId}
              role="listbox"
              aria-label={tri(
                lang,
                "Emojis para inserir",
                "Emoji to insert",
                "Emojis para insertar",
              )}
              aria-busy={loading || undefined}
              className="grid grid-cols-1"
            >
              {items.map((emoji, index) => (
                <div
                  key={emoji.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  data-highlighted={index === active || undefined}
                  className={menuItemClass({ className: "min-w-0 gap-2.5" })}
                  // The text keeps focus and its caret.
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={() => store.highlight(index)}
                  onClick={() => store.choose(index)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- the page's own Twemoji file, as the text draws it */}
                  <img
                    src={twemojiSrc(iconId(emoji.native))}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="size-5 flex-none"
                  />
                  <span className="min-w-0 truncate">:{emoji.shortcode}:</span>
                </div>
              ))}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
