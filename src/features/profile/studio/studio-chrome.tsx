"use client";

import {
  Eye,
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
import { IconButton } from "./studio-controls";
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
    <nav
      aria-label={tri(lang, "Ferramentas", "Tools", "Herramientas")}
      className={cn(
        "grid flex-none grid-cols-6 border-t border-line bg-panel px-1 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))]",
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
      className="flex min-h-13 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-8 px-0.5 text-10 font-semibold text-dim transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright"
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

const PANEL_WIDTH = {
  insert: { open: "w-68", auto: "xl:w-68" },
  properties: { open: "w-76 xl:w-80", auto: "xl:w-80" },
} as const;

/**
 * A side panel of the desktop editor: its content when open, a slim rail of
 * labelled buttons that open it when folded. Below lg the panels are sheets,
 * so the aside is not drawn there (and hidden by CSS on the first paint).
 */
export function SidePanel({
  side,
  state,
  label,
  rail,
  children,
}: {
  side: "insert" | "properties";
  state: PanelState;
  label: string;
  rail: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      data-studio-panel={side}
      data-state={state}
      data-studio-properties={side === "properties" || undefined}
      className={cn(
        "flex min-h-0 flex-none flex-col border-line bg-panel max-lg:hidden",
        side === "insert" ? "border-r" : "border-l",
        state === "open"
          ? PANEL_WIDTH[side].open
          : state === "closed"
            ? "w-12"
            : cn("w-12", PANEL_WIDTH[side].auto),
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
    </aside>
  );
}

/**
 * The visible half of an announcement: a short line that fades by itself.
 * It is also the live region, so a screen reader hears every move, refusal
 * and undo as it happens.
 */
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
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-(--layer-popover) flex justify-center">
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
