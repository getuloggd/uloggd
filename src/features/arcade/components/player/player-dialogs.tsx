"use client";

import {
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  consoleFieldClass,
  consoleLabelClass,
} from "@/features/moderation/components/console-classes";
import {
  arcadeConsentText,
  arcadeNicknameWarning,
  arcadeNoticeText,
} from "@/features/arcade/consent";
import {
  NICKNAME_MAX,
  nicknameAllowed,
  type LaunchResponse,
} from "@/features/arcade/contracts";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  hostDialogBackdropClass,
  hostDialogPopupClass,
  useArmedAction,
} from "../common/host-dialog";
import {
  ARCADE_EXTERNAL_REL,
  arcadeAsciiHost,
  arcadeExternalLink,
} from "../common/urls";

/**
 * The frame every host dialog shares: hung from the player bar, Cancelar
 * focused first, the action held back for a second after it opens and after
 * every focus or visibility change, buttons in a bar at the foot that stays
 * in view while the text above it scrolls. There is no
 * close button in the corner: Cancelar is the way out, and Escape answers it.
 * Each dialog gives its text as the `Dialog.Description`, so a screen reader
 * reads it with the title when focus lands on Cancelar.
 */
function HostDialog({
  open,
  container,
  icon,
  title,
  children,
  action,
  pending,
  error,
  onAction,
  onCancel,
  lang,
}: {
  open: boolean;
  container: HTMLElement | null;
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action: string;
  pending: boolean;
  error: string | null;
  onAction: () => void;
  onCancel: () => void;
  lang: UiLang;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const armed = useArmedAction(open);
  return (
    <Dialog.Root
      open={open}
      // Outside presses fall on the dimmed game; only Cancelar or Escape
      // answer the question.
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next && !pending) onCancel();
      }}
    >
      <Dialog.Portal container={container ?? undefined}>
        <Dialog.Overlay className={hostDialogBackdropClass()} />
        <Dialog.Content
          // The title and the buttons stay in view and only the text between
          // them scrolls. With the whole popup scrolling, focusing Cancelar
          // at its foot opened it scrolled to the end on a short phone, the
          // title and the first lines of the text hidden above.
          className={hostDialogPopupClass("overflow-hidden")}
          initialFocus={() => {
            const button = cancel.current;
            if (!button) return true;
            button.focus({ preventScroll: true });
            return false;
          }}
          data-arcade-host-dialog
        >
          <header className={dialogHeaderClass}>
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={dialogMarkClass({ className: "size-10 rounded-10" })}
                aria-hidden
              >
                {icon}
              </span>
              <Dialog.Title className={cn(dialogTitleClass, "wrap-anywhere")}>
                {title}
              </Dialog.Title>
            </div>
          </header>
          {/* 4px of room around the text, so a focused field's outline is
              not cut by the scroll box's edge. */}
          <div className="-m-1 min-h-0 overflow-y-auto overscroll-contain p-1">
            {children}
          </div>
          {error && (
            <p
              className="m-0 rounded-9 border border-danger/30 bg-danger/10 px-3 py-2.5 text-11 leading-normal text-danger"
              role="alert"
            >
              {error}
            </p>
          )}
          <footer
            className={cn(dialogFooterClass, "border-t border-line pt-4")}
          >
            <button
              ref={cancel}
              type="button"
              className={dialogActionClass()}
              onClick={onCancel}
              disabled={pending}
              data-ui
            >
              {uiText(lang).cancel}
            </button>
            <button
              type="button"
              className={dialogActionClass({ tone: "primary" })}
              onClick={() => {
                if (armed && !pending) onAction();
              }}
              disabled={pending}
              aria-disabled={!armed || undefined}
              data-ui
            >
              {pending && (
                <LoaderCircle className="spin" size={15} aria-hidden />
              )}
              {action}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PrivacyLink({
  launch,
  lang,
}: {
  launch: LaunchResponse;
  lang: UiLang;
}) {
  const link = arcadeExternalLink(launch.controller.privacy_url);
  if (!link) return null;
  return (
    <a
      href={link.href}
      target="_blank"
      rel={ARCADE_EXTERNAL_REL}
      className="inline-flex min-w-0 items-center gap-1.5 self-start text-12 font-semibold text-brand-bright underline decoration-(--underline-quiet) underline-offset-3 hover:decoration-current"
      data-ui
    >
      <span className="min-w-0 wrap-anywhere">
        {tri(
          lang,
          `Política de privacidade de ${launch.controller.name}`,
          `${launch.controller.name}'s privacy policy`,
          `Política de privacidad de ${launch.controller.name}`,
        )}
        <span className="font-normal text-muted"> ({link.host})</span>
      </span>
      <ExternalLink size={13} aria-hidden className="flex-none" />
    </a>
  );
}

/**
 * Before the first mount of a game, and again whenever its origin changes:
 * where the game runs and who receives what (`arcade.md` 4.6).
 */
export function NoticeDialog({
  open,
  container,
  launch,
  lang,
  pending,
  error,
  onPlay,
  onCancel,
}: {
  open: boolean;
  container: HTMLElement | null;
  launch: LaunchResponse | null;
  lang: UiLang;
  pending: boolean;
  error: string | null;
  onPlay: () => void;
  onCancel: () => void;
}) {
  return (
    <HostDialog
      open={open && launch !== null}
      container={container}
      icon={<ShieldCheck size={18} />}
      title={tri(lang, "Antes de jogar", "Before you play", "Antes de jugar")}
      action={tri(lang, "Jogar", "Play", "Jugar")}
      pending={pending}
      error={error}
      onAction={onPlay}
      onCancel={onCancel}
      lang={lang}
    >
      {launch && (
        <div className="flex flex-col gap-3">
          <Dialog.Description
            className={cn(dialogDescriptionClass, "mt-0 text-13 text-fg")}
          >
            {arcadeNoticeText(lang, {
              host: arcadeAsciiHost(launch.game.host),
              controller_name: launch.controller.name,
              controller_country: launch.controller.country,
            })}
          </Dialog.Description>
          <PrivacyLink launch={launch} lang={lang} />
        </div>
      )}
    </HostDialog>
  );
}

/**
 * The `authorize` request: the game asks to know who the player is. The
 * consent text is exactly what the consent route renders and hashes
 * (`consent.ts`), so what the player read is what the grant proves.
 */
export function ConsentDialog({
  open,
  container,
  launch,
  lang,
  displayName,
  pending,
  error,
  onAllow,
  onCancel,
}: {
  open: boolean;
  container: HTMLElement | null;
  launch: LaunchResponse | null;
  lang: UiLang;
  /** The account's public name, offered as an explicit choice. */
  displayName: string | null;
  pending: boolean;
  error: string | null;
  onAllow: (nickname: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const suggested = launch?.grant?.nickname ?? launch?.suggested_nickname ?? "";
  const [nickname, setNickname] = useState(suggested);
  const [tried, setTried] = useState(false);
  // Prefilled afresh each time it opens, with the generated name: the
  // display name is only ever used when it is chosen.
  const [openSeen, setOpenSeen] = useState(open);
  if (open !== openSeen) {
    setOpenSeen(open);
    if (open) {
      setNickname(suggested);
      setTried(false);
    }
  }
  const valid = nicknameAllowed(nickname);
  const shownName = displayName?.trim() ?? "";

  return (
    <HostDialog
      open={open && launch !== null}
      container={container}
      icon={<UserRound size={18} />}
      title={
        launch
          ? tri(
              lang,
              `${launch.game.name} quer saber quem você é`,
              `${launch.game.name} wants to know who you are`,
              `${launch.game.name} quiere saber quién eres`,
            )
          : ""
      }
      action={tri(lang, "Permitir", "Allow", "Permitir")}
      pending={pending}
      error={error}
      onAction={() => {
        setTried(true);
        if (valid) onAllow(nickname);
      }}
      onCancel={onCancel}
      lang={lang}
    >
      {launch && (
        <div className="flex flex-col gap-4">
          <Dialog.Description
            className={cn(dialogDescriptionClass, "mt-0 text-13 text-fg")}
          >
            {arcadeConsentText(lang, {
              game_name: launch.game.name,
              controller_name: launch.controller.name,
              controller_country: launch.controller.country,
              mode: launch.mode,
            })}
          </Dialog.Description>
          <label className={consoleLabelClass} htmlFor={`${id}-nickname`}>
            <span>
              {tri(
                lang,
                "Seu apelido neste jogo",
                "Your nickname in this game",
                "Tu apodo en este juego",
              )}
            </span>
            <input
              id={`${id}-nickname`}
              className={consoleFieldClass}
              value={nickname}
              maxLength={NICKNAME_MAX * 2}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={tried && !valid ? true : undefined}
              aria-describedby={`${id}-nickname-hint`}
              onChange={(event) => setNickname(event.target.value)}
              disabled={pending}
              data-ui
            />
            <span
              id={`${id}-nickname-hint`}
              className={cn(
                "text-11 font-normal",
                tried && !valid ? "text-danger" : "text-muted",
              )}
            >
              {tri(
                lang,
                "De 2 a 32 caracteres, sem espaço no começo ou no fim nem caracteres invisíveis. Dá para trocar depois em Configurações > Arcade.",
                "2 to 32 characters, with no space at the start or end and no invisible characters. You can change it later in Settings > Arcade.",
                "De 2 a 32 caracteres, sin espacios al principio ni al final ni caracteres invisibles. Puedes cambiarlo después en Ajustes > Arcade.",
              )}
            </span>
          </label>
          {shownName && (
            <div className="flex flex-col items-start gap-1.5">
              <button
                type="button"
                className={dialogActionClass({ className: "min-h-10 text-12" })}
                onClick={() => setNickname(shownName)}
                disabled={pending}
                data-ui
              >
                <UserRound size={14} aria-hidden />
                {tri(
                  lang,
                  "Usar meu nome de exibição",
                  "Use my display name",
                  "Usar mi nombre visible",
                )}
              </button>
              <span className="text-11 leading-normal text-warning">
                {arcadeNicknameWarning(lang)}
              </span>
            </div>
          )}
          <PrivacyLink launch={launch} lang={lang} />
        </div>
      )}
    </HostDialog>
  );
}
