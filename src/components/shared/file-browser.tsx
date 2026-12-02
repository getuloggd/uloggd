"use client";

import * as Dialog from "@/components/ui/dialog";
import * as Menu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/*
 * The file manager the lists and the Galeria share (the owner's reference,
 * 2026-12-01, is Square Cloud's file browser): a path over the page ("Todas
 * as listas > 2026"), a toolbar (filter this folder, the filter and order
 * menu, grid or list, the owner's actions), the folders as large cards joined
 * in one bordered grid, then what the open folder holds. Each area draws its
 * own items and keeps its own data; these pieces only lay the place out, so
 * the two cannot drift apart.
 */

/** The ring every control here draws for the keyboard, inside its box. */
const ringClass =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright";

/* ------------------------------------------------------------------------ */
/* Grid or list, remembered                                                  */
/* ------------------------------------------------------------------------ */

export type BrowserView = "grid" | "list";

const VIEW_EVENT = "uloggd:browser-view";
const viewKey = (area: string) => `uloggd:browser-view:${area}`;

function readView(area: string): BrowserView {
  try {
    return window.localStorage.getItem(viewKey(area)) === "list"
      ? "list"
      : "grid";
  } catch {
    return "grid";
  }
}

function subscribeView(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(VIEW_EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(VIEW_EVENT, notify);
  };
}

/**
 * Grid or list for one area ("lists", "gallery"), kept in this browser's
 * localStorage, so the reader finds the place the way they left it. The
 * server and the first paint draw the grid; a list kept from before takes
 * over once the page is in the browser.
 */
export function useBrowserView(area: string) {
  const view = useSyncExternalStore(
    subscribeView,
    () => readView(area),
    () => "grid" as const,
  );
  const setView = (next: BrowserView) => {
    try {
      window.localStorage.setItem(viewKey(area), next);
    } catch {
      // A browser that keeps nothing still switches for this visit below.
    }
    window.dispatchEvent(new Event(VIEW_EVENT));
  };
  return [view, setView] as const;
}

/* ------------------------------------------------------------------------ */
/* Dragging an item onto a folder                                            */
/* ------------------------------------------------------------------------ */

const DRAG_TYPE = "application/x-uloggd-item";

/**
 * What an item needs to be dragged onto a folder card or the path's root,
 * with a mouse on a computer (a finger has the item's "Mover para pasta"
 * menu). The id travels in the drag itself.
 */
export function draggableItem(id: string) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DRAG_TYPE, id);
      event.dataTransfer.effectAllowed = "move";
    },
  };
}

/** A place an item can be dropped on, lit while one is over it. */
function useDropTarget(onDropItem?: (id: string) => void) {
  const [over, setOver] = useState(false);
  if (!onDropItem) return { over: false, props: {} };
  const accepts = (event: DragEvent) =>
    event.dataTransfer.types.includes(DRAG_TYPE);
  return {
    over,
    props: {
      onDragOver: (event: DragEvent) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (event: DragEvent) => {
        setOver(false);
        const id = event.dataTransfer.getData(DRAG_TYPE);
        if (!id) return;
        event.preventDefault();
        onDropItem(id);
      },
    },
  };
}

/** A plain press on a link the page answers itself; the rest stay links. */
function opening(onOpen?: () => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      !onOpen ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onOpen();
  };
}

/* ------------------------------------------------------------------------ */
/* The path                                                                  */
/* ------------------------------------------------------------------------ */

/**
 * Where the reader is: the root ("Todas as listas", "Toda a galeria") and,
 * inside a folder, its name, at a heading's size. The root is a link while
 * a folder is open, and takes a dragged item back out of the folder. `aside`
 * closes the row (the area's count).
 */
export function FileBrowserPath({
  lang,
  rootLabel,
  rootHref,
  onRoot,
  folder,
  onDropToRoot,
  aside,
}: {
  lang: UiLang;
  rootLabel: string;
  rootHref: string;
  onRoot?: () => void;
  /** The open folder's name, or nothing at the root. */
  folder?: string | null;
  onDropToRoot?: (id: string) => void;
  aside?: ReactNode;
}) {
  const drop = useDropTarget(folder ? onDropToRoot : undefined);
  const crumb =
    "min-w-0 truncate text-17 leading-normal font-[630] tracking-[-0.03em] sm:text-19";
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-1">
      <nav
        aria-label={tri(lang, "Caminho", "Path", "Ruta")}
        className="min-w-0 flex-1"
        data-browser-path
      >
        <ol className="m-0 flex min-w-0 list-none items-center gap-1 p-0">
          <li className="flex min-w-0 flex-none items-center">
            {folder ? (
              <a
                href={rootHref}
                onClick={opening(onRoot)}
                data-ui
                data-drop={drop.over || undefined}
                {...drop.props}
                className={cn(
                  crumb,
                  "-mx-1 rounded-6 px-1 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-fg data-drop:bg-brand-wash data-drop:text-fg",
                  ringClass,
                )}
              >
                {rootLabel}
              </a>
            ) : (
              <span className={cn(crumb, "text-fg")} aria-current="page">
                {rootLabel}
              </span>
            )}
          </li>
          {folder && (
            <>
              <li aria-hidden className="flex flex-none text-muted">
                <ChevronRight size={18} />
              </li>
              <li className="flex min-w-0 items-center">
                <span className={cn(crumb, "text-fg")} aria-current="page">
                  {folder}
                </span>
              </li>
            </>
          )}
        </ol>
      </nav>
      {aside}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* The toolbar                                                               */
/* ------------------------------------------------------------------------ */

/**
 * Filter this folder, the area's filters and order (its selects, in
 * `filters`), grid or list, and the owner's actions ("Nova pasta", "Nova
 * lista", "Enviar").
 *
 * Its parts are laid straight into the panel the caller draws around them
 * (the shelves' `collectionToolbarClass`): the filter on a row of its own
 * below 1024px, the selects in theirs, then grid or list with the actions at
 * the row's end; from 1024px all of it on one row while it fits.
 */
export function FileBrowserToolbar({
  lang,
  query,
  onQuery,
  placeholder,
  label,
  pending = false,
  filters,
  view,
  onView,
  actions,
}: {
  lang: UiLang;
  query: string;
  onQuery: (value: string) => void;
  placeholder: string;
  /** What the filter is named to a screen reader. */
  label: string;
  pending?: boolean;
  /** The area's selects (`collectionFiltersClass` row). */
  filters?: ReactNode;
  view: BrowserView;
  onView: (view: BrowserView) => void;
  actions?: ReactNode;
}) {
  const t = uiText(lang);
  return (
    <div className="contents" data-browser-toolbar>
      <label
        className={cn(
          "flex min-h-11 min-w-0 cursor-text items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-1 pr-1 pl-3 text-muted lg:min-w-60 lg:flex-[1_1_260px]",
          "transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand-bright",
          "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright",
        )}
      >
        {pending ? (
          <LoaderCircle
            size={15}
            aria-hidden
            className="spin flex-none text-brand-bright"
          />
        ) : (
          <Search size={15} aria-hidden className="flex-none" />
        )}
        <input
          type="search"
          className="min-w-0 flex-1 self-stretch border-0 bg-transparent text-12 font-medium text-fg outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          maxLength={60}
          enterKeyHint="search"
          aria-label={label}
          placeholder={placeholder}
        />
        <button
          type="button"
          data-ui
          data-hidden={!query || undefined}
          tabIndex={query ? undefined : -1}
          aria-hidden={!query || undefined}
          aria-label={t.clearSearch}
          className={cn(
            "grid size-8.5 flex-none place-items-center rounded-6 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg data-hidden:pointer-events-none data-hidden:opacity-0",
            ringClass,
          )}
          onClick={() => onQuery("")}
        >
          <X size={14} aria-hidden />
        </button>
      </label>
      {filters}
      <div className="flex min-w-0 flex-wrap items-center gap-2 lg:ml-auto">
        <div
          role="group"
          aria-label={tri(lang, "Exibição", "View", "Vista")}
          className="inline-flex flex-none items-center gap-0.5 rounded-8 border border-control bg-raised p-0.5"
          data-browser-view={view}
        >
          {(
            [
              ["grid", tri(lang, "Grade", "Grid", "Cuadrícula"), LayoutGrid],
              ["list", t.list, List],
            ] as const
          ).map(([value, name, Icon]) => (
            <Tooltip key={value} label={name}>
              <button
                type="button"
                data-ui
                aria-pressed={view === value}
                aria-label={name}
                onClick={() => onView(value)}
                className={cn(
                  "grid size-8.5 place-items-center rounded-6 text-muted transition-colors duration-(--motion-quick) hover:text-fg",
                  "aria-pressed:bg-hover aria-pressed:text-fg",
                  ringClass,
                )}
              >
                <Icon size={16} aria-hidden />
              </button>
            </Tooltip>
          ))}
        </div>
        {actions && (
          // At the row's end, each at its own width: on a phone "Nova pasta"
          // is its icon alone, so neither label wraps.
          <div className="ml-auto flex min-w-0 items-center justify-end gap-2">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Folders                                                                   */
/* ------------------------------------------------------------------------ */

/**
 * The folders, as cards joined in one bordered grid (two across on a phone,
 * up to six on a wide screen), or as rows in the same frame.
 */
export function FolderGrid({
  view,
  label,
  children,
}: {
  view: BrowserView;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-12 border border-line bg-panel">
      <ul
        aria-label={label}
        data-browser-folders={view}
        className={cn(
          "m-0 list-none p-0",
          view === "grid"
            ? // Each card draws its right and bottom edges; the frame hides
              // the last column's and the last row's under its own.
              "-mr-px -mb-px grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
            : "divide-y divide-line",
        )}
      >
        {children}
      </ul>
    </div>
  );
}

/**
 * One folder: the folder icon, or up to four of its pictures, in the card's
 * upper part, then its name and what it is ("Pasta · 3 listas"). Opens on a
 * press, takes a dragged item, and carries the owner's menu in its corner.
 */
export function FolderCard({
  view,
  name,
  meta,
  href,
  onOpen,
  covers = [],
  actions,
  onDropItem,
}: {
  view: BrowserView;
  name: string;
  meta: string;
  href: string;
  onOpen?: () => void;
  /** Picture addresses for the mosaic; none draws the folder icon. */
  covers?: string[];
  actions?: ReactNode;
  onDropItem?: (id: string) => void;
}) {
  const drop = useDropTarget(onDropItem);
  // A picture that cannot be loaded (its file gone, or refused) leaves the
  // mosaic rather than drawing the browser's broken image; with none left,
  // the folder icon.
  const [broken, setBroken] = useState<string[]>([]);
  const pictures = covers.filter((src) => !broken.includes(src)).slice(0, 4);
  const art =
    pictures.length > 0 ? (
      <span
        aria-hidden
        className={cn(
          "grid size-full gap-px overflow-hidden bg-line",
          pictures.length > 1 && "grid-cols-2",
          pictures.length > 2 && "grid-rows-2",
        )}
      >
        {pictures.map((src, index) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${src}-${index}`}
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setBroken((now) => [...now, src])}
            className={cn(
              "size-full min-h-0 object-cover",
              pictures.length === 3 && index === 0 && "row-span-2",
            )}
          />
        ))}
      </span>
    ) : (
      <Folder
        aria-hidden
        strokeWidth={1.5}
        className={cn(
          "text-brand-bright",
          view === "grid" ? "size-12 sm:size-14" : "size-5",
        )}
      />
    );

  return (
    <li
      className={cn(
        "group/folder relative min-w-0",
        view === "grid" && "border-r border-b border-line",
      )}
      data-browser-folder
    >
      <a
        href={href}
        onClick={opening(onOpen)}
        data-ui
        data-drop={drop.over || undefined}
        {...drop.props}
        className={cn(
          "flex min-w-0 text-fg no-underline transition-colors duration-(--motion-quick) hover:bg-hover",
          "data-drop:bg-brand-wash data-drop:inset-ring-2 data-drop:inset-ring-brand",
          view === "grid"
            ? "h-full flex-col gap-2.5 p-2.5 sm:p-3"
            : "items-center gap-3 px-3.5 py-2.5 pr-14",
          ringClass,
        )}
      >
        <span
          className={cn(
            "grid flex-none place-items-center overflow-hidden bg-inset",
            view === "grid"
              ? "aspect-16/10 w-full rounded-8"
              : "size-10 rounded-8",
          )}
        >
          {art}
        </span>
        <span
          className={cn(
            "grid min-w-0 gap-0.5",
            view === "grid" ? "pr-8" : "flex-1",
          )}
        >
          <span className="truncate text-13 font-[620]">{name}</span>
          <span className="truncate text-11 text-muted">{meta}</span>
        </span>
      </a>
      {actions && (
        <div
          className={cn(
            "absolute",
            view === "grid"
              ? "right-1.5 bottom-2 sm:right-2 sm:bottom-2.5"
              : "top-1/2 right-2 -translate-y-1/2",
          )}
        >
          {actions}
        </div>
      )}
    </li>
  );
}

/**
 * An open folder with nothing in it, the same in every area: the folder
 * icon, "Nada nesta pasta", then the area's sentence (how the owner fills
 * it, or that nothing in it is visible to anybody else).
 */
export function FolderEmpty({ lang, lead }: { lang: UiLang; lead: string }) {
  return (
    <EmptyState
      icon={FolderOpen}
      title={tri(
        lang,
        "Nada nesta pasta",
        "Nothing in this folder",
        "Nada en esta carpeta",
      )}
      lead={lead}
      role="status"
    />
  );
}

/* ------------------------------------------------------------------------ */
/* Naming a folder                                                           */
/* ------------------------------------------------------------------------ */

const FOLDER_NAME_MAX = 60;

/** The dialog that names a folder, new or renamed. */
function FolderNameDialog({
  lang,
  open,
  onOpenChange,
  title,
  initial = "",
  submitLabel,
  onSubmit,
}: {
  lang: UiLang;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initial?: string;
  submitLabel: string;
  /** Resolves once saved; a rejection keeps the dialog open with a note. */
  onSubmit: (name: string) => Promise<void>;
}) {
  const t = uiText(lang);
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each opening starts from the name it was opened for, whoever opened it
  // (a menu row or a button sets `open` without the dialog's own event).
  const [shown, setShown] = useState(open);
  if (shown !== open) {
    setShown(open);
    if (open) {
      setName(initial);
      setError(null);
    }
  }
  const wanted = name.trim();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
          <form
            className="grid gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!wanted || busy) return;
              setBusy(true);
              setError(null);
              try {
                await onSubmit(wanted);
                onOpenChange(false);
              } catch (caught) {
                setError(
                  caught instanceof Error &&
                    /at most \d+ folders/.test(caught.message)
                    ? tri(
                        lang,
                        "Você chegou ao limite de pastas.",
                        "You have reached the folder limit.",
                        "Llegaste al límite de carpetas.",
                      )
                    : tri(
                        lang,
                        "Não deu para salvar agora. Tente de novo.",
                        "That could not be saved right now. Try again.",
                        "No se pudo guardar ahora. Inténtalo de nuevo.",
                      ),
                );
              }
              setBusy(false);
            }}
          >
            <div className={dialogHeaderClass}>
              <Dialog.Title className={dialogTitleClass}>{title}</Dialog.Title>
            </div>
            <label className={fieldLabelClass}>
              {t.name}
              <input
                className={fieldClass()}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={FOLDER_NAME_MAX}
                autoFocus
                placeholder={tri(
                  lang,
                  "Nome da pasta",
                  "Folder name",
                  "Nombre de la carpeta",
                )}
              />
            </label>
            {error && (
              <p role="alert" className="m-0 text-12 text-danger">
                {error}
              </p>
            )}
            <footer className={dialogFooterClass}>
              <Dialog.Close className={dialogActionClass()} data-ui>
                {t.cancel}
              </Dialog.Close>
              <button
                type="submit"
                data-ui
                disabled={!wanted || busy}
                className={dialogActionClass({ tone: "primary" })}
              >
                {busy && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {submitLabel}
              </button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** "Nova pasta": the toolbar's button and the dialog it opens. */
export function NewFolderButton({
  lang,
  onCreate,
}: {
  lang: UiLang;
  onCreate: (name: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const label = tri(lang, "Nova pasta", "New folder", "Nueva carpeta");
  return (
    <>
      <button
        type="button"
        data-ui
        aria-label={label}
        className={cn(
          buttonClass({ tone: "neutral", size: "lg" }),
          "whitespace-nowrap max-sm:w-11 max-sm:px-0",
        )}
        onClick={() => setOpen(true)}
      >
        <FolderPlus size={15} aria-hidden />
        <span className="max-sm:hidden">{label}</span>
      </button>
      <FolderNameDialog
        lang={lang}
        open={open}
        onOpenChange={setOpen}
        title={label}
        submitLabel={uiText(lang).create}
        onSubmit={onCreate}
      />
    </>
  );
}

/**
 * The owner's menu on a folder: rename it, move it one place earlier or
 * later in their order (`folderOrderAfterMove`), or delete it after saying
 * what happens to what is in it (`deleteLead`, the area's words).
 */
export function FolderActionsMenu({
  lang,
  name,
  deleteLead,
  onRename,
  onDelete,
  onMoveEarlier,
  onMoveLater,
}: {
  lang: UiLang;
  name: string;
  deleteLead: string;
  onRename: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
  /** Absent at the start of the order, or while it is not all shown. */
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
}) {
  const t = uiText(lang);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rename = tri(lang, "Renomear", "Rename", "Renombrar");

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          data-ui
          aria-label={tri(
            lang,
            `Ações da pasta ${name}`,
            `Actions for folder ${name}`,
            `Acciones de la carpeta ${name}`,
          )}
          className={iconButtonClass({
            tone: "neutral",
            size: "sm",
            className: "bg-panel/80",
          })}
        >
          <MoreHorizontal size={16} aria-hidden />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={4}>
            <Menu.Item onSelect={() => setRenaming(true)}>
              <Pencil size={14} aria-hidden />
              {rename}
            </Menu.Item>
            {onMoveEarlier && (
              <Menu.Item onSelect={onMoveEarlier}>
                <ArrowLeft size={14} aria-hidden />
                {tri(lang, "Mover para antes", "Move earlier", "Mover antes")}
              </Menu.Item>
            )}
            {onMoveLater && (
              <Menu.Item onSelect={onMoveLater}>
                <ArrowRight size={14} aria-hidden />
                {tri(lang, "Mover para depois", "Move later", "Mover después")}
              </Menu.Item>
            )}
            <Menu.Separator />
            <Menu.Item tone="danger" onSelect={() => setDeleting(true)}>
              <Trash2 size={14} aria-hidden />
              {t.delete}
            </Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      <FolderNameDialog
        lang={lang}
        open={renaming}
        onOpenChange={setRenaming}
        title={tri(
          lang,
          "Renomear pasta",
          "Rename folder",
          "Renombrar carpeta",
        )}
        initial={name}
        submitLabel={t.save}
        onSubmit={onRename}
      />

      <Dialog.Root
        open={deleting}
        onOpenChange={(open) => {
          setDeleting(open);
          if (open) setFailed(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <Trash2 size={20} />
            </span>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  `Excluir a pasta "${name}"?`,
                  `Delete the folder "${name}"?`,
                  `¿Eliminar la carpeta "${name}"?`,
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {deleteLead}
              </Dialog.Description>
              {failed && (
                <p role="alert" className="m-0 mt-2 text-12 text-danger">
                  {tri(
                    lang,
                    "Não deu para excluir agora. Tente de novo.",
                    "That could not be deleted right now. Try again.",
                    "No se pudo eliminar ahora. Inténtalo de nuevo.",
                  )}
                </p>
              )}
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close className={dialogActionClass()} data-ui>
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                data-ui
                disabled={busy}
                className={dialogActionClass({ tone: "danger" })}
                onClick={async () => {
                  setBusy(true);
                  setFailed(false);
                  try {
                    await onDelete();
                    setDeleting(false);
                  } catch {
                    setFailed(true);
                  }
                  setBusy(false);
                }}
              >
                {busy ? (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                ) : (
                  <Trash2 size={15} aria-hidden />
                )}
                {t.delete}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* Moving an item                                                            */
/* ------------------------------------------------------------------------ */

/**
 * "Mover para pasta" on an item, for its owner: every folder, the ones it is
 * in ticked. A gallery item is in one place (`multiple` off: choosing a
 * folder moves it there, and the root takes it out); a list can be on
 * several shelves (`multiple`: each folder is a tick of its own).
 */
export function MoveToFolderMenu({
  lang,
  folders,
  value,
  multiple = false,
  rootLabel,
  onChoose,
  className,
}: {
  lang: UiLang;
  folders: { id: string; name: string }[];
  /** The folders it is in now. */
  value: string[];
  multiple?: boolean;
  /** The root's name, offered when the item is in one place only. */
  rootLabel?: string;
  /** A folder id, or null for the root; `on` is false when it is taken out. */
  onChoose: (folder: string | null, on: boolean) => void;
  className?: string;
}) {
  const label = tri(
    lang,
    "Mover para pasta",
    "Move to folder",
    "Mover a carpeta",
  );
  const mark = (on: boolean) =>
    on ? (
      <Check size={14} aria-hidden />
    ) : (
      <span aria-hidden className="size-3.5" />
    );
  return (
    <Menu.Root>
      <Tooltip label={label}>
        <Menu.Trigger
          data-ui
          aria-label={label}
          className={cn(
            iconButtonClass({ tone: "neutral", size: "sm" }),
            className,
          )}
        >
          <FolderInput size={15} aria-hidden />
        </Menu.Trigger>
      </Tooltip>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} className="max-w-72">
          <Menu.Label>{label}</Menu.Label>
          {!multiple && rootLabel && (
            <Menu.Item onSelect={() => onChoose(null, true)}>
              {mark(value.length === 0)}
              <span className="truncate">{rootLabel}</span>
            </Menu.Item>
          )}
          {folders.length === 0 ? (
            <p className="m-0 px-2.25 py-2 text-11 text-muted">
              {tri(
                lang,
                'Nenhuma pasta ainda. Crie uma em "Nova pasta".',
                'No folders yet. Make one with "New folder".',
                'Todavía sin carpetas. Crea una con "Nueva carpeta".',
              )}
            </p>
          ) : (
            folders.map((folder) => {
              const on = value.includes(folder.id);
              return multiple ? (
                <Menu.CheckboxItem
                  key={folder.id}
                  checked={on}
                  onCheckedChange={(next) => onChoose(folder.id, next)}
                >
                  {mark(on)}
                  <Folder size={14} aria-hidden />
                  <span className="truncate">{folder.name}</span>
                </Menu.CheckboxItem>
              ) : (
                <Menu.Item
                  key={folder.id}
                  onSelect={() => onChoose(folder.id, true)}
                >
                  {mark(on)}
                  <Folder size={14} aria-hidden />
                  <span className="truncate">{folder.name}</span>
                </Menu.Item>
              );
            })
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/* ------------------------------------------------------------------------ */
/* Items as rows                                                             */
/* ------------------------------------------------------------------------ */

/** The frame the list view draws its items in, the folders' own. */
export const browserListClass =
  "m-0 list-none divide-y divide-line overflow-hidden rounded-12 border border-line bg-panel p-0";

/** One item's row in it: the picture, the words, the item's tools. */
export const browserRowClass =
  "relative flex min-w-0 items-center gap-3 px-3 py-2.5 transition-colors duration-(--motion-quick) hover:bg-hover sm:px-3.5";
