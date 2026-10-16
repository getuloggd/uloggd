"use client";

import { KeyRound, LoaderCircle, LogIn, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { leaveWithoutAsking } from "@/components/ui/unsaved-changes";
import { leaveDeviceAccount } from "@/features/auth/device-accounts-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * What a sensitive Arcade action asks for before it goes through, said the
 * way Settings says it (`SignInAgainStep`): why, and the one button that
 * gets there. Signing in again is the proof, so the button signs out and
 * opens the sign-in page, which brings the person back to this page.
 *
 * - `recent`: the route's `reauthentication_required`, a session that
 *   started too long ago for submitting, going live or removing a game;
 * - `passkey`: the database's `passkey_required`, staff work that a session
 *   signed in with a code alone may not do;
 * - `second_factor`: `mfa_required`, a session that still owes its code,
 *   sent to the code step without signing out.
 */
export type SignInNeed = "recent" | "passkey" | "second_factor";

/** The need a refusal reason asks for, or null when it asks for none. */
export function signInNeedFor(
  reason: string | null | undefined,
): SignInNeed | null {
  switch (reason) {
    case "reauthentication_required":
      return "recent";
    case "passkey_required":
      return "passkey";
    case "mfa_required":
      return "second_factor";
    default:
      return null;
  }
}

function here() {
  return `${window.location.pathname}${window.location.search}`;
}

/** The sign-in page, coming back to this page after it. */
function signInPath(lang: UiLang, next: string) {
  return `/${lang}/login?next=${encodeURIComponent(next)}`;
}

/** The code step for a session that owes its second factor, and back. */
function secondFactorPath(lang: UiLang, next: string) {
  return `/${lang}/auth/mfa?next=${encodeURIComponent(next)}`;
}

/**
 * This account alone leaves the browser, and none becomes active, so the
 * sign-in that follows is this account's again and the others stay.
 */
async function signInAgain(lang: UiLang) {
  leaveWithoutAsking();
  const target = signInPath(lang, here());
  await leaveDeviceAccount({ then: "none" }).catch(() => {});
  window.location.assign(target);
}

/**
 * The box a refusal's next step sits in, under the refusal's own words, and
 * its one button: signing in again here, accepting changed terms in
 * `ArcadeTermsAgain`.
 */
export const refusalStepBox =
  "grid gap-3 rounded-12 border border-warning/30 bg-warning/6 p-4";
export const refusalStepButton =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 justify-self-start rounded-10 border border-warning/40 bg-warning/10 px-4 text-13 font-semibold text-fg no-underline transition-[background-color,border-color] duration-(--motion-quick) hover:border-warning hover:bg-warning/18 hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning disabled:cursor-not-allowed disabled:opacity-50";

export function ArcadeSignInAgain({
  lang,
  need,
  focus = true,
  className,
}: {
  lang: UiLang;
  need: SignInNeed;
  /** Take focus when drawn, as a refusal just put it there. */
  focus?: boolean;
  className?: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!focus) return;
    if (need === "second_factor") link.current?.focus();
    else button.current?.focus();
  }, [focus, need]);

  const said =
    need === "recent"
      ? tri(
          lang,
          "Por segurança, entre de novo antes de continuar. Depois de entrar, você volta para esta página.",
          "For your safety, sign in again before you continue. After signing in, you come back to this page.",
          "Por seguridad, inicia sesión de nuevo antes de continuar. Después de entrar, vuelves a esta página.",
        )
      : need === "passkey"
        ? tri(
            lang,
            "Esta ação exige uma sessão iniciada com passkey, e um código do autenticador não basta. Saia, entre de novo com “Entrar com passkey” e você volta para esta página.",
            "This action needs a session signed in with a passkey; a code from an authenticator is not enough. Sign out, sign back in with “Sign in with a passkey”, and you come back to this page.",
            "Esta acción requiere una sesión iniciada con passkey; un código del autenticador no basta. Cierra sesión, vuelve a entrar con “Entrar con passkey” y vuelves a esta página.",
          )
        : tri(
            lang,
            "Falta confirmar a verificação em duas etapas nesta sessão. Digite o código do autenticador e você volta para esta página.",
            "This session has not confirmed two-factor authentication yet. Enter the code from your authenticator and you come back to this page.",
            "Falta confirmar la verificación en dos pasos en esta sesión. Escribe el código del autenticador y vuelves a esta página.",
          );

  return (
    <div className={cn(refusalStepBox, className)} data-sign-in-again={need}>
      <p
        className="m-0 flex items-start gap-2 text-13 leading-relaxed text-fg"
        role="status"
      >
        <ShieldCheck
          size={16}
          className="mt-0.5 flex-none text-warning"
          aria-hidden
        />
        <span>{said}</span>
      </p>
      {need === "second_factor" ? (
        <a
          ref={link}
          href={`/${lang}/auth/mfa`}
          className={refusalStepButton}
          data-ui
          onClick={(event) => {
            // The address to come back to is this page's, read at the click.
            event.preventDefault();
            const target = secondFactorPath(lang, here());
            window.location.assign(target);
          }}
        >
          <KeyRound size={15} aria-hidden />
          {tri(
            lang,
            "Digitar o código",
            "Enter the code",
            "Escribir el código",
          )}
        </a>
      ) : (
        <button
          ref={button}
          type="button"
          className={refusalStepButton}
          disabled={leaving}
          data-ui
          onClick={() => {
            setLeaving(true);
            void signInAgain(lang);
          }}
        >
          {leaving ? (
            <LoaderCircle className="spin" size={15} aria-hidden />
          ) : need === "passkey" ? (
            <KeyRound size={15} aria-hidden />
          ) : (
            <LogIn size={15} aria-hidden />
          )}
          {need === "passkey"
            ? tri(
                lang,
                "Sair e entrar com passkey",
                "Sign out and use a passkey",
                "Salir y entrar con passkey",
              )
            : tri(
                lang,
                "Entrar de novo",
                "Sign in again",
                "Iniciar sesión de nuevo",
              )}
        </button>
      )}
    </div>
  );
}
