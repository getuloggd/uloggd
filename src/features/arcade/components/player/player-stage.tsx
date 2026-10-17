"use client";

import {
  ArrowLeftRight,
  CirclePause,
  CloudOff,
  Gamepad2,
  LoaderCircle,
  Play,
  RotateCcw,
  ShieldAlert,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { LaunchKind } from "@/features/arcade/contracts";
import { arcadeRefusalMessage } from "@/features/arcade/refusal-messages";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * Why an owner's development URL has no policy on its player page, as the
 * page read it from the owner-only route: none saved, saved but expired, or
 * what blocks it, in the refusal vocabulary. Null when the read said nothing
 * more, and the cover says it in general words.
 */
export type OverrideUnpinned =
  { why: "none" } | { why: "expired" } | { why: "refused"; reason: string };

/** What covers the game, or nothing once it has answered and is talking. */
export type PlayerCover =
  | { at: "check" }
  | { at: "unpinned" }
  | { at: "idle" }
  | { at: "launching" }
  | { at: "refused"; message: string; retry: boolean }
  | { at: "notice" }
  | { at: "declined" }
  | { at: "connecting" }
  | { at: "ready" }
  | { at: "silent" }
  | {
      at: "ended";
      why:
        | "navigated"
        | "closed"
        | "failed"
        | "hidden"
        | "lost"
        | "killed"
        | "revoked"
        | "origin"
        | "account";
    };

const primaryClass = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 border border-brand bg-brand px-5 text-13 font-semibold text-white",
  "transition-[background-color,scale] duration-(--motion-quick) hover:not-disabled:bg-brand-bright active:not-disabled:scale-[0.98]",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50",
);
const secondaryClass = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 border border-control bg-raised px-4 text-13 font-semibold text-fg",
  "transition-[background-color,border-color,scale] duration-(--motion-quick) hover:not-disabled:border-line-strong hover:not-disabled:bg-hover active:not-disabled:scale-[0.98]",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);

function Cover({
  icon: Icon,
  busy = false,
  tone = "default",
  title,
  children,
  actions,
}: {
  icon: LucideIcon;
  busy?: boolean;
  tone?: "default" | "danger";
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      className="absolute inset-0 z-[1] grid place-items-center overflow-y-auto bg-page px-5 py-8"
      data-arcade-cover
    >
      <div
        className="flex w-full max-w-[420px] flex-col items-center gap-3 text-center"
        role="status"
        aria-live="polite"
      >
        <span
          className={cn(
            "grid size-14 place-items-center rounded-16 border",
            tone === "danger"
              ? "border-danger/30 bg-danger/10 text-danger"
              : "border-brand/25 bg-brand-wash text-brand-bright",
          )}
          aria-hidden
        >
          <Icon size={26} className={busy ? "spin" : undefined} />
        </span>
        <h2 className="m-0 text-18 font-[680] tracking-[-0.02em] text-balance text-fg sm:text-20">
          {title}
        </h2>
        {children && (
          <p className="m-0 text-13 leading-relaxed text-pretty text-dim">
            {children}
          </p>
        )}
        {actions && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The cover over the game (`arcade.md` 4.4): opaque, so nothing the frame
 * draws is seen until its origin has finished the handshake, and again
 * whenever it goes quiet for two seconds. Every state says what happened in
 * uloggd's own words, never the game's, and offers the one useful thing to
 * do next. Fechar is always in the bar above.
 */
export function PlayerStageCover({
  cover,
  kind,
  lang,
  name,
  host,
  unpinned = null,
  onPlay,
  onClose,
  onReload,
}: {
  cover: PlayerCover;
  /** Whose play this is: what a missing policy means depends on it. */
  kind: LaunchKind;
  lang: UiLang;
  name: string | null;
  host: string | null;
  /** For a development URL, why its page has no policy. */
  unpinned?: OverrideUnpinned | null;
  onPlay: () => void;
  onClose: () => void;
  onReload: () => void;
}) {
  const t = uiText(lang);
  const play = (label: string) => (
    <button type="button" className={primaryClass} onClick={onPlay} data-ui>
      <Play size={16} aria-hidden />
      {label}
    </button>
  );
  const again = play(
    tri(lang, "Jogar de novo", "Play again", "Jugar de nuevo"),
  );
  const close = (
    <button type="button" className={secondaryClass} onClick={onClose} data-ui>
      <X size={16} aria-hidden />
      {t.close}
    </button>
  );
  const loading = (
    <Cover
      icon={LoaderCircle}
      busy
      title={
        name
          ? tri(lang, `Abrindo ${name}`, `Opening ${name}`, `Abriendo ${name}`)
          : tri(lang, "Abrindo o jogo", "Opening the game", "Abriendo el juego")
      }
    >
      {host &&
        tri(
          lang,
          `Conectando a ${host}.`,
          `Connecting to ${host}.`,
          `Conectando con ${host}.`,
        )}
    </Cover>
  );

  switch (cover.at) {
    case "ready":
      return null;
    case "check":
    case "launching":
    case "connecting":
      return loading;
    case "notice":
      // The notice hangs from the bar; the game is not loaded behind it.
      return (
        <Cover
          icon={Gamepad2}
          title={
            name ??
            tri(lang, "Jogo do Arcade", "Arcade game", "Juego de Arcade")
          }
        />
      );
    case "idle":
      return (
        <Cover
          icon={Gamepad2}
          title={
            name ??
            tri(lang, "Jogo do Arcade", "Arcade game", "Juego de Arcade")
          }
          actions={play(tri(lang, "Jogar", "Play", "Jugar"))}
        >
          {host
            ? tri(
                lang,
                `Este jogo roda no site do desenvolvedor, em ${host}, dentro desta página.`,
                `This game runs on the developer's site, ${host}, inside this page.`,
                `Este juego funciona en el sitio del desarrollador, ${host}, dentro de esta página.`,
              )
            : null}
        </Cover>
      );
    case "declined":
      return (
        <Cover
          icon={Gamepad2}
          title={tri(
            lang,
            "O jogo não foi aberto",
            "The game was not opened",
            "El juego no se abrió",
          )}
          actions={play(tri(lang, "Jogar", "Play", "Jugar"))}
        >
          {tri(
            lang,
            "Ele só carrega depois que você lê o aviso e escolhe Jogar.",
            "It only loads after you read the notice and choose Play.",
            "Solo se carga después de que leas el aviso y elijas Jugar.",
          )}
        </Cover>
      );
    case "unpinned":
      // A development URL's page read why itself (none saved, expired, or
      // what blocks it), so it says that rather than what a test needs.
      if (kind === "override")
        return unpinned?.why === "none" ? (
          <Cover
            icon={CloudOff}
            title={tri(
              lang,
              "Nenhuma URL de desenvolvimento ativa",
              "No active development URL",
              "Ninguna URL de desarrollo activa",
            )}
            actions={close}
          >
            {tri(
              lang,
              "Defina uma no portal e abra de novo.",
              "Set one in the portal and open it again.",
              "Define una en el portal y ábrela de nuevo.",
            )}
          </Cover>
        ) : unpinned?.why === "expired" ? (
          <Cover
            icon={CloudOff}
            title={tri(
              lang,
              "A URL de desenvolvimento expirou",
              "The development URL expired",
              "La URL de desarrollo caducó",
            )}
            actions={close}
          >
            {tri(
              lang,
              "Ela vale por 24 horas. Salve de novo no portal para renovar.",
              "It lasts 24 hours. Save it again in the portal to renew it.",
              "Dura 24 horas. Guárdala de nuevo en el portal para renovarla.",
            )}
          </Cover>
        ) : (
          <Cover
            icon={CloudOff}
            title={tri(
              lang,
              "A URL de desenvolvimento não pode ser aberta agora",
              "The development URL cannot be opened right now",
              "La URL de desarrollo no se puede abrir ahora",
            )}
            actions={close}
          >
            {unpinned?.why === "refused"
              ? arcadeRefusalMessage(unpinned.reason, lang)
              : tri(
                  lang,
                  "O uloggd não conseguiu preparar esta página para a URL de desenvolvimento. Confira no portal se ela continua ativa e abra de novo.",
                  "uloggd could not prepare this page for the development URL. Check in the portal that it is still active and open it again.",
                  "uloggd no pudo preparar esta página para la URL de desarrollo. Comprueba en el portal que siga activa y ábrela de nuevo.",
                )}
          </Cover>
        );
      // No policy was built for this document. For a test or a review that
      // is almost always the owner's check or the reviewer's claim, which
      // the launch never gets to name, so each kind says what it needs.
      return kind === "test" ? (
        <Cover
          icon={CloudOff}
          title={tri(
            lang,
            "Este teste não pode ser aberto agora",
            "This test cannot be opened right now",
            "Esta prueba no se puede abrir ahora",
          )}
          actions={close}
        >
          {tri(
            lang,
            "Um teste precisa de uma verificação de URL aprovada nas últimas 24 horas e de uma sessão com a verificação em duas etapas confirmada. Rode Verificar URL no portal e abra o teste de novo.",
            "A test needs a URL check that passed in the last 24 hours and a session that has confirmed two-factor authentication. Run Check URL in the portal and open the test again.",
            "Una prueba necesita una verificación de URL aprobada en las últimas 24 horas y una sesión con la verificación en dos pasos confirmada. Ejecuta Verificar URL en el portal y abre la prueba de nuevo.",
          )}
        </Cover>
      ) : kind === "review" ? (
        <Cover
          icon={CloudOff}
          title={tri(
            lang,
            "Esta revisão não pode ser aberta agora",
            "This review cannot be opened right now",
            "Esta revisión no se puede abrir ahora",
          )}
          actions={close}
        >
          {tri(
            lang,
            "A revisão precisa estar assumida por você, numa sessão com a verificação em duas etapas confirmada. Assuma a revisão de novo no console e abra o jogo por lá.",
            "The review must be claimed by you, in a session that has confirmed two-factor authentication. Claim the review again in the console and open the game from there.",
            "La revisión debe estar asumida por ti, en una sesión con la verificación en dos pasos confirmada. Asume la revisión de nuevo en la consola y abre el juego desde allí.",
          )}
        </Cover>
      ) : (
        <Cover
          icon={CloudOff}
          title={tri(
            lang,
            "Este jogo não pode ser aberto agora",
            "This game cannot be opened right now",
            "Este juego no se puede abrir ahora",
          )}
          actions={close}
        >
          {tri(
            lang,
            "O uloggd não conseguiu preparar esta página para o jogo. Ele pode ter saído do ar, ou o endereço dele mudou. Tente de novo mais tarde.",
            "uloggd could not prepare this page for the game. It may have been taken down, or its address changed. Try again later.",
            "uloggd no pudo preparar esta página para el juego. Puede que lo hayan retirado o que su dirección haya cambiado. Inténtalo más tarde.",
          )}
        </Cover>
      );
    case "refused":
      return (
        <Cover
          icon={ShieldAlert}
          tone="danger"
          title={tri(
            lang,
            "Não deu para abrir o jogo",
            "The game could not be opened",
            "No se pudo abrir el juego",
          )}
          actions={
            <>
              {cover.retry &&
                play(
                  tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo"),
                )}
              {close}
            </>
          }
        >
          {cover.message}
        </Cover>
      );
    case "silent":
      return (
        <Cover
          icon={CirclePause}
          title={tri(
            lang,
            "O jogo não está respondendo",
            "The game is not responding",
            "El juego no responde",
          )}
          actions={again}
        >
          {tri(
            lang,
            "Ele aparece de novo assim que voltar a responder.",
            "It shows again as soon as it answers.",
            "Vuelve a aparecer en cuanto responda.",
          )}
        </Cover>
      );
    case "ended":
      switch (cover.why) {
        case "navigated":
          return (
            <Cover
              icon={RotateCcw}
              title={tri(
                lang,
                "O jogo foi reiniciado",
                "The game was restarted",
                "El juego se reinició",
              )}
              actions={again}
            >
              {tri(
                lang,
                "O jogo saiu da página que o uloggd abriu. Por segurança, ele precisa ser aberto de novo.",
                "The game left the page uloggd opened. For your safety, it has to be opened again.",
                "El juego salió de la página que abrió uloggd. Por seguridad, hay que abrirlo de nuevo.",
              )}
            </Cover>
          );
        case "failed":
          return (
            <Cover
              icon={CloudOff}
              title={tri(
                lang,
                "O jogo não carregou",
                "The game did not load",
                "El juego no se cargó",
              )}
              actions={
                <>
                  {again}
                  {close}
                </>
              }
            >
              {tri(
                lang,
                "O site do desenvolvedor não respondeu como o uloggd espera.",
                "The developer's site did not answer the way uloggd expects.",
                "El sitio del desarrollador no respondió como uloggd espera.",
              )}
              {/* A development URL is a server the owner runs, so the two
                  usual causes are named. */}
              {kind === "override" &&
                ` ${tri(
                  lang,
                  "Confira se o servidor está rodando e se permite o uloggd.com em frame-ancestors.",
                  "Check that the server is running and allows uloggd.com in frame-ancestors.",
                  "Comprueba que el servidor esté en marcha y permita uloggd.com en frame-ancestors.",
                )}`}
            </Cover>
          );
        case "hidden":
          return (
            <Cover
              icon={CirclePause}
              title={tri(
                lang,
                "O jogo foi fechado",
                "The game was closed",
                "El juego se cerró",
              )}
              actions={again}
            >
              {tri(
                lang,
                "A aba ficou em segundo plano por muito tempo, e o uloggd fechou o jogo para ele não continuar rodando escondido.",
                "The tab stayed in the background for too long, and uloggd closed the game so it would not keep running unseen.",
                "La pestaña estuvo en segundo plano demasiado tiempo, y uloggd cerró el juego para que no siguiera funcionando oculto.",
              )}
            </Cover>
          );
        case "lost":
          return (
            <Cover
              icon={WifiOff}
              title={tri(
                lang,
                "A conexão com o uloggd caiu",
                "The connection to uloggd dropped",
                "Se perdió la conexión con uloggd",
              )}
              actions={again}
            >
              {tri(
                lang,
                "O uloggd ficou mais de 2 minutos sem resposta e fechou o jogo.",
                "uloggd went more than 2 minutes without an answer and closed the game.",
                "uloggd pasó más de 2 minutos sin respuesta y cerró el juego.",
              )}
            </Cover>
          );
        case "killed":
          // CLOSE 4010 is a suspended game, but also a suspended player, a
          // play that ended or a reviewer's claim that lapsed: the cover
          // says what happened, never which of them it was.
          return (
            <Cover
              icon={ShieldAlert}
              title={tri(
                lang,
                "O jogo foi encerrado",
                "The game was ended",
                "El juego fue cerrado",
              )}
              actions={close}
            >
              {tri(
                lang,
                "O uloggd encerrou esta partida, e o jogo não pode continuar agora.",
                "uloggd ended this play, and the game cannot continue right now.",
                "uloggd terminó esta partida, y el juego no puede continuar ahora.",
              )}
            </Cover>
          );
        case "revoked":
          return (
            <Cover
              icon={ShieldAlert}
              title={tri(
                lang,
                "Você revogou a permissão deste jogo",
                "You revoked this game's permission",
                "Revocaste el permiso de este juego",
              )}
              actions={again}
            >
              {tri(
                lang,
                "O jogo foi fechado. Ao jogar de novo, ele pode pedir a permissão outra vez.",
                "The game was closed. If you play again, it may ask for the permission again.",
                "El juego se cerró. Si juegas de nuevo, puede volver a pedir el permiso.",
              )}
            </Cover>
          );
        case "origin":
          return (
            <Cover
              icon={RotateCcw}
              title={tri(
                lang,
                "O endereço do jogo mudou",
                "The game's address changed",
                "La dirección del juego cambió",
              )}
              actions={
                <button
                  type="button"
                  className={primaryClass}
                  onClick={onReload}
                  data-ui
                >
                  <RotateCcw size={16} aria-hidden />
                  {tri(lang, "Recarregar", "Reload", "Recargar")}
                </button>
              }
            >
              {tri(
                lang,
                "Uma versão nova do jogo entrou no ar enquanto esta página abria. Recarregue em instantes para jogar a versão atual.",
                "A new version of the game went live while this page was opening. Reload in a moment to play the current one.",
                "Una versión nueva del juego se publicó mientras esta página se abría. Recarga en un momento para jugar la versión actual.",
              )}
            </Cover>
          );
        case "account":
          // Another tab made another account the browser's active one: the
          // play belonged to the account that left, and a reload shows the
          // one active now.
          return (
            <Cover
              icon={ArrowLeftRight}
              title={tri(
                lang,
                "Outra conta está ativa agora",
                "Another account is active now",
                "Ahora hay otra cuenta activa",
              )}
              actions={
                <button
                  type="button"
                  className={primaryClass}
                  onClick={onReload}
                  data-ui
                >
                  <RotateCcw size={16} aria-hidden />
                  {tri(lang, "Recarregar", "Reload", "Recargar")}
                </button>
              }
            >
              {tri(
                lang,
                "Você mudou de conta em outra aba, e o uloggd encerrou esta partida. Recarregue para continuar com a conta ativa.",
                "You switched accounts in another tab, and uloggd ended this play. Reload to carry on with the active account.",
                "Cambiaste de cuenta en otra pestaña, y uloggd terminó esta partida. Recarga para seguir con la cuenta activa.",
              )}
            </Cover>
          );
        case "closed":
          return (
            <Cover
              icon={Gamepad2}
              title={tri(
                lang,
                "O jogo foi fechado",
                "The game was closed",
                "El juego se cerró",
              )}
              actions={
                <>
                  {again}
                  {close}
                </>
              }
            />
          );
      }
  }
}
