"use client";

import {
  Eye,
  GripVertical,
  Layers,
  Plus,
  Redo2,
  SlidersHorizontal,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { panelHandleLabel } from "./studio-chrome-text";
import { IconButton } from "./studio-controls";
import {
  PANEL_WIDTH_CLASS,
  panelWidthStyle,
  type PanelSide,
} from "./studio-panels";
import { toolbarGridClass } from "./studio-ui";
import { usePanelResize } from "./use-panel-resize";
import type { Notice } from "./use-studio";

/**
 * The studio's frame around the canvas on smaller screens and everywhere:
 * the bottom toolbar below lg, the line that says what just happened, and
 * the warning about a draft this build could not fully read.
 */

export type ToolSheet = "add" | "layers" | "properties";

/**
 * Below lg, the canvas takes the whole width and the panels are sheets
 * opened from here; undo and redo sit with them, under the thumb.
 */
export function MobileToolbar({
  lang,
  preview,
  canUndo,
  canRedo,
  onSheet,
  onPreview,
  onUndo,
  onRedo,
  className,
}: {
  lang: UiLang;
  preview: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSheet: (sheet: ToolSheet) => void;
  onPreview: () => void;
  onUndo: () => void;
  onRedo: () => void;
  className?: string;
}) {
  return (
    // Each column as wide as its label while the row has room, the room
    // left shared out evenly: in six equal columns "Propriedades" was cut
    // to "Proprieda..." on a 390px phone, where the shorter labels beside it
    // had room to give. The columns may still shrink below their labels
    // (`minmax(0,...)`), so a 320px phone, the largest reading size or the
    // Spanish labels cut a label rather than push the row off the screen.
    <nav
      aria-label={tri(lang, "Ferramentas", "Tools", "Herramientas")}
      className={cn(
        "grid flex-none border-t border-line bg-panel px-1 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))]",
        toolbarGridClass,
        className,
      )}
    >
      <ToolbarButton
        label={tri(lang, "Adicionar", "Add", "Añadir")}
        icon={<Plus size={19} aria-hidden />}
        disabled={preview}
        onClick={() => onSheet("add")}
      />
      <ToolbarButton
        label={tri(lang, "Camadas", "Layers", "Capas")}
        icon={<Layers size={18} aria-hidden />}
        disabled={preview}
        onClick={() => onSheet("layers")}
      />
      <ToolbarButton
        label={tri(lang, "Propriedades", "Properties", "Propiedades")}
        icon={<SlidersHorizontal size={18} aria-hidden />}
        disabled={preview}
        onClick={() => onSheet("properties")}
      />
      <ToolbarButton
        label={tri(lang, "Prévia", "Preview", "Vista previa")}
        icon={<Eye size={18} aria-hidden />}
        pressed={preview}
        onClick={onPreview}
      />
      <ToolbarButton
        label={tri(lang, "Desfazer", "Undo", "Deshacer")}
        icon={<Undo2 size={18} aria-hidden />}
        disabled={!canUndo}
        onClick={onUndo}
      />
      <ToolbarButton
        label={tri(lang, "Refazer", "Redo", "Rehacer")}
        icon={<Redo2 size={18} aria-hidden />}
        disabled={!canRedo}
        onClick={onRedo}
      />
    </nav>
  );
}

function ToolbarButton({
  label,
  icon,
  disabled,
  pressed,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-ui
      data-motion="none"
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      className="flex min-h-13 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-8 px-0.5 text-10 font-semibold text-dim transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright"
    >
      {icon}
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

/**
 * How a side panel is drawn: open, folded to its rail, or, before the script
 * knows the window and the owner's choice, "auto": folded below xl and open
 * from it, by CSS alone, which is the default (`studio-panels.ts`), so the
 * first paint is already the right one.
 */
export type PanelState = "open" | "closed" | "auto";

/**
 * A side panel of the desktop editor: its content when open, a slim rail of
 * labelled buttons that open it when folded. Below lg the panels are sheets,
 * so the aside is not drawn there (and hidden by CSS on the first paint).
 *
 * Open, it is as wide as the owner last dragged it (`width`, stored with the
 * open choice and drawn as `--panel-width` so the first paint has it) or
 * the stylesheet's measure, and its canvas-facing edge is a handle: a drag,
 * or the keys on it, resize the panel between 240 and 560px.
 */
export function SidePanel({
  side,
  state,
  label,
  lang,
  width,
  rail,
  children,
}: {
  side: PanelSide;
  state: PanelState;
  label: string;
  lang: UiLang;
  /** The stored width in px; undefined keeps the stylesheet's. */
  width?: number;
  rail: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      data-studio-panel={side}
      data-state={state}
      data-studio-properties={side === "properties" || undefined}
      style={panelWidthStyle(width)}
      className={cn(
        "group/panel relative flex min-h-0 flex-none flex-col border-line bg-panel max-lg:hidden",
        side === "insert" ? "border-r" : "border-l",
        state === "open"
          ? PANEL_WIDTH_CLASS[side].open
          : state === "closed"
            ? "w-12"
            : cn("w-12", PANEL_WIDTH_CLASS[side].auto),
      )}
    >
      {state !== "open" && (
        <div
          className={cn(
            "flex flex-col items-center",
            state === "auto" && "xl:hidden",
          )}
        >
          {rail}
        </div>
      )}
      {state !== "closed" && (
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col",
            state === "auto" && "max-xl:hidden",
          )}
        >
          {children}
        </div>
      )}
      {state !== "closed" && (
        <PanelHandle
          side={side}
          width={width}
          lang={lang}
          className={state === "auto" ? "max-xl:hidden" : undefined}
        />
      )}
    </aside>
  );
}

/**
 * The handle on a panel's canvas-facing edge: a thin strip to the pointer
 * (44px on a touch screen), a brand line while it is hovered, focused or
 * dragged, and a grip in the middle so it can be found. A focusable
 * separator with the width as its value; the keys are in `stepPanelWidth`.
 */
function PanelHandle({
  side,
  width,
  lang,
  className,
}: {
  side: PanelSide;
  width: number | undefined;
  lang: UiLang;
  className?: string;
}) {
  const { handleProps } = usePanelResize({
    side,
    width,
    label: panelHandleLabel(lang, side),
  });
  return (
    <div
      {...handleProps}
      data-panel-handle={side}
      className={cn(
        "group/handle absolute inset-y-0 z-2 w-2 cursor-col-resize touch-none outline-none pointer-coarse:w-11",
        side === "insert"
          ? "-right-1 pointer-coarse:-right-5.5"
          : "-left-1 pointer-coarse:-left-5.5",
        "after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:bg-brand-bright after:opacity-0 after:transition-opacity after:duration-(--motion-quick)",
        "hover:after:opacity-100 focus-visible:after:opacity-100 group-data-resizing/panel:after:opacity-100",
        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright",
        className,
      )}
    >
      <span
        aria-hidden
        className="absolute top-1/2 left-1/2 grid h-8 w-3 -translate-1/2 place-items-center rounded-full border border-line-strong bg-overlay text-muted opacity-0 shadow-[0_2px_8px_var(--shadow-soft)] transition-opacity duration-(--motion-quick) group-hover/handle:opacity-100 group-focus-visible/handle:opacity-100 group-data-resizing/panel:border-brand-bright group-data-resizing/panel:opacity-100 pointer-coarse:opacity-100"
      >
        <GripVertical size={10} />
      </span>
    </div>
  );
}

/**
 * The visible half of an announcement: a short line that fades by itself.
 * It is also the live region, so a screen reader hears every move, refusal
 * and undo as it happens.
 *
 * It sits on the site's toast layer, under the dialogs: a notice nobody
 * asked for must not cover a dialog somebody opened (it hid the shortcuts'
 * footnote). A phone's sheets are dialogs too, but there they are the
 * editor's panels and the place an add is refused from, so while a sheet is
 * open and no other dialog is, the notice rises above it, as it always has:
 * to the float layer, since the popups and dialogs now share one. That also
 * puts it over a picker's list opened from the sheet, where the list reaches
 * the bottom edge, for the 4.2s it shows; it takes no pointer, so the list
 * still answers under it. The popups' layer would not do: the notice is in
 * the page, and the sheet's portal comes after it, so it would sit under the
 * sheet it has to be read over.
 */
export const NOTICE_LAYER_CLASS =
  "z-(--layer-toast) [body:has([data-studio-sheet]):not(:has([role=dialog]:not([data-studio-sheet])))_&]:z-(--layer-float)";

export function NoticeToast({ notice }: { notice: Notice | null }) {
  const [shown, setShown] = useState<number | null>(null);
  const [seen, setSeen] = useState<number | null>(null);
  if (notice && notice.n !== seen) {
    setSeen(notice.n);
    setShown(notice.n);
  }
  useEffect(() => {
    if (shown === null) return;
    const timer = window.setTimeout(() => setShown(null), 4_200);
    return () => window.clearTimeout(timer);
  }, [shown]);
  const visible = notice !== null && shown === notice.n;
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-3 bottom-3 flex justify-center",
        NOTICE_LAYER_CLASS,
      )}
    >
      <p
        role="status"
        aria-live="polite"
        data-studio-notice
        className={cn(
          "max-w-[min(520px,100%)] rounded-10 border px-3.5 py-2 text-12 font-medium text-pretty shadow-[0_10px_30px_var(--overlay-shadow)] transition-[opacity,translate] duration-(--motion-enter)",
          notice?.tone === "error"
            ? "border-danger/40 bg-overlay text-danger"
            : "border-control bg-overlay text-fg",
          visible ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
        )}
      >
        {/* A new node per notice: the same words twice in a row (two
            refusals, two undos) are heard twice. */}
        {notice && <span key={notice.n}>{notice.text}</span>}
      </p>
    </div>
  );
}

/**
 * The stored draft held something this build cannot draw, so the editor
 * shows it without that part. Nothing is saved until the owner edits; the
 * warning says what an edit will do, and can be set aside.
 */
export function IncompleteNotice({
  lang,
  onDismiss,
}: {
  lang: UiLang;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      data-studio-incomplete
      className="flex flex-none items-start gap-2.5 border-b border-warning/30 bg-warning/10 py-2 pr-1.5 pl-3 text-12 leading-normal text-fg sm:items-center sm:pl-4"
    >
      <TriangleAlert
        size={15}
        aria-hidden
        className="mt-0.5 flex-none text-warning sm:mt-0"
      />
      <p className="min-w-0 flex-1 text-pretty">
        {tri(
          lang,
          "Parte do seu rascunho foi criada por uma versão mais nova do uloggd e não pode ser mostrada aqui. Ela continua salva até você editar: a próxima alteração salva o rascunho sem essa parte.",
          "Part of your draft was made by a newer version of uloggd and cannot be shown here. It stays saved until you edit: the next change saves the draft without that part.",
          "Parte de tu borrador se creó con una versión más nueva de uloggd y no se puede mostrar aquí. Sigue guardada hasta que edites: el próximo cambio guarda el borrador sin esa parte.",
        )}
      </p>
      <IconButton
        label={uiText(lang).close}
        onClick={onDismiss}
        className="size-8"
      >
        <X size={15} aria-hidden />
      </IconButton>
    </div>
  );
}
