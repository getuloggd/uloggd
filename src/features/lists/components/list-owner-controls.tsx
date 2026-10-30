"use client";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import {
  FolderClosed,
  FolderOpen,
  LoaderCircle,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/shared/api/api-client";
import { useApi } from "@/shared/hooks/use-api";
import { LoadError } from "@/components/ui/load-error";
import { useEffect, useRef, useState, useTransition } from "react";
import { ListRankSwitch } from "./list-rank-switch";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import type { ListFolder, ListKind } from "@/features/lists/lists-types";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { dialectLimit } from "@/shared/text/markdown/dialects";

/** A list's description, counted as the database counts it. */
const DESCRIPTION_LIMIT =
  dialectLimit("caption", "listDescription") ?? undefined;

export function ListOwnerControls({
  list,
  lang,
  returnHref,
  extra,
}: {
  list: {
    id: string;
    name: string;
    description: string | null;
    visibility: Visibility;
    comments_scope?: CommentScope;
    ranked: boolean;
    kind?: ListKind;
    folders?: { id: string; name: string }[];
  };
  lang: UiLang;
  returnHref: string;
  /** More owner controls in the same row, before settings (collaborators). */
  extra?: React.ReactNode;
}) {
  // Only a collection is numbered; a list from before kinds is one.
  const rankable = (list.kind ?? "COLLECTION") === "COLLECTION";
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [armed, setArmed] = useState(false);
  const disarmTimer = useRef<number | null>(null);
  const [visibility, setVisibility] = useState(list.visibility);
  const [commentsScope, setCommentsScope] = useState<CommunityScope>(
    list.comments_scope ?? "EVERYONE",
  );
  const [ranked, setRanked] = useState(list.ranked);
  // The rich text field is controlled, so each opening starts from the
  // list's saved description, as the name's own field does.
  const [description, setDescription] = useState(list.description ?? "");
  const [error, setError] = useState<string | null>(null);
  // Which folder this list is filed in, and the owner's folders to choose
  // from. Loaded when the dialog opens rather than with the page: nobody who
  // is only reading a list needs to know how its owner arranges their shelf.
  const [filed, setFiled] = useState<string[]>(() =>
    (list.folders ?? []).map((one) => one.id),
  );
  const folderRead = useApi<{ data: ListFolder[] }>(
    open ? "/lists/folders" : null,
    { keepPrevious: true },
  );
  const folders = folderRead.payload?.data ?? [];
  // router.refresh() is server work the RPC's own pending flag knows nothing
  // about. Without this the spinner stopped and the dialog closed while the
  // page was still showing the old name, which read as "nothing happened".
  const [refreshing, startRefresh] = useTransition();
  const busy = pending || refreshing;
  useEffect(
    () => () => {
      if (disarmTimer.current) window.clearTimeout(disarmTimer.current);
    },
    [],
  );
  async function update(formData: FormData) {
    setPending(true);
    setError(null);
    try {
      await api.patch(`/lists/${list.id}`, {
        name: formData.get("name"),
        description: formData.get("description"),
        visibility,
        ranked,
        comments_scope: commentsScope,
        // Filing is not editing, and it is not a visibility either: a folder
        // is a heading the owner put over some of their own lists, and a list
        // can be under several, because "Zelda" and "2026" are both true of
        // one list. The whole set goes at once and replaces what was there.
        folder_ids: filed,
      });
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível atualizar a lista.",
          "Could not update the list.",
          "No se pudo actualizar la lista.",
        ),
      );
      setPending(false);
      return;
    }
    setPending(false);
    // Closing inside the transition means the dialog stays put, spinner and
    // all, until the refreshed page is ready behind it.
    startRefresh(() => {
      router.refresh();
      setOpen(false);
    });
  }
  async function remove() {
    if (pending) return;
    if (!armed) {
      setArmed(true);
      if (disarmTimer.current) window.clearTimeout(disarmTimer.current);
      disarmTimer.current = window.setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (disarmTimer.current) window.clearTimeout(disarmTimer.current);
    setArmed(false);
    setPending(true);
    try {
      await api.delete(`/lists/${list.id}`);
      router.push(returnHref);
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível excluir a lista.",
          "Could not delete the list.",
          "No se pudo eliminar la lista.",
        ),
      );
      setPending(false);
    }
  }
  return (
    <>
      <div className="list-owner-actions">
        {extra}
        <button
          type="button"
          onClick={() => {
            setDescription(list.description ?? "");
            setOpen(true);
          }}
        >
          <Settings2 size={14} />{" "}
          {tri(lang, "Configurações", "Settings", "Configuración")}
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          data-armed={armed || undefined}
          aria-live="polite"
        >
          {pending ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Trash2 size={14} />
          )}{" "}
          {pending
            ? t.deleting
            : armed
              ? tri(
                  lang,
                  "Confirmar exclusão?",
                  "Confirm deletion?",
                  "¿Confirmar eliminación?",
                )
              : t.delete}
        </button>
      </div>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content className={editorDialogClass()}>
            <EditorDialogHeader
              title={tri(
                lang,
                "Configurações da lista",
                "List settings",
                "Configuración de la lista",
              )}
              description={tri(
                lang,
                "Nome, descrição, formato e visibilidade.",
                "Name, description, format, and visibility.",
                "Nombre, descripción, formato y visibilidad.",
              )}
              closeLabel={t.close}
            />
            <form action={update} className="social-editor-form">
              <label>
                <span>{t.name}</span>
                <input
                  name="name"
                  defaultValue={list.name}
                  required
                  maxLength={100}
                />
              </label>
              {/* The editor's checked text reaches `FormData` through its
                  hidden input, as the textarea's did before it. */}
              <CompactField
                id="list-settings-description"
                name="description"
                label={t.description}
                value={description}
                onChange={setDescription}
                dialect="caption"
                maxLength={DESCRIPTION_LIMIT}
                lang={lang}
                rows={5}
              />
              {/* A tierlist (a pyramid too) ranks through its tiers and a
                  bingo card is a grid with no order, so neither shows the
                  numbered-ranking switch. */}
              {rankable && (
                <ListRankSwitch
                  lang={lang}
                  checked={ranked}
                  onCheckedChange={setRanked}
                />
              )}
              <label>
                <span>{t.visibility}</span>
                <VisibilitySelect
                  value={visibility}
                  onChange={setVisibility}
                  lang={lang}
                />
              </label>
              {folderRead.error != null && (
                <LoadError
                  lang={lang}
                  onRetry={folderRead.reload}
                  what={tri(lang, "as pastas", "the folders", "las carpetas")}
                />
              )}
              {folderRead.loading && !folderRead.payload && (
                <p role="status">{t.loading}</p>
              )}
              {folders.length > 0 && (
                <fieldset className="list-folder-field">
                  <legend>{t.folders}</legend>
                  {/* Checkboxes rather than a menu: a list belongs under as
                      many headings as are true of it, and a menu that holds
                      one answer cannot say that. */}
                  <div className="list-folder-choices">
                    {folders.map((one) => {
                      const chosen = filed.includes(one.id);
                      return (
                        <button
                          type="button"
                          key={one.id}
                          data-active={chosen || undefined}
                          aria-pressed={chosen}
                          onClick={() =>
                            setFiled((before) =>
                              before.includes(one.id)
                                ? before.filter((id) => id !== one.id)
                                : [...before, one.id],
                            )
                          }
                        >
                          {chosen ? (
                            <FolderOpen size={13} aria-hidden />
                          ) : (
                            <FolderClosed size={13} aria-hidden />
                          )}
                          {one.name}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              <label>
                <span>{t.comments}</span>
                <CommunityScopeSelect
                  value={commentsScope}
                  onChange={setCommentsScope}
                  lang={lang}
                />
              </label>
              {error && (
                <p className="social-form-error" role="alert">
                  {error}
                </p>
              )}
              <footer>
                <Dialog.Close type="button" disabled={busy}>
                  {t.cancel}
                </Dialog.Close>
                <button type="submit" disabled={busy}>
                  {busy && (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  )}
                  {busy ? t.saving : t.save}
                </button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

export function RemoveListItem({
  listId,
  itemId,
  lang,
}: {
  listId: string;
  itemId: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function remove() {
    if (pending) return;
    setPending(true);
    setError(false);
    try {
      await api.delete(`/lists/${listId}/items/${itemId}`);
      router.refresh();
    } catch {
      setError(true);
      setPending(false);
    }
  }
  return (
    <div className="list-item-owner-action">
      <button type="button" onClick={remove} disabled={pending}>
        {pending ? (
          <LoaderCircle className="spin" size={13} aria-hidden />
        ) : (
          <X size={13} />
        )}{" "}
        {pending ? t.removing : t.remove}
      </button>
      {error && (
        <span role="alert">{tri(lang, "Falhou", "Failed", "Falló")}</span>
      )}
    </div>
  );
}
