"use client";

import {
  AlertTriangle,
  Check,
  CircleDot,
  Eye,
  ExternalLink,
  Grid3x3,
  Keyboard,
  LayoutTemplate,
  LoaderCircle,
  LogIn,
  Magnet,
  Monitor,
  MoreHorizontal,
  Redo2,
  RotateCcw,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { DEVICES, type Device } from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { SaveStatus } from "./layout-saver";
import { canvasAidText } from "./studio-chrome-text";
import { IconButton, usePlatformMod } from "./studio-controls";
import { ZOOM_CHOICES, type ZoomChoice } from "./studio-geometry";
import {
  barButtonClass,
  iconButtonClass,
  publishButtonClass,
} from "./studio-ui";
import {
  deviceName,
  exitEditorText,
  publishBlocked,
  spokenStatus,
  statusText,
  type Spoken,
} from "./studio-text";

const DEVICE_ICONS = { mobile: Smartphone, tablet: Tablet, desktop: Monitor };

/**
 * The editor's name at the start of its bar, the only chrome on screen: the
 * uloggd mark, and from xl the title with whose profile this is. Not a link:
 * the way out is the exit beside it, which saves first.
 */
export function StudioTitle({
  lang,
  username,
}: {
  lang: UiLang;
  username: string;
}) {
  return (
    <div className="flex min-w-0 flex-none items-center gap-2.5 sm:pl-1">
      <Image
        className="size-7 flex-none rounded-8 object-cover outline outline-white/10 -outline-offset-1 max-sm:hidden"
        src="/logo-mark.webp"
        alt=""
        width={28}
        height={28}
      />
      <div className="flex min-w-0 flex-col max-xl:sr-only">
        <h1 className="truncate text-13 leading-tight font-semibold text-fg">
          {tri(lang, "Studio do perfil", "Profile Studio", "Studio del perfil")}
        </h1>
        <span className="max-w-40 truncate text-11 leading-tight text-muted">
          @{username}
        </span>
      </div>
    </div>
  );
}

/**
 * Leaves edit mode. It saves first and asks only when something cannot be
 * saved or is not published (the workspace decides), so it is a button
 * rather than a link the unsaved-changes guard would stop. Labelled on a
 * desktop; an icon with its name as a tooltip on smaller screens. Both are
 * drawn and CSS shows one, so the first paint, before the script knows the
 * window, is already the right one.
 */
export function ExitEditorButton({
  lang,
  leaving,
  onExit,
}: {
  lang: UiLang;
  /** Saving before leaving: the button waits and says so. */
  leaving: boolean;
  onExit: () => void;
}) {
  const label = exitEditorText(lang);
  const icon = (size: number) =>
    leaving ? (
      <LoaderCircle size={size} aria-hidden className="animate-spin" />
    ) : (
      <X size={size + 1} aria-hidden />
    );
  const shared = {
    "data-studio-exit": true,
    "aria-busy": leaving || undefined,
    onClick: () => {
      if (!leaving) onExit();
    },
  };
  return (
    <>
      <IconButton label={label} className="lg:hidden" {...shared}>
        {icon(17)}
      </IconButton>
      <button
        type="button"
        data-ui
        className={cn(barButtonClass, "max-lg:hidden")}
        {...shared}
      >
        {icon(13)}
        {label}
      </button>
    </>
  );
}

export function SaveStatusView({
  lang,
  status,
  online,
  differs,
  onResolve,
  onResume,
  loginHref,
}: {
  lang: UiLang;
  status: SaveStatus;
  online: boolean;
  differs: boolean;
  onResolve: () => void;
  /** Tries the save again once the owner signed in in the other tab. */
  onResume: () => void;
  loginHref: string;
}) {
  const text = statusText(lang, status, online);
  // What is said out loud, apart from what is shown (`spokenStatus`).
  const [spoken, setSpoken] = useState<Spoken>(() => ({
    text: "",
    problem: false,
    savedAt:
      (status.state === "saved" && status.at && Date.parse(status.at)) || 0,
    n: 0,
  }));
  const [heard, setHeard] = useState(status);
  if (heard !== status) {
    setHeard(status);
    setSpoken(spokenStatus(spoken, lang, status, online));
  }
  const icon =
    status.state === "saved" ? (
      <Check size={14} aria-hidden className="text-success" />
    ) : status.state === "saving" ? (
      <LoaderCircle size={14} aria-hidden className="animate-spin" />
    ) : status.state === "pending" ? (
      <CircleDot size={14} aria-hidden className="text-muted" />
    ) : status.state === "retrying" ? (
      <WifiOff size={14} aria-hidden className="text-warning" />
    ) : status.state === "denied" ? (
      <LogIn size={14} aria-hidden className="text-warning" />
    ) : (
      <AlertTriangle size={14} aria-hidden className="text-warning" />
    );
  return (
    <div
      className="flex min-w-0 items-center gap-2"
      data-save-state={status.state}
    >
      <span role="status" className="sr-only">
        <span key={spoken.n}>{spoken.text}</span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-11 font-medium text-dim">
        <span className="flex-none">{icon}</span>
        <span className="truncate">{text}</span>
      </span>
      {status.state === "saved" && differs && (
        <span className="hidden flex-none rounded-6 bg-brand-wash px-1.5 py-0.5 text-10 font-semibold text-brand-tonal sm:inline">
          {tri(lang, "Não publicado", "Not published", "Sin publicar")}
        </span>
      )}
      {status.state === "conflict" && (
        <button
          type="button"
          data-ui
          onClick={onResolve}
          className="flex-none cursor-pointer text-11 font-semibold text-brand-bright underline underline-offset-2"
        >
          {tri(lang, "Resolver", "Resolve", "Resolver")}
        </button>
      )}
      {status.state === "denied" && (
        // Signing in here would leave the editor and the edit with it, so it
        // opens in a new tab; coming back to this one tries the save again,
        // and so does the button.
        <>
          <a
            href={loginHref}
            target="_blank"
            rel="noopener"
            data-ui
            aria-label={tri(
              lang,
              "Entrar em uma nova aba",
              "Sign in in a new tab",
              "Iniciar sesión en una pestaña nueva",
            )}
            className="flex-none text-11 font-semibold text-brand-bright underline underline-offset-2"
          >
            {tri(lang, "Entrar", "Sign in", "Iniciar sesión")}
          </a>
          <button
            type="button"
            data-ui
            data-studio-resume
            onClick={onResume}
            className="flex-none cursor-pointer text-11 font-semibold text-brand-bright underline underline-offset-2"
          >
            {tri(lang, "Tentar de novo", "Try again", "Reintentar")}
          </button>
        </>
      )}
    </div>
  );
}

export function PublishButton({
  lang,
  status,
  differs,
  publishing,
  onPublish,
}: {
  lang: UiLang;
  status: SaveStatus;
  differs: boolean;
  publishing: boolean;
  onPublish: () => void;
}) {
  const blocked = publishBlocked(lang, status, differs);
  const published = !differs && status.state === "saved";
  const button = (
    // A disabled button gets no pointer events, so its reason would never
    // show; aria-disabled keeps it hoverable and focusable with the tooltip.
    <button
      type="button"
      data-ui
      data-studio-publish
      aria-disabled={blocked || publishing ? true : undefined}
      onClick={() => {
        if (!blocked && !publishing) onPublish();
      }}
      className={cn(
        publishButtonClass,
        (blocked || publishing) &&
          "cursor-not-allowed bg-raised text-muted hover:bg-raised",
        published && "text-success",
      )}
    >
      {publishing ? (
        <LoaderCircle size={14} aria-hidden className="animate-spin" />
      ) : published ? (
        <Check size={14} aria-hidden />
      ) : (
        <Upload size={14} aria-hidden />
      )}
      {publishing
        ? tri(lang, "Publicando…", "Publishing…", "Publicando…")
        : published
          ? tri(lang, "Publicado", "Published", "Publicado")
          : tri(lang, "Publicar", "Publish", "Publicar")}
    </button>
  );
  return blocked ? <Tooltip label={blocked}>{button}</Tooltip> : button;
}

export function DeviceSwitch({
  lang,
  device,
  onChange,
  frame,
  zoom,
  onZoom,
  className,
}: {
  lang: UiLang;
  device: Device;
  onChange: (device: Device) => void;
  /** The frame's zoom now and at "fit", once the canvas is measured. */
  frame: { zoom: number; fit: number } | null;
  zoom: ZoomChoice;
  onZoom: (zoom: ZoomChoice) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div
        role="group"
        aria-label={tri(lang, "Aparelho", "Device", "Dispositivo")}
        className="flex items-center gap-0.5 rounded-9 border border-line bg-inset p-0.75"
      >
        {DEVICES.map((one) => {
          const Icon = DEVICE_ICONS[one];
          return (
            <IconButton
              key={one}
              label={deviceName(lang, one)}
              aria-pressed={device === one}
              onClick={() => onChange(one)}
              className="size-8 aria-pressed:bg-panel aria-pressed:text-fg aria-pressed:shadow-[0_1px_2px_var(--shadow-soft)]"
            >
              <Icon size={15} aria-hidden />
            </IconButton>
          );
        })}
      </div>
      {frame && (
        <ZoomMenu lang={lang} frame={frame} zoom={zoom} onZoom={onZoom} />
      )}
    </div>
  );
}

function percent(zoom: number) {
  return `${Math.round(zoom * 100)}%`;
}

/** The canvas aids the workspace owns: snapping guides and the grid overlay. */
export type CanvasAidsProps = {
  /** Elements snap to edges and centres, with guide lines; Alt passes them. */
  snapping: boolean;
  onSnappingChange: (snapping: boolean) => void;
  /** A grid drawn over the canvases. */
  grid: boolean;
  onGridChange: (grid: boolean) => void;
};

/**
 * Two toggles in the bar, beside the device switch: the snapping guides and
 * the grid. The caller hides them where the bar has no room (`className`,
 * `max-xl:hidden`); below xl the same two live in the editor's menu
 * (`StudioMenu`, `showAids`).
 */
export function CanvasAids({
  lang,
  snapping,
  onSnappingChange,
  grid,
  onGridChange,
  className,
}: CanvasAidsProps & { lang: UiLang; className?: string }) {
  const text = canvasAidText(lang);
  return (
    <div
      role="group"
      aria-label={text.group}
      data-studio-aids
      className={cn(
        "flex items-center gap-0.5 rounded-9 border border-line bg-inset p-0.75",
        className,
      )}
    >
      <IconButton
        label={text.guides}
        aria-pressed={snapping}
        data-studio-guides
        onClick={() => onSnappingChange(!snapping)}
        className="size-8 aria-pressed:bg-panel aria-pressed:text-fg aria-pressed:shadow-[0_1px_2px_var(--shadow-soft)]"
      >
        <Magnet size={15} aria-hidden />
      </IconButton>
      <IconButton
        label={text.gridLong}
        aria-pressed={grid}
        data-studio-grid
        onClick={() => onGridChange(!grid)}
        className="size-8 aria-pressed:bg-panel aria-pressed:text-fg aria-pressed:shadow-[0_1px_2px_var(--shadow-soft)]"
      >
        <Grid3x3 size={15} aria-hidden />
      </IconButton>
    </div>
  );
}

/**
 * The canvas's zoom: fitted to the room (the default, never above 100%) or
 * a fixed size, where the canvas scrolls sideways when the frame is wider
 * than its room. Ctrl with plus or minus stays the browser's own zoom.
 */
function ZoomMenu({
  lang,
  frame,
  zoom,
  onZoom,
}: {
  lang: UiLang;
  frame: { zoom: number; fit: number };
  zoom: ZoomChoice;
  onZoom: (zoom: ZoomChoice) => void;
}) {
  const now = percent(frame.zoom);
  const label =
    zoom === "fit"
      ? tri(
          lang,
          `Tela em ${now}, ajustada ao espaço. Mudar o zoom`,
          `Canvas at ${now}, fitted to the space. Change the zoom`,
          `Lienzo al ${now}, ajustado al espacio. Cambiar el zoom`,
        )
      : tri(
          lang,
          `Tela em ${now}. Mudar o zoom`,
          `Canvas at ${now}. Change the zoom`,
          `Lienzo al ${now}. Cambiar el zoom`,
        );
  return (
    <DropdownMenu.Root>
      <Tooltip label={tri(lang, "Zoom", "Zoom", "Zoom")}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            data-ui
            data-motion="none"
            data-studio-zoom
            aria-label={label}
            className="inline-flex min-h-8 min-w-12 cursor-pointer items-center justify-center rounded-8 px-1.5 text-11 font-semibold text-dim tabular-nums transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-popup-open:bg-hover"
          >
            {now}
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="w-56">
          <DropdownMenu.RadioGroup
            value={String(zoom)}
            onValueChange={(value: string) =>
              onZoom(ZOOM_CHOICES.find((one) => String(one) === value) ?? "fit")
            }
          >
            {ZOOM_CHOICES.map((one) => (
              <DropdownMenu.RadioItem
                key={String(one)}
                value={String(one)}
                closeOnClick
              >
                <span className="min-w-0 flex-1 truncate">
                  {one === "fit"
                    ? tri(
                        lang,
                        "Ajustar à tela",
                        "Fit to screen",
                        "Ajustar a la pantalla",
                      )
                    : percent(one)}
                </span>
                {one === "fit" && (
                  <span className="text-10 text-muted tabular-nums">
                    {percent(frame.fit)}
                  </span>
                )}
                <Check
                  size={14}
                  aria-hidden
                  className={cn(
                    "flex-none text-brand-bright",
                    zoom !== one && "invisible",
                  )}
                />
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function StudioMenu({
  lang,
  profileHref,
  canDiscard,
  onDiscard,
  onReset,
  onTemplates,
  onShortcuts,
  showProfileLink,
  aids,
  showAids,
}: {
  lang: UiLang;
  profileHref: string;
  canDiscard: boolean;
  onDiscard: () => void;
  onReset: () => void;
  onTemplates: () => void;
  onShortcuts: () => void;
  /** Below xl the bar has no room for the link, so it moves in here. */
  showProfileLink: boolean;
  /** The canvas aids, for the window sizes where the bar has no room for them. */
  aids?: CanvasAidsProps;
  /** Where the bar has no room for the aids (below xl), they are rows in here. */
  showAids?: boolean;
}) {
  const label = tri(lang, "Mais opções", "More options", "Más opciones");
  const aidText = canvasAidText(lang);
  return (
    <DropdownMenu.Root>
      <Tooltip label={label}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            data-ui
            data-motion="none"
            aria-label={label}
            className={cn(iconButtonClass, "data-popup-open:bg-hover")}
          >
            <MoreHorizontal size={17} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="w-64">
          {showProfileLink && (
            <>
              <DropdownMenu.Item asChild>
                <Link href={profileHref} target="_blank" rel="noopener">
                  <ExternalLink size={15} aria-hidden />
                  {uiText(lang).seeProfile}
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Separator />
            </>
          )}
          {aids && showAids && (
            <>
              <DropdownMenu.CheckboxItem
                checked={aids.snapping}
                onCheckedChange={aids.onSnappingChange}
                closeOnClick={false}
              >
                <Magnet size={15} aria-hidden />
                <span className="min-w-0 flex-1">{aidText.guidesShort}</span>
                <DropdownMenu.ItemIndicator className="ml-auto flex">
                  <Check size={14} aria-hidden className="text-brand-bright" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.CheckboxItem
                checked={aids.grid}
                onCheckedChange={aids.onGridChange}
                closeOnClick={false}
              >
                <Grid3x3 size={15} aria-hidden />
                <span className="min-w-0 flex-1">{aidText.grid}</span>
                <DropdownMenu.ItemIndicator className="ml-auto flex">
                  <Check size={14} aria-hidden className="text-brand-bright" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.Separator />
            </>
          )}
          <DropdownMenu.Item onSelect={onTemplates}>
            <LayoutTemplate size={15} aria-hidden />
            {tri(
              lang,
              "Modelos de layout",
              "Layout templates",
              "Plantillas de diseño",
            )}
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={onShortcuts}>
            <Keyboard size={15} aria-hidden />
            <span className="min-w-0 flex-1">
              {tri(
                lang,
                "Atalhos do teclado",
                "Keyboard shortcuts",
                "Atajos de teclado",
              )}
            </span>
            <kbd className="flex-none font-[inherit] text-10 text-muted">?</kbd>
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Item disabled={!canDiscard} onSelect={onDiscard}>
            <RotateCcw size={15} aria-hidden />
            {tri(
              lang,
              "Descartar rascunho",
              "Discard draft",
              "Descartar borrador",
            )}
          </DropdownMenu.Item>
          <DropdownMenu.Item tone="danger" onSelect={onReset}>
            <Trash2 size={15} aria-hidden />
            {tri(
              lang,
              "Restaurar layout padrão",
              "Reset to default",
              "Restablecer diseño predeterminado",
            )}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function UndoRedo({
  lang,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  className,
}: {
  lang: UiLang;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  className?: string;
}) {
  // The shortcut as this keyboard writes it.
  const mod = usePlatformMod();
  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      <IconButton
        label={tri(
          lang,
          `Desfazer (${mod}Z)`,
          `Undo (${mod}Z)`,
          `Deshacer (${mod}Z)`,
        )}
        disabled={!canUndo}
        onClick={onUndo}
      >
        <Undo2 size={16} aria-hidden />
      </IconButton>
      <IconButton
        label={tri(
          lang,
          `Refazer (${mod}Shift+Z)`,
          `Redo (${mod}Shift+Z)`,
          `Rehacer (${mod}Shift+Z)`,
        )}
        disabled={!canRedo}
        onClick={onRedo}
      >
        <Redo2 size={16} aria-hidden />
      </IconButton>
    </div>
  );
}

export function PreviewToggle({
  lang,
  preview,
  onChange,
}: {
  lang: UiLang;
  preview: boolean;
  onChange: (preview: boolean) => void;
}) {
  return (
    <button
      type="button"
      data-ui
      data-studio-preview
      aria-pressed={preview}
      onClick={() => onChange(!preview)}
      className={barButtonClass}
    >
      <Eye size={14} aria-hidden />
      {tri(lang, "Pré-visualizar", "Preview", "Vista previa")}
    </button>
  );
}

export function ViewProfileLink({
  lang,
  href,
  className,
}: {
  lang: UiLang;
  href: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener"
      data-ui
      className={cn(barButtonClass, className)}
    >
      <ExternalLink size={14} aria-hidden />
      {uiText(lang).seeProfile}
    </Link>
  );
}
