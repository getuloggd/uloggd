"use client";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  LoaderCircle,
  StickyNote,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/shared/api/api-client";
import { useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { dialectLimit } from "@/shared/text/markdown/dialects";

/** An item's note, counted as the database counts it. */
const NOTE_LIMIT = dialectLimit("caption", "listItem") ?? undefined;

export function ListItemTools({
  listId,
  itemId,
  note,
  first,
  last,
  canMove = true,
  lang,
}: {
  listId: string;
  itemId: string;
  note: string | null;
  first: boolean;
  last: boolean;
  /** Only the owner orders a shared list; a collaborator keeps the note. */
  canMove?: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [pending, setPending] = useState<"up" | "down" | "top" | "note" | null>(
    null,
  );
  const [noteOpen, setNoteOpen] = useState(false);
  // The rich text field is controlled, so each opening starts from the
  // saved note.
  const [draft, setDraft] = useState(note ?? "");
  const [error, setError] = useState(false);

  async function move(direction: "up" | "down" | "top") {
    if (pending) return;
    setPending(direction);
    setError(false);
    try {
      await api.patch(`/lists/${listId}/items/${itemId}`, { direction });
      router.refresh();
    } catch {
      setError(true);
    }
    setPending(null);
  }

  async function saveNote(formData: FormData) {
    if (pending) return;
    setPending("note");
    setError(false);
    try {
      await api.patch(`/lists/${listId}/items/${itemId}`, {
        note: String(formData.get("note") ?? ""),
      });
      setNoteOpen(false);
      router.refresh();
    } catch {
      setError(true);
    }
    setPending(null);
  }

  return (
    <div className="list-item-tools">
      {canMove && (
        <>
          <Tooltip
            label={tri(
              lang,
              "Mover para o topo",
              "Move to top",
              "Mover arriba del todo",
            )}
          >
            <button
              type="button"
              onClick={() => move("top")}
              disabled={Boolean(pending) || first}
              aria-label={tri(
                lang,
                "Mover para o topo",
                "Move to top",
                "Mover arriba del todo",
              )}
            >
              {pending === "top" ? (
                <LoaderCircle className="spin" size={13} aria-hidden />
              ) : (
                <ArrowUpToLine size={13} />
              )}
            </button>
          </Tooltip>
          <button
            type="button"
            onClick={() => move("up")}
            disabled={Boolean(pending) || first}
            aria-label={tri(lang, "Mover para cima", "Move up", "Mover arriba")}
          >
            {pending === "up" ? (
              <LoaderCircle className="spin" size={13} aria-hidden />
            ) : (
              <ArrowUp size={13} />
            )}
          </button>
          <button
            type="button"
            onClick={() => move("down")}
            disabled={Boolean(pending) || last}
            aria-label={tri(
              lang,
              "Mover para baixo",
              "Move down",
              "Mover abajo",
            )}
          >
            {pending === "down" ? (
              <LoaderCircle className="spin" size={13} aria-hidden />
            ) : (
              <ArrowDown size={13} />
            )}
          </button>
        </>
      )}
      <button
        type="button"
        data-has-note={Boolean(note) || undefined}
        onClick={() => {
          setDraft(note ?? "");
          // A move that failed shares this flag, and its error read inside
          // the note's dialog as a note that could not be saved.
          setError(false);
          setNoteOpen(true);
        }}
        aria-label={tri(lang, "Editar nota", "Edit note", "Editar nota")}
      >
        <StickyNote size={13} />
      </button>
      {error && (
        <span role="alert">{tri(lang, "Falhou", "Failed", "Falló")}</span>
      )}
      <Dialog.Root open={noteOpen} onOpenChange={setNoteOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={editorDialogClass()}
            aria-describedby={undefined}
          >
            <EditorDialogHeader
              title={tri(
                lang,
                "Por que este jogo está aqui?",
                "Why is this game here?",
                "¿Por qué está este juego aquí?",
              )}
              closeLabel={t.close}
            />
            <form action={saveNote} className="social-editor-form">
              {/* The editor's checked text reaches `FormData` through its
                  hidden input, as the textarea's did before it. */}
              <CompactField
                id={`list-item-note-${itemId}`}
                name="note"
                label={tri(
                  lang,
                  "Nota (opcional)",
                  "Note (optional)",
                  "Nota (opcional)",
                )}
                value={draft}
                onChange={setDraft}
                dialect="caption"
                maxLength={NOTE_LIMIT}
                lang={lang}
                rows={4}
                placeholder={tri(
                  lang,
                  "Um comentário curto exibido junto ao jogo na lista.",
                  "A short comment shown with the game on the list.",
                  "Un comentario corto que se muestra junto al juego en la lista.",
                )}
              />
              {error && (
                <p className="social-form-error" role="alert">
                  {tri(
                    lang,
                    "Não foi possível salvar a nota.",
                    "Could not save the note.",
                    "No se pudo guardar la nota.",
                  )}
                </p>
              )}
              <footer>
                <Dialog.Close type="button">{t.cancel}</Dialog.Close>
                <button type="submit" disabled={Boolean(pending)}>
                  {pending === "note" && (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  )}
                  {pending === "note" ? t.saving : t.save}
                </button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
