"use client";

import {
  AlertTriangle,
  Check,
  CircleDot,
  Eye,
  ExternalLink,
  LoaderCircle,
  LogIn,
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
import { useState, useSyncExternalStore } from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { DEVICES, type Device } from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { SaveStatus } from "./layout-saver";
import { IconButton } from "./studio-controls";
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

const noSubscription = () => () => undefined;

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
 * saved (the workspace decides), so it is a button rather than a link the
 * unsaved-changes guard would stop. Labelled on a desktop; an icon with its
 * name as a tooltip on smaller screens.
 */
export function ExitEditorButton({
  lang,
  compact,
  leaving,
  onExit,
}: {
  lang: UiLang;
  compact: boolean;
  /** Saving before leaving: the button waits and says so. */
  leaving: boolean;
  onExit: () => void;
}) {
  const label = exitEditorText(lang);
  const icon = leaving ? (
    <LoaderCircle
      size={compact ? 17 : 14}
      aria-hidden
      className="animate-spin"
    />
  ) : (
    <X size={compact ? 18 : 14} aria-hidden />
  );
  const shared = {
    "data-studio-exit": true,
    "aria-busy": leaving || undefined,
    onClick: () => {
      if (!leaving) onExit();
    },
  };
  if (compact)
    return (
      <IconButton label={label} {...shared}>
        {icon}
      </IconButton>
    );
  return (
    <button type="button" data-ui className={barButtonClass} {...shared}>
      {icon}
      {label}
    </button>
  );
}

export function SaveStatusView({
  lang,
  status,
  online,
  differs,
  onResolve,
  loginHref,
}: {
  lang: UiLang;
  status: SaveStatus;
  online: boolean;
  differs: boolean;
  onResolve: () => void;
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
        <Link
          href={loginHref}
          data-ui
          className="flex-none text-11 font-semibold text-brand-bright underline underline-offset-2"
        >
          {tri(lang, "Entrar", "Sign in", "Iniciar sesión")}
        </Link>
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
  zoom,
}: {
  lang: UiLang;
  device: Device;
  onChange: (device: Device) => void;
  zoom: number;
}) {
  return (
    <div className="flex items-center gap-2">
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
      {zoom < 1 && (
        <Tooltip
          label={tri(
            lang,
            "A tela está reduzida para caber o aparelho inteiro",
            "The canvas is zoomed out to fit the whole device",
            "El lienzo está reducido para que quepa el dispositivo entero",
          )}
        >
          <span
            tabIndex={0}
            className="rounded-6 px-1 text-10 font-semibold text-muted tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-brand-bright"
          >
            {Math.round(zoom * 100)}%
          </span>
        </Tooltip>
      )}
    </div>
  );
}

export function StudioMenu({
  lang,
  profileHref,
  canDiscard,
  onDiscard,
  onReset,
  showProfileLink,
}: {
  lang: UiLang;
  profileHref: string;
  canDiscard: boolean;
  onDiscard: () => void;
  onReset: () => void;
  /** Below xl the bar has no room for the link, so it moves in here. */
  showProfileLink: boolean;
}) {
  const label = tri(lang, "Mais opções", "More options", "Más opciones");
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
  const mod = useSyncExternalStore(
    noSubscription,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+"),
    () => "Ctrl+",
  );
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
}: {
  lang: UiLang;
  href: string;
}) {
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener"
      data-ui
      className={barButtonClass}
    >
      <ExternalLink size={14} aria-hidden />
      {uiText(lang).seeProfile}
    </Link>
  );
}
