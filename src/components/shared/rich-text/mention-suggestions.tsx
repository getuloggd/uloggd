"use client";

import type { Editor } from "@tiptap/core";
import type { PluginKey } from "@tiptap/pm/state";
import { exitSuggestion } from "@tiptap/suggestion";
import { useEffect, useId, useMemo, useSyncExternalStore } from "react";
import { Avatar } from "@/components/shared/avatar";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { MentionStore } from "./mention-suggestion";
import { reopenSuggestion } from "./suggestion-reopen";

/**
 * The people an `@` offers (docs/architecture/rich-text.md, section 5): a
 * Base UI popover anchored to the `@` being typed, which keeps focus in the
 * text (`initialFocus` and `finalFocus` off, not modal), drawn through
 * Base UI's portal so it nests in the dialog an editor may be in. The keys
 * are the editor's (arrows, Home, End, Enter or Tab, Escape); a pointer
 * picks without taking focus from the text.
 *
 * The editable is told about it the way a combobox's input is:
 * `aria-autocomplete`, `aria-controls` and `aria-activedescendant` (a
 * textbox takes no `aria-expanded`), and a polite status says how many
 * people were found.
 */
export function MentionSuggestions({
  editor,
  store,
  pluginKey,
  lang,
}: {
  editor: Editor;
  store: MentionStore;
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
    } else {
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
    // One still loading too: its people would otherwise open it under
    // whatever has the focus now (a quick Escape in the Studio's text). A
    // bare `@`, which lists nothing yet, is left as it is: on a phone the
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
        count === 1 ? "1 pessoa encontrada" : `${count} pessoas encontradas`,
        count === 1 ? "1 person found" : `${count} people found`,
        count === 1 ? "1 persona encontrada" : `${count} personas encontradas`,
      )
    : query && !loading
      ? tri(
          lang,
          "Nenhuma pessoa encontrada",
          "Nobody found",
          "No se encontró a nadie",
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
                "Pessoas para mencionar",
                "People to mention",
                "Personas para mencionar",
              )}
              aria-busy={loading || undefined}
              // One column the list's width: an `auto` column grew to the
              // longest name, which then ran past the list uncut.
              className="grid grid-cols-1"
            >
              {items.map((person, index) => (
                <div
                  key={person.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  data-highlighted={index === active || undefined}
                  className={menuItemClass({
                    className: "min-h-11 min-w-0 gap-2.5 py-1.5",
                  })}
                  // The text keeps focus and its caret.
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={() => store.highlight(index)}
                  onClick={() => store.choose(index)}
                >
                  <Avatar
                    person={{
                      username: person.username,
                      display_name: person.displayName,
                      avatar_url: person.avatarUrl,
                    }}
                    size="sm"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="min-w-0 truncate text-12 font-semibold text-fg">
                        {person.displayName || person.username}
                      </span>
                      {person.verified && <VerifiedMark size={14} />}
                    </span>
                    <span className="min-w-0 truncate text-10 font-normal text-muted">
                      @{person.username}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
