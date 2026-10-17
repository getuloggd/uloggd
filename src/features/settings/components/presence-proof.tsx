"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  KeyRound,
  LogIn,
  LoaderCircle,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { ApiError } from "@/shared/api/api-client";
import { leaveDeviceAccount } from "@/features/auth/device-accounts-client";
import { signedInRecently } from "@/shared/constants/recent-sign-in";
import {
  leaveWithoutAsking,
  useUnsavedWork,
} from "@/components/ui/unsaved-changes";
import { OtpInput, type OtpInputHandle } from "@/components/ui/otp-input";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { formatRecoveryCode } from "@/features/auth/recovery-code";
import {
  settingsSecondFactorPath,
  settingsSignInPath,
  type SettingsTab,
} from "@/features/settings/settings-tabs";
import { parseSecondFactorCode } from "@/features/settings/second-factor-code";
import { settingsButtonClass, settingsErrorClass } from "./settings-card";
import {
  settingsCodeInputClass,
  settingsInputClass,
  settingsLabelClass,
  settingsNoticeClass,
} from "./settings-parts";

/**
 * What the server asked for before clearing data or deleting the account.
 *
 * Both routes answer with the same reasons (`src/server/api/presence-rules.ts`):
 * the password for an account that has one; for one that does not, a recent
 * sign-in, or a code when it has two-factor on. Before any of that, a session
 * that still owes its second factor (`mfa_required`) is sent to the code step
 * the proxy uses, since nothing typed here would count. `null` is any other
 * failure, which the caller reports in its own words.
 */
export type PresenceAsk =
  | { need: "password"; wrong: boolean }
  | { need: "sign_in"; secondFactor: boolean; wrongCode: boolean }
  | { need: "second_factor" }
  | { need: "wait"; seconds: number };

type Refusal = {
  reason?: unknown;
  second_factor?: unknown;
  retry_after?: unknown;
};

/** The ask a refusal carries: the API's `error.reason`, or `/api/account`'s `error`. */
export function presenceAsk(
  refusal: Refusal | null | undefined,
): PresenceAsk | null {
  switch (refusal?.reason) {
    case "password_required":
      return { need: "password", wrong: false };
    case "password_incorrect":
      return { need: "password", wrong: true };
    case "reauthentication_required":
      return {
        need: "sign_in",
        secondFactor: refusal.second_factor === true,
        wrongCode: false,
      };
    case "code_incorrect":
      return { need: "sign_in", secondFactor: true, wrongCode: true };
    // The session signed in with the first step only and the account has
    // two-factor on: the API's 403 reason, and `/api/account`'s error.
    case "mfa_required":
      return { need: "second_factor" };
    case "too_many_attempts":
      return {
        need: "wait",
        seconds:
          typeof refusal.retry_after === "number" ? refusal.retry_after : 900,
      };
    default:
      return null;
  }
}

/** The same, read from an error the API client threw. */
export function presenceAskFrom(error: unknown) {
  return error instanceof ApiError ? presenceAsk(error.extra) : null;
}

/** What goes in the body: only what the ask wants, never both. */
export function presenceBody(
  ask: PresenceAsk | null,
  password: string,
  code: string,
): { password?: string; code?: string } {
  if (ask?.need === "password" && password) return { password };
  if (ask?.need === "sign_in" && ask.secondFactor) {
    const parsed = parseSecondFactorCode(code);
    if (parsed) return { code: parsed.code };
  }
  return {};
}

/** Whether the proof asked for has been given, so the action can be sent. */
export function presenceReady(
  ask: PresenceAsk | null,
  password: string,
  code: string,
) {
  if (!ask) return true;
  if (ask.need === "password") return password.length > 0;
  if (ask.need === "sign_in")
    return ask.secondFactor && parseSecondFactorCode(code) !== null;
  return false;
}

/**
 * Better Auth's refusal for an account with no password whose session is too
 * old to mint a session, a second factor or a credential: two-factor setup and
 * removal, new recovery codes, a new passkey. The assurance plugin in
 * `integrations/better-auth/config.ts` throws it as HTTP 403 with the code
 * `RECENT_SIGN_IN_REQUIRED`, which the client's `{ error }` carries. It is the
 * same question the presence check asks, so it gets the same answer: sign in
 * again, never a generic failure.
 *
 * Better Auth's own `SESSION_NOT_FRESH` is the same refusal for an account
 * with a password: a new passkey needs a session from the last day, and
 * signing in again is the only way to have one.
 */
export function needsRecentSignIn(error: unknown) {
  const code =
    typeof error === "object" && error !== null
      ? (error as { code?: unknown }).code
      : undefined;
  return code === "RECENT_SIGN_IN_REQUIRED" || code === "SESSION_NOT_FRESH";
}

/**
 * Whether Better Auth will refuse this account with `RECENT_SIGN_IN_REQUIRED`,
 * decided before asking it. Before turning two-factor off or making new
 * recovery codes, settings checks the code itself (verify-totp or
 * verify-backup-code), and a recovery code is spent as it is checked: reading
 * the refusal from the action afterwards cost the code, most likely one of
 * the last ones somebody who lost the phone has. So for an account with no
 * password and a session past the window, the dialog asks to sign in again
 * before any code is typed. Unknown (the sign-in methods or the session not read yet) is
 * no reason to stop: the server still decides, and its refusal is answered
 * the same way.
 */
export function mustSignInFirst(
  account: { hasPassword: boolean | null; signedInAt: Date | string | null },
  now = Date.now(),
) {
  return (
    account.hasPassword === false &&
    account.signedInAt !== null &&
    !signedInRecently(account.signedInAt, now)
  );
}

/**
 * Signs this account out and goes to the sign-in page, which brings the
 * person back to the tab that asked. Signing in again is the proof for an
 * account with no password, and a new session is the only way to have one
 * that just started. Only this account leaves the browser, and no other
 * becomes active, so the sign-in that follows never lands on another one.
 *
 * The page is left on purpose and the step already said what is lost, so the
 * browser's "Leave site?" must not come up after the session is gone: a draft
 * kept on another tab used to raise it, and choosing to stay left the reader
 * signed out on the settings page.
 */
async function signInAgain(lang: UiLang, tab: SettingsTab) {
  leaveWithoutAsking();
  await leaveDeviceAccount({ then: "none" }).catch(() => {});
  window.location.assign(settingsSignInPath(lang, tab));
}

/**
 * The "Entrar de novo" step: why, and the button. Shared by the presence check
 * (clearing data, deleting the account) and the security cards that Better
 * Auth refuses with `RECENT_SIGN_IN_REQUIRED`, so the question looks and reads
 * the same wherever it is asked.
 */
export function SignInAgainStep({
  ref,
  lang,
  tab,
  disabled = false,
  focus = false,
  align = "fill",
}: {
  /**
   * The step's box, for a dialog that closes onto it: its button is the
   * first thing in it that takes focus.
   */
  ref?: React.Ref<HTMLDivElement>;
  lang: UiLang;
  /** The settings tab to come back to after signing in. */
  tab: SettingsTab;
  disabled?: boolean;
  /**
   * "fill" in a dialog, where the step is the whole answer and its button
   * spans the sheet; "start" in a card, where buttons keep their own width.
   */
  align?: "fill" | "start";
  /**
   * Take focus when drawn: true when an action was just refused, so the
   * keyboard lands on the way forward instead of on a disabled button.
   */
  focus?: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [leaving, setLeaving] = useState(false);
  const unsaved = useUnsavedWork();

  useEffect(() => {
    if (focus) button.current?.focus();
  }, [focus]);

  return (
    <div ref={ref} className="grid gap-3">
      <p className={settingsNoticeClass({ tone: "warning" })} role="status">
        <ShieldCheck size={14} aria-hidden />
        <span>
          {tri(
            lang,
            "Por segurança, entre de novo antes de continuar. Depois de entrar, você volta para esta página.",
            "For your safety, sign in again before you continue. After signing in, you come back to this page.",
            "Por seguridad, inicia sesión de nuevo antes de continuar. Después de entrar, vuelves a esta página.",
          )}
          {unsaved &&
            ` ${tri(
              lang,
              "O que não foi salvo nas outras abas se perde.",
              "Anything unsaved on the other tabs is lost.",
              "Lo que no se guardó en las otras pestañas se pierde.",
            )}`}
        </span>
      </p>
      <button
        ref={button}
        type="button"
        className={cn(
          settingsButtonClass,
          align === "start" && "justify-self-start",
        )}
        data-ui
        disabled={disabled || leaving}
        onClick={() => {
          setLeaving(true);
          void signInAgain(lang, tab);
        }}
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
    </div>
  );
}

/**
 * A second-factor code: the authenticator's six digits in the one-time code
 * cells, or a recovery code (`xxxxx-xxxxx`) in a text field behind a switch
 * under them, for somebody who lost the phone. One value either way, read by
 * `parseSecondFactorCode`. Switching clears it and takes the keyboard to the
 * other field. Turning two-factor off, new recovery codes and the presence
 * check all ask with this, so the question looks the same in each.
 */
export function SecondFactorCodeField({
  ref,
  lang,
  id,
  labels,
  value,
  onChange,
  disabled = false,
  invalid = false,
  autoFocus = false,
}: {
  ref?: React.Ref<OtpInputHandle>;
  lang: UiLang;
  /** Prefix for the field ids, unique per form on the page. */
  id: string;
  /** What the field is called for each kind of code. */
  labels: { totp: string; backup: string };
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  const [kind, setKind] = useState<"totp" | "backup">("totp");
  const switched = useRef(false);
  const otp = useRef<OtpInputHandle>(null);
  const text = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () =>
      kind === "totp" ? otp.current?.focus() : text.current?.focus(),
  }));

  // After a switch, not on the first draw: the dialog decides where the
  // keyboard starts.
  useEffect(() => {
    if (!switched.current) return;
    if (kind === "totp") otp.current?.focus();
    else text.current?.focus();
  }, [kind]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span id={`${id}-label`} className={settingsLabelClass}>
        {labels[kind]}
      </span>
      {kind === "totp" ? (
        <OtpInput
          ref={otp}
          lang={lang}
          labelledBy={`${id}-label`}
          value={value}
          onChange={onChange}
          disabled={disabled}
          invalid={invalid}
          autoFocus={autoFocus}
          className="justify-start"
        />
      ) : (
        <input
          ref={text}
          id={`${id}-recovery`}
          aria-labelledby={`${id}-label`}
          className={cn(settingsCodeInputClass, "font-mono")}
          value={value}
          onChange={(event) => onChange(formatRecoveryCode(event.target.value))}
          placeholder="xxxxx-xxxxx"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={11}
          disabled={disabled}
          aria-invalid={invalid || undefined}
        />
      )}
      <button
        type="button"
        className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-8 text-11 font-semibold text-brand-bright underline-offset-2 transition-colors duration-(--motion-quick) hover:not-disabled:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-45"
        disabled={disabled}
        onClick={() => {
          switched.current = true;
          onChange("");
          setKind(kind === "totp" ? "backup" : "totp");
        }}
        data-ui
      >
        {kind === "totp" ? (
          <KeyRound size={14} aria-hidden />
        ) : (
          <Smartphone size={14} aria-hidden />
        )}
        {kind === "totp"
          ? tri(
              lang,
              "Usar um código de recuperação",
              "Use a recovery code",
              "Usar un código de recuperación",
            )
          : tri(
              lang,
              "Usar o app autenticador",
              "Use the authenticator app",
              "Usar la app autenticadora",
            )}
      </button>
    </div>
  );
}

/**
 * The step for a session that still owes its second factor: the server
 * refuses to clear or delete anything until the code is in, and no password
 * or code typed in this dialog would change that. The link goes to the same
 * code step the proxy sends a page load to, and back to this tab after it.
 * It stays signed in, so a draft on another tab is guarded the usual way.
 */
function SecondFactorStep({
  lang,
  tab,
  focus,
}: {
  lang: UiLang;
  tab: SettingsTab;
  focus: boolean;
}) {
  const link = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (focus) link.current?.focus();
  }, [focus]);

  return (
    <div className="grid gap-3">
      <p className={settingsNoticeClass({ tone: "warning" })} role="status">
        <ShieldCheck size={14} aria-hidden />
        <span>
          {tri(
            lang,
            "Falta confirmar a verificação em duas etapas nesta sessão. Digite o código do autenticador e você volta para esta página.",
            "This session has not confirmed two-factor authentication yet. Enter the code from your authenticator and you come back to this page.",
            "Falta confirmar la verificación en dos pasos en esta sesión. Escribe el código del autenticador y vuelves a esta página.",
          )}
        </span>
      </p>
      <Link
        ref={link}
        href={settingsSecondFactorPath(lang, tab)}
        className={settingsButtonClass}
        data-ui
      >
        <KeyRound size={15} aria-hidden />
        {tri(lang, "Digitar o código", "Enter the code", "Escribir el código")}
      </Link>
    </div>
  );
}

/**
 * The fields for the ask: a password, or the way back in plus a code field
 * when the account has two-factor on, or the way to the second-factor step
 * this session still owes, or how long to wait.
 *
 * Focus moves to the field the moment it is asked for, and again when what
 * was typed is refused, so a keyboard or a screen reader lands where the
 * answer goes rather than at the top of the dialog.
 */
export function PresenceFields({
  lang,
  ask,
  password,
  onPassword,
  code,
  onCode,
  disabled,
  id,
  focus = false,
  tab = "data",
}: {
  lang: UiLang;
  ask: PresenceAsk;
  password: string;
  onPassword: (value: string) => void;
  code: string;
  onCode: (value: string) => void;
  disabled: boolean;
  /** Prefix for the field ids, unique per form on the page. */
  id: string;
  /** Take focus when drawn: true when the server just asked for this. */
  focus?: boolean;
  /** The settings tab signing in again comes back to. */
  tab?: SettingsTab;
}) {
  const field = useRef<HTMLInputElement>(null);
  const codeField = useRef<OtpInputHandle>(null);
  const shown = useRef(false);
  const wrong =
    (ask.need === "password" && ask.wrong) ||
    (ask.need === "sign_in" && ask.wrongCode);

  // Not on the first draw when the field was there from the start: the
  // dialog puts focus on its first field, and taking it from there would
  // skip the handle the person is asked to type first.
  useEffect(() => {
    if (shown.current || focus) {
      field.current?.focus();
      codeField.current?.focus();
    }
    shown.current = true;
  }, [ask, focus]);

  if (ask.need === "second_factor")
    return <SecondFactorStep lang={lang} tab={tab} focus={focus} />;

  if (ask.need === "wait") {
    const minutes = Math.max(1, Math.ceil(ask.seconds / 60));
    return (
      <p className={settingsErrorClass} role="alert">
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

  if (ask.need === "password")
    return (
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-password`} className={settingsLabelClass}>
          {tri(lang, "Sua senha", "Your password", "Tu contraseña")}
        </label>
        <input
          ref={field}
          id={`${id}-password`}
          type="password"
          autoComplete="current-password"
          className={settingsInputClass}
          value={password}
          onChange={(event) => onPassword(event.target.value)}
          disabled={disabled}
          aria-invalid={wrong || undefined}
          aria-describedby={`${id}-password-note`}
        />
        <p
          id={`${id}-password-note`}
          className={wrong ? settingsErrorClass : "m-0 text-11 text-dim"}
          role={wrong ? "alert" : undefined}
        >
          {wrong ? (
            <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
          ) : null}
          {wrong
            ? tri(
                lang,
                "Essa não é a senha da conta.",
                "That is not the account's password.",
                "Esa no es la contraseña de la cuenta.",
              )
            : tri(
                lang,
                "Para confirmar que é você quem está pedindo.",
                "To confirm it is you asking.",
                "Para confirmar que eres tú quien lo pide.",
              )}
        </p>
      </div>
    );

  return (
    <div className="grid gap-3">
      <SignInAgainStep lang={lang} tab={tab} disabled={disabled} />
      {ask.secondFactor && (
        <div className="grid gap-1.5">
          <SecondFactorCodeField
            ref={codeField}
            lang={lang}
            id={`${id}-code`}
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
            invalid={wrong}
          />
          {wrong && (
            <p className={settingsErrorClass} role="alert">
              <AlertTriangle
                className="mt-px flex-none"
                size={14}
                aria-hidden
              />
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
