"use client";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import {
  FolderClosed,
  FolderOpen,
  GripVertical,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { useRouter } from "next/navigation";
import { useRef, useState, type KeyboardEvent } from "react";
import { useStill } from "@/shared/hooks/use-still";
import { api } from "@/shared/api/api-client";
import type { ListFolder } from "@/features/lists/lists-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Folders, as a row of headings over somebody's own lists.
 *
 * Thirty lists is a grid you scroll and search. A hundred is a filing problem,
 * and the filters beside this cannot solve it: they ask what a list is, not
 * what it is for. "Series I am working through" and "recommendations" are the
 * owner's categories and nothing the site can infer.
 *
 * A folder is a heading and nothing more. It carries no visibility, so filing
 * a private list does not publish it, and deleting a folder does not delete
 * what was in it: those lists become unfiled, which is what tidying a shelf
 * means everywhere else.
 */
export function ListFoldersBar({
  lang,
  folders,
  active,
  unfiled,
  onPick,
  canManage,
}: {
  lang: UiLang;
  folders: ListFolder[];
  /** A folder id, "NONE" for the unfiled, or "" for all of them. */
  active: string;
  /** How many lists are in no folder, which decides whether that is a chip. */
  unfiled: number;
  onPick: (next: string) => void;
  canManage: boolean;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // The order on screen while it is being arranged; written once a drag or a
  // key press settles, then the server's answer replaces it.
  const [order, setOrder] = useState(folders);
  const [seen, setSeen] = useState(folders);
  if (seen !== folders) {
    setSeen(folders);
    setOrder(folders);
  }
  const nameField = useRef<HTMLInputElement>(null);

  const oops = () =>
    setError(
      tri(
        lang,
        "Não deu para salvar agora.",
        "That could not be saved right now.",
        "No se pudo guardar ahora.",
      ),
    );

  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      router.refresh();
    } catch {
      oops();
    }
    setBusy(false);
  }

  /**
   * Writes the order on screen, renumbered from zero so a shelf that was
   * never ordered does not start at whatever the rows happened to hold. Only
   * the rows whose number changed are written.
   */
  const persist = (next: ListFolder[]) => {
    if (next.every((folder, at) => folder.position === at)) return;
    void run(async () => {
      for (let at = 0; at < next.length; at += 1)
        if (next[at].position !== at)
          await api.patch(`/lists/folders/${next[at].public_id}`, {
            position: at,
          });
    });
  };

  /** The keyboard's way to arrange: arrows on a row's handle. */
  const nudge = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
    persist(next);
  };

  const create = () => {
    const wanted = name.trim();
    if (!wanted) return;
    void run(async () => {
      await api.post("/lists/folders", { name: wanted });
      setName("");
    });
  };

  return (
    <div className="list-folders">
      <div className="list-folders-chips" role="group">
        <button
          type="button"
          data-active={!active || undefined}
          onClick={() => onPick("")}
        >
          {t.allFeminine}
        </button>
        {folders.map((folder) => (
          <button
            key={folder.id}
            type="button"
            data-active={active === folder.public_id || undefined}
            onClick={() =>
              onPick(active === folder.public_id ? "" : folder.public_id)
            }
          >
            {active === folder.public_id ? (
              <FolderOpen size={13} aria-hidden />
            ) : (
              <FolderClosed size={13} aria-hidden />
            )}
            {folder.name}
            <strong>{folder.lists}</strong>
          </button>
        ))}
        {/* Only worth offering once there is something on both sides of the
            line: with no folders, "the ones in no folder" is every list there
            is, and with nothing unfiled it is an empty shelf. It stays while
            it is the chosen one, so there is always a way back out. */}
        {folders.length > 0 && (unfiled > 0 || active === "NONE") && (
          <button
            type="button"
            data-active={active === "NONE" || undefined}
            onClick={() => onPick(active === "NONE" ? "" : "NONE")}
          >
            {tri(lang, "Sem pasta", "Unfiled", "Sin carpeta")}
          </button>
        )}
      </div>

      {canManage && (
        <Dialog.Root open={open} onOpenChange={setOpen}>
          {/* At the end of the shelf it adds to, rather than a separate
              "Folders" button across the row. The dialog it opens also
              arranges, renames and removes them. */}
          <Dialog.Trigger
            className="list-folders-add"
            aria-label={tri(
              lang,
              "Nova pasta ou organizar pastas",
              "New folder or arrange folders",
              "Nueva carpeta u organizar carpetas",
            )}
            onClick={() =>
              window.setTimeout(() => nameField.current?.focus(), 60)
            }
          >
            <Plus size={14} aria-hidden />
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={editorDialogClass({
                className:
                  "list-folders-dialog grid grid-rows-[auto_minmax(0,1fr)_auto]",
              })}
            >
              <EditorDialogHeader
                title={t.folders}
                description={tri(
                  lang,
                  "Só suas: uma pasta é um título sobre suas listas, e não muda quem vê o quê. Apagar uma pasta não apaga as listas dentro dela.",
                  "Yours alone: a folder is a heading over your lists, and it changes nothing about who sees what. Deleting one does not delete the lists in it.",
                  "Solo tuyas: una carpeta es un título sobre tus listas y no cambia quién ve qué. Borrar una no borra las listas que hay dentro.",
                )}
                closeLabel={t.close}
              />

              {order.length ? (
                <Reorder.Group
                  axis="y"
                  values={order}
                  onReorder={setOrder}
                  className="list-folders-rows"
                >
                  {order.map((folder, index) => (
                    <FolderRow
                      key={folder.id}
                      folder={folder}
                      index={index}
                      count={order.length}
                      lang={lang}
                      busy={busy}
                      editing={editing === folder.id}
                      draft={draft}
                      onDraft={setDraft}
                      onEdit={() => {
                        setEditing(folder.id);
                        setDraft(folder.name);
                      }}
                      onCancel={() => setEditing(null)}
                      onRename={(wanted) =>
                        void run(async () => {
                          await api.patch(`/lists/folders/${folder.id}`, {
                            name: wanted,
                          });
                          setEditing(null);
                        })
                      }
                      onDelete={() =>
                        void run(() =>
                          api.delete(`/lists/folders/${folder.id}`),
                        )
                      }
                      onNudge={(by) => nudge(index, by)}
                      onDropped={() => persist(order)}
                    />
                  ))}
                </Reorder.Group>
              ) : (
                <p className="list-folders-none">
                  {tri(
                    lang,
                    "Nenhuma pasta ainda. Crie a primeira abaixo.",
                    "No folders yet. Create the first one below.",
                    "Todavía sin carpetas. Crea la primera abajo.",
                  )}
                </p>
              )}

              <form
                className="list-folders-new"
                onSubmit={(event) => {
                  event.preventDefault();
                  create();
                }}
              >
                <input
                  ref={nameField}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  placeholder={tri(
                    lang,
                    "Nome da pasta",
                    "Folder name",
                    "Nombre de la carpeta",
                  )}
                  aria-label={tri(
                    lang,
                    "Nome da nova pasta",
                    "New folder name",
                    "Nombre de la nueva carpeta",
                  )}
                />
                <button type="submit" disabled={busy || !name.trim()}>
                  {busy ? (
                    <LoaderCircle className="spin" size={14} aria-hidden />
                  ) : (
                    <Plus size={14} aria-hidden />
                  )}
                  {t.create}
                </button>
              </form>
              {error && (
                <p className="list-folders-error" role="alert">
                  {error}
                </p>
              )}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}

/**
 * One folder in the dialog: dragged by its handle (mouse or finger), or moved
 * with the arrow keys while the handle has focus; renamed in place; removed.
 */
function FolderRow({
  folder,
  index,
  count,
  lang,
  busy,
  editing,
  draft,
  onDraft,
  onEdit,
  onCancel,
  onRename,
  onDelete,
  onNudge,
  onDropped,
}: {
  folder: ListFolder;
  index: number;
  count: number;
  lang: UiLang;
  busy: boolean;
  editing: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onNudge: (by: -1 | 1) => void;
  onDropped: () => void;
}) {
  const t = uiText(lang);
  const controls = useDragControls();
  const still = useStill();
  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      onNudge(-1);
    } else if (event.key === "ArrowDown" && index < count - 1) {
      event.preventDefault();
      onNudge(1);
    }
  };
  return (
    <Reorder.Item
      value={folder}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDropped}
      className="list-folders-row"
      layout={still ? undefined : "position"}
      // Lifted while it is being dragged, and only then.
      whileDrag={
        still
          ? undefined
          : { scale: 1.02, boxShadow: "0 10px 28px rgb(0 0 0 / 28%)" }
      }
    >
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const wanted = draft.trim();
            if (wanted) onRename(wanted);
          }}
        >
          <input
            value={draft}
            onChange={(event) => onDraft(event.target.value)}
            maxLength={60}
            autoFocus
            aria-label={t.name}
          />
          <button type="submit" disabled={busy || !draft.trim()}>
            {t.save}
          </button>
          <button type="button" onClick={onCancel}>
            {t.cancel}
          </button>
        </form>
      ) : (
        <>
          <button
            type="button"
            className="list-folders-handle"
            onPointerDown={(event) => controls.start(event)}
            onKeyDown={onHandleKey}
            aria-label={tri(
              lang,
              `Mover ${folder.name}: arraste, ou use as setas`,
              `Move ${folder.name}: drag, or use the arrow keys`,
              `Mover ${folder.name}: arrastra o usa las flechas`,
            )}
          >
            <GripVertical size={14} aria-hidden />
          </button>
          <FolderClosed size={15} aria-hidden className="list-folders-icon" />
          <span className="list-folders-name">
            {folder.name}
            <small>
              {tri(
                lang,
                `${folder.lists} ${folder.lists === 1 ? "lista" : "listas"}`,
                `${folder.lists} ${folder.lists === 1 ? "list" : "lists"}`,
                `${folder.lists} ${folder.lists === 1 ? "lista" : "listas"}`,
              )}
            </small>
          </span>
          <button
            type="button"
            className="list-folders-action"
            aria-label={tri(lang, "Renomear", "Rename", "Renombrar")}
            onClick={onEdit}
          >
            <Pencil size={13} aria-hidden />
          </button>
          <button
            type="button"
            className="list-folders-action"
            data-danger
            aria-label={tri(lang, "Apagar", "Delete", "Borrar")}
            onClick={onDelete}
            disabled={busy}
          >
            <Trash2 size={13} aria-hidden />
          </button>
        </>
      )}
    </Reorder.Item>
  );
}
