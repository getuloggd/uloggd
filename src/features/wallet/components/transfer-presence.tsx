"use client";

import { useState } from "react";
import { AlertTriangle, LoaderCircle, LogIn, ShieldCheck } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import { leaveWithoutAsking } from "@/components/ui/unsaved-changes";
import { leaveDeviceAccount } from "@/features/auth/device-accounts-client";
import {
  SecondFactorCodeField,
  type PresenceAsk,
} from "@/features/settings/components/presence-proof";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** The sign-in page, coming back to the page that asked. */
function signInPath(lang: UiLang) {
  return `/${lang}/login?next=${encodeURIComponent(window.location.pathname)}`;
}

/** A line of warning or trouble, the dialog's own size. */
export const transferNoticeClass =
  "m-0 flex items-start gap-2 rounded-10 border px-3 py-2.5 text-12 leading-normal text-pretty";

/**
 * Proving it is you before a large send, with what the server asked for
 * (`src/server/api/presence-rules.ts`, the same reasons clearing data or
 * deleting the account gets): the password; for an account without one, a
 * fresh sign-in or a code from the authenticator. Settings asks the same
 * question with its own controls; the reasons and the code field are its.
 *
 * Signing in again leaves this page and comes back to it, as settings does,
 * with nothing sent: the send is asked for again after.
 */
export function TransferPresence({
  ask,
  lang,
  password,
  code,
  onPassword,
  onCode,
  disabled,
}: {
  ask: PresenceAsk;
  lang: UiLang;
  password: string;
  code: string;
  onPassword: (value: string) => void;
  onCode: (value: string) => void;
  disabled: boolean;
}) {
  const [leaving, setLeaving] = useState(false);

  if (ask.need === "wait") {
    const minutes = Math.max(1, Math.ceil(ask.seconds / 60));
    return (
      <p
        className={`${transferNoticeClass} border-danger/30 bg-danger/10 text-danger`}
        role="alert"
      >
        <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
        {tri(
          lang,
          `Muitas tentativas de confirmar que é você. Tente de novo em ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
          `Too many tries at confirming it is you. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
          `Demasiados intentos de confirmar que eres tú. Inténtalo de nuevo en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
        )}
      </p>
    );
  }

  if (ask.need === "second_factor")
    return (
      <a
        className={buttonClass({ className: "justify-self-start" })}
        href={`/${lang}/auth/mfa?next=${encodeURIComponent(window.location.pathname)}`}
        data-ui
      >
        <ShieldCheck size={15} aria-hidden />
        {tri(
          lang,
          "Digitar o código de verificação",
          "Enter the verification code",
          "Escribir el código de verificación",
        )}
      </a>
    );

  if (ask.need === "password")
    return (
      <label className={fieldLabelClass}>
        {tri(lang, "Sua senha", "Your password", "Tu contraseña")}
        <input
          type="password"
          autoComplete="current-password"
          className={fieldClass()}
          value={password}
          onChange={(event) => onPassword(event.target.value)}
          disabled={disabled}
          aria-invalid={ask.wrong || undefined}
          autoFocus
        />
        <span
          className={
            ask.wrong
              ? "text-12 font-normal text-danger"
              : "text-12 font-normal text-muted"
          }
          role={ask.wrong ? "alert" : undefined}
        >
          {ask.wrong
            ? tri(
                lang,
                "Essa não é a senha da conta.",
                "That is not the account's password.",
                "Esa no es la contraseña de la cuenta.",
              )
            : tri(
                lang,
                "Para confirmar que é você quem está enviando.",
                "To confirm it is you sending them.",
                "Para confirmar que eres tú quien los envía.",
              )}
        </span>
      </label>
    );

  return (
    <div className="grid gap-3">
      <p
        className={`${transferNoticeClass} border-warning/30 bg-warning/10 text-fg`}
        role="status"
      >
        <ShieldCheck
          className="mt-px flex-none text-warning"
          size={14}
          aria-hidden
        />
        {tri(
          lang,
          "Por segurança, entre de novo antes de enviar. Depois de entrar, você volta para esta página e confirma o envio.",
          "For your safety, sign in again before sending. After signing in, you come back to this page and confirm the send.",
          "Por seguridad, inicia sesión de nuevo antes de enviar. Después de entrar, vuelves a esta página y confirmas el envío.",
        )}
      </p>
      <button
        type="button"
        className={buttonClass({ className: "justify-self-start" })}
        disabled={disabled || leaving}
        onClick={() => {
          setLeaving(true);
          leaveWithoutAsking();
          void leaveDeviceAccount({ then: "none" })
            .catch(() => {})
            .then(() => window.location.assign(signInPath(lang)));
        }}
        data-ui
      >
        {leaving ? (
          <LoaderCircle className="spin" size={15} aria-hidden />
        ) : (
          <LogIn size={15} aria-hidden />
        )}
        {tri(
          lang,
          "Entrar de novo",
          "Sign in again",
          "Iniciar sesión de nuevo",
        )}
      </button>
      {ask.secondFactor && (
        <div className="grid gap-1.5">
          <SecondFactorCodeField
            lang={lang}
            id="transfer-presence-code"
            labels={{
              totp: tri(
                lang,
                "Ou digite o código do app autenticador",
                "Or enter the code from your authenticator app",
                "O escribe el código de la app autenticadora",
              ),
              backup: tri(
                lang,
                "Ou digite um código de recuperação",
                "Or enter a recovery code",
                "O escribe un código de recuperación",
              ),
            }}
            value={code}
            onChange={onCode}
            disabled={disabled}
            invalid={ask.wrongCode}
          />
          {ask.wrongCode && (
            <p className="m-0 text-12 text-danger" role="alert">
              {tri(
                lang,
                "Esse código não foi aceito.",
                "That code was not accepted.",
                "Ese código no fue aceptado.",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
