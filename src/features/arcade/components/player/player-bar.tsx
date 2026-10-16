"use client";

import { Flag, LockKeyhole, Maximize2, Minimize2, X } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ArcadeIcon } from "../common/arcade-icon";

/** A control in the bar: quiet, 36px, 44px under a coarse pointer. */
const barButtonClass = cn(
  "inline-flex min-h-9 min-w-9 flex-none items-center justify-center gap-1.5 rounded-8 border border-transparent px-2 text-12 font-semibold whitespace-nowrap text-dim",
  "transition-[background-color,border-color,color] duration-(--motion-quick) hover:not-disabled:bg-hover hover:not-disabled:text-fg",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
  "disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 pointer-coarse:min-w-11 md:px-2.5",
);

/** The sentence the bar always carries (`arcade.md` 4.6). */
export function passwordWarning(lang: UiLang) {
  return tri(
    lang,
    "O uloggd nunca pede sua senha dentro de um jogo.",
    "uloggd never asks for your password inside a game.",
    "uloggd nunca te pide la contraseña dentro de un juego.",
  );
}

/**
 * The player bar: what is playing, where it comes from, and the three ways
 * to act on it, above the game and outside its frame.
 *
 * It is drawn in the page's first HTML with nothing it needs scripts for to
 * stay readable, so a game that freezes the page's scripts still sits under
 * it. The game's name is the approved one, and the host is the origin the
 * document was built for, in ASCII, always shown whole (its own line on a
 * phone). The warning about passwords is part of the bar, never something
 * that can be dismissed: beside the name on a wide screen, a second row on a
 * phone or a tablet. While uloggd is asking the player something, the bar
 * takes the accent along its lower edge, the edge the dialog hangs from.
 */
export function PlayerBar({
  ref,
  lang,
  name,
  iconUrl,
  host,
  asking,
  fullscreen,
  canReport,
  closing,
  note,
  noteAction = null,
  onFullscreen,
  onReport,
  onClose,
  children,
}: {
  ref?: Ref<HTMLElement>;
  lang: UiLang;
  name: string | null;
  iconUrl: string | null;
  host: string | null;
  asking: boolean;
  fullscreen: boolean;
  canReport: boolean;
  closing: boolean;
  /** A line under the bar's own, for a request that is waiting. */
  note: string | null;
  /** The button that answers the waiting request, at the line's end. */
  noteAction?: { label: string; onClick: () => void } | null;
  onFullscreen: () => void;
  onReport: () => void;
  onClose: () => void;
  /** The strips that belong to the bar: test mode, the review warning. */
  children?: ReactNode;
}) {
  const t = uiText(lang);
  const warning = passwordWarning(lang);
  const fullscreenLabel = fullscreen
    ? tri(
        lang,
        "Sair da tela cheia",
        "Exit full screen",
        "Salir de pantalla completa",
      )
    : tri(lang, "Tela cheia", "Full screen", "Pantalla completa");
  return (
    <header
      ref={ref}
      className="relative z-10 flex-none"
      data-arcade-bar
      data-asking={asking || undefined}
    >
      <div
        className={cn(
          "border-b-2 transition-[background-color,border-color] duration-(--motion-quick)",
          asking ? "border-brand bg-brand-wash" : "border-line-strong bg-panel",
        )}
      >
        <div className="flex min-h-13 min-w-0 items-center gap-2.5 px-2.5 py-1.5 sm:gap-3 sm:px-4">
          <ArcadeIcon src={iconUrl} size={32} />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <h1
              className="m-0 truncate text-13 leading-tight font-[650] text-fg"
              data-arcade-bar-name
            >
              {name ?? (
                <span className="skeleton-block inline-block h-3.5 w-28 align-middle" />
              )}
            </h1>
            {/* The host is the line a player checks before trusting the
                game, so it is never the part that gets cut. On a phone it
                takes a line of its own under "Jogo da comunidade"; from
                621px the label gives way first. The host is one box, so
                one that fits the line moves whole under "em" rather than
                breaking at its own hyphen; only a host longer than the
                whole line breaks, wherever it has to, never into an
                ellipsis. */}
            <span className="flex min-w-0 flex-col text-11 leading-tight text-muted sm:flex-row sm:gap-1">
              <span className="truncate">
                {tri(
                  lang,
                  "Jogo da comunidade",
                  "Community game",
                  "Juego de la comunidad",
                )}
                {host && (
                  <span className="max-sm:hidden" aria-hidden>
                    {" ·"}
                  </span>
                )}
              </span>
              {host && (
                <span className="min-w-0 wrap-anywhere sm:max-w-full sm:flex-none">
                  {tri(lang, "em ", "on ", "en ")}
                  <span
                    className="inline-block max-w-full font-semibold text-dim"
                    data-arcade-bar-host
                  >
                    {host}
                  </span>
                </span>
              )}
            </span>
          </div>
          <p className="m-0 hidden max-w-[340px] flex-none items-center gap-1.5 text-12 leading-snug font-semibold text-dim lg:flex">
            <LockKeyhole
              size={14}
              aria-hidden
              className="flex-none text-brand-bright"
            />
            {warning}
          </p>
          <div className="flex flex-none items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              className={barButtonClass}
              onClick={onFullscreen}
              aria-label={fullscreenLabel}
              aria-pressed={fullscreen}
              disabled={closing}
              data-ui
            >
              {fullscreen ? (
                <Minimize2 size={16} aria-hidden />
              ) : (
                <Maximize2 size={16} aria-hidden />
              )}
              <span className="hidden md:inline">{fullscreenLabel}</span>
            </button>
            <button
              type="button"
              className={cn(barButtonClass, "hover:not-disabled:text-danger")}
              onClick={onReport}
              aria-label={t.report}
              disabled={!canReport || closing}
              data-ui
            >
              <Flag size={16} aria-hidden />
              <span className="hidden md:inline">{t.report}</span>
            </button>
            <button
              type="button"
              className={cn(
                barButtonClass,
                "border-control bg-raised text-fg hover:not-disabled:border-line-strong",
              )}
              onClick={onClose}
              aria-label={t.close}
              disabled={closing}
              data-ui
            >
              <X size={16} aria-hidden />
              <span className="hidden sm:inline">{t.close}</span>
            </button>
          </div>
        </div>
        <p className="m-0 flex min-w-0 items-center gap-1.5 border-t border-line px-3 py-1.5 text-11 leading-snug font-semibold text-dim sm:px-4 lg:hidden">
          <LockKeyhole
            size={12}
            aria-hidden
            className="flex-none text-brand-bright"
          />
          <span className="min-w-0">{warning}</span>
        </p>
        {note && (
          <div className="flex min-w-0 items-center gap-3 border-t border-brand/30 bg-brand-wash px-3 py-1.5 sm:px-4">
            <p
              className="m-0 min-w-0 flex-1 text-11 leading-snug font-semibold text-brand-bright"
              role="status"
            >
              {note}
            </p>
            {noteAction && (
              <button
                type="button"
                className="inline-flex min-h-8 flex-none items-center justify-center rounded-8 border border-brand bg-brand px-3 text-12 font-semibold text-white transition-colors duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-11"
                onClick={noteAction.onClick}
                data-arcade-bar-answer
                data-ui
              >
                {noteAction.label}
              </button>
            )}
          </div>
        )}
      </div>
      {children}
    </header>
  );
}
