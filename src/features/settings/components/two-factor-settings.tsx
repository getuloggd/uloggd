"use client";

/* eslint-disable @next/next/no-img-element */

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  Check,
  Clipboard,
  Download,
  KeyRound,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadError } from "@/components/ui/load-error";
import { OtpInput, type OtpInputHandle } from "@/components/ui/otp-input";
import { statusPillClass } from "@/components/ui/status-pill";
import { authClient } from "@/integrations/better-auth/client";
import { toDataURL } from "qrcode";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  parseSecondFactorCode,
  type SecondFactorCode,
} from "@/features/settings/second-factor-code";
import {
  SettingsCard,
  SettingsResult,
  settingsButtonClass,
  settingsErrorClass,
  settingsPrimaryButtonClass,
  settingsRowClass,
} from "./settings-card";
import {
  SettingsListSkeleton,
  settingsIconButtonClass,
  settingsInputClass,
  settingsLabelClass,
  settingsNoticeClass,
} from "./settings-parts";
import {
  PresenceFields,
  SecondFactorCodeField,
  SignInAgainStep,
  mustSignInFirst,
  needsRecentSignIn,
  presenceAsk,
  type PresenceAsk,
} from "./presence-proof";
import type { SecurityFact } from "./security-overview";

type Enrollment = {
  qr: string;
  secret: string;
  backupCodes: string[];
};

/** Which dialog is asking for a second-factor code, if any. */
type Confirming = "remove" | "recovery" | null;

/**
 * Where Better Auth's `RECENT_SIGN_IN_REQUIRED` was met: the card (starting
 * setup), the setup dialog (confirming or cancelling it) or one of the two
 * code dialogs. That place shows the "Entrar de novo" step instead of an
 * error, because no code or password would get past it.
 */
type SignInPlace = "card" | "enroll" | "remove" | "recovery";

/**
 * Better Auth answers 429 past three two-factor calls a path in ten seconds.
 * The code sent was never checked, so it is not called wrong.
 */
function tooManyTries(error: { status?: number } | null | undefined) {
  return error?.status === 429;
}

function tooManyTriesText(lang: UiLang) {
  return tri(
    lang,
    "Muitas tentativas seguidas. Espere alguns segundos e tente de novo.",
    "Too many tries in a row. Wait a few seconds and try again.",
    "Demasiados intentos seguidos. Espera unos segundos y vuelve a intentarlo.",
  );
}

function verifySecondFactor(code: SecondFactorCode) {
  return code.kind === "totp"
    ? authClient.twoFactor.verifyTotp({ code: code.code })
    : authClient.twoFactor.verifyBackupCode({ code: code.code });
}

/**
 * Asks the presence check whether the password typed is the account's,
 * before any code is checked (`POST /api/account/presence`, which reads no
 * code and changes nothing).
 *
 * Better Auth's removal and new recovery codes read only the password; the
 * code is checked here first (`verifySecondFactor`), and checking a recovery
 * code writes it off. With the password checked only after that, a mistyped
 * one cost one of the codes left to somebody who lost the phone, and the
 * action failed anyway. Null when the password is right; the refusal as the
 * presence dialogs read it; "failed" for anything else.
 */
export async function checkPasswordFirst(
  password: string,
): Promise<PresenceAsk | "failed" | null> {
  const response = await viewerFetch("/api/account/presence", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const body = (await response.json().catch(() => null)) as {
    confirmed?: unknown;
    error?: unknown;
    second_factor?: unknown;
    retry_after?: unknown;
  } | null;
  if (response.ok) return body?.confirmed === true ? null : "failed";
  return (body && presenceAsk({ ...body, reason: body.error })) ?? "failed";
}

/**
 * Copies the recovery codes and says so, and offers them as a file: on a
 * phone the clipboard is a fragile place to keep the only way back in.
 */
function RecoveryCodes({ codes, lang }: { codes: string[]; lang: UiLang }) {
  const [copy, setCopy] = useState<"copied" | "failed" | null>(null);

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
    window.setTimeout(() => setCopy(null), 2400);
  }

  function download() {
    const heading = tri(
      lang,
      "Códigos de recuperação do uloggd. Cada um funciona uma única vez.",
      "uloggd recovery codes. Each one works once.",
      "Códigos de recuperación de uloggd. Cada uno funciona una vez.",
    );
    const file = new Blob([`${heading}\n\n${codes.join("\n")}\n`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = tri(
      lang,
      "uloggd-codigos-de-recuperacao.txt",
      "uloggd-recovery-codes.txt",
      "uloggd-codigos-de-recuperacion.txt",
    );
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex flex-col gap-3">
      <pre className="m-0 columns-2 rounded-9 border border-edge bg-inset px-4 py-3 font-mono text-13 leading-[1.8] text-fg">
        {codes.join("\n")}
      </pre>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void copyCodes()}
          className={settingsButtonClass}
          data-ui
        >
          {copy === "copied" ? (
            <Check size={14} aria-hidden />
          ) : (
            <Clipboard size={14} aria-hidden />
          )}
          {copy === "copied"
            ? tri(lang, "Copiados", "Copied", "Copiados")
            : tri(lang, "Copiar códigos", "Copy codes", "Copiar códigos")}
        </button>
        <button
          type="button"
          onClick={download}
          className={settingsButtonClass}
          data-ui
        >
          <Download size={14} aria-hidden />
          {tri(lang, "Baixar arquivo", "Download file", "Descargar archivo")}
        </button>
        <span role="status" className="text-11 text-danger">
          {copy === "failed" &&
            tri(
              lang,
              "Não foi possível copiar. Baixe o arquivo.",
              "Could not copy. Download the file instead.",
              "No se pudo copiar. Descarga el archivo.",
            )}
        </span>
      </div>
    </div>
  );
}

export function TwoFactorSettings({
  lang,
  hasPassword,
  onStatusChange,
}: {
  lang: UiLang;
  /**
   * Null while the sign-in methods are unknown (still being read, or the read
   * failed). Starting setup or opening a code dialog waits for it: without it
   * the card cannot tell whether to ask for the password, and taking it as
   * "no password" sent setup off without one and failed with "Confira sua
   * senha atual" for accounts that have one.
   */
  hasPassword: boolean | null;
  /**
   * Whether two-factor is on, once known, or "failed" when the card could not
   * read it; for the security summary.
   */
  onStatusChange?: (enabled: SecurityFact<boolean>) => void;
}) {
  const t = uiText(lang);
  // Null until the account has answered: the card used to say OFF and offer
  // "add authenticator" while it was still asking, and after a failed read,
  // to accounts that had two-factor on.
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [enrollPassword, setEnrollPassword] = useState("");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [savedBackupCodes, setSavedBackupCodes] = useState(false);
  const [setupCode, setSetupCode] = useState("");
  const [setupError, setSetupError] = useState<string | null>(null);
  // The confirmation code was refused: the cells are cleared and marked,
  // and the keyboard goes back to the first one for the app's next code.
  const [setupWrong, setSetupWrong] = useState(false);
  const setupField = useRef<OtpInputHandle>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [signInAt, setSignInAt] = useState<SignInPlace | null>(null);
  // The presence check's refusal of the password in a code dialog: a wrong
  // one marks the field, a wait or a second factor this session still owes
  // is drawn as the presence dialogs draw it.
  const [refused, setRefused] = useState<PresenceAsk | null>(null);
  const confirmPasswordField = useRef<HTMLInputElement>(null);
  // When this session started, read with the two-factor state: an account
  // with no password and an older session is asked to sign in again before
  // it spends a code on a removal Better Auth is going to refuse.
  const [signedInAt, setSignedInAt] = useState<Date | string | null>(null);
  // The card's "Entrar de novo", where a setup closed by a refused cancel
  // hands the keyboard back to.
  const cardSignIn = useRef<HTMLDivElement>(null);
  const parsedConfirm = parseSecondFactorCode(confirmCode);
  const passwordUnknown = hasPassword === null;
  const signInFirst = () => mustSignInFirst({ hasPassword, signedInAt });

  const loadError = tri(
    lang,
    "Não foi possível carregar a proteção da conta.",
    "Could not load account protection.",
    "No se pudo cargar la protección de la cuenta.",
  );

  const read = useCallback(async () => {
    const { data, error } = await authClient.getSession();
    if (error || !data) throw new Error("No session");
    return {
      enabled: Boolean(data.user.twoFactorEnabled),
      signedInAt: data.session.createdAt,
    };
  }, []);

  useEffect(() => {
    let active = true;
    void read()
      .then((value) => {
        if (!active) return;
        setEnabled(value.enabled);
        setSignedInAt(value.signedInAt);
        setReadFailed(false);
      })
      .catch(() => {
        if (active) setReadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [read, attempt]);

  // A failed read is said in the summary too, not left on its placeholder;
  // the retry stays here, in the card.
  useEffect(() => {
    onStatusChange?.(enabled === null && readFailed ? "failed" : enabled);
  }, [enabled, readFailed, onStatusChange]);

  useEffect(() => {
    if (setupWrong) setupField.current?.focus();
  }, [setupWrong]);

  // Turning two-factor on or off hands back a session dated now, so the
  // sign-in time is read again with the state.
  async function refresh() {
    try {
      const value = await read();
      setEnabled(value.enabled);
      setSignedInAt(value.signedInAt);
      setReadFailed(false);
    } catch {
      setReadFailed(true);
    }
  }

  async function beginEnrollment() {
    if (pending || enabled !== false || passwordUnknown) return;
    setPending("enroll");
    setCardError(null);
    setResult(null);
    setSignInAt(null);
    try {
      const { data, error: failed } = await authClient.twoFactor.enable({
        password: enrollPassword || undefined,
        issuer: "uloggd",
        method: "totp",
      });
      if (needsRecentSignIn(failed)) setSignInAt("card");
      else if (failed || !data || !("totpURI" in data) || !data.totpURI) {
        setCardError(
          tri(
            lang,
            "Não foi possível iniciar. Confira sua senha atual e tente novamente.",
            "Could not start. Check your current password and try again.",
            "No se pudo iniciar. Revisa tu contraseña actual e inténtalo de nuevo.",
          ),
        );
      } else {
        const qr = await toDataURL(data.totpURI, { width: 240, margin: 4 });
        setEnrollment({
          qr,
          secret: new URL(data.totpURI).searchParams.get("secret") ?? "",
          backupCodes: data.backupCodes,
        });
        setSavedBackupCodes(false);
        setSetupCode("");
        setSetupWrong(false);
        setSetupError(null);
      }
    } catch {
      setCardError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function cancelEnrollment() {
    if (pending) return;
    setPending("cancel");
    try {
      const failed = enrollment
        ? (
            await authClient.twoFactor.disable({
              password: enrollPassword || undefined,
            })
          ).error
        : null;
      // Refused because the session got too old during setup: nothing was
      // turned on (that takes the confirmation code), so the dialog closes
      // here and the card asks to sign in again. Kept open on the refusal,
      // it could not be closed at all, since every way out comes back here.
      if (needsRecentSignIn(failed)) {
        setEnrollment(null);
        setSetupCode("");
        setSetupError(null);
        setEnrollPassword("");
        setSignInAt("card");
        return;
      }
      if (failed) throw new Error("Could not cancel");
      setSignInAt(null);
      setEnrollment(null);
      setSetupCode("");
      setSetupError(null);
      setEnrollPassword("");
    } catch {
      setSetupError(
        tri(
          lang,
          "Não foi possível cancelar. Tente novamente.",
          "Could not cancel. Try again.",
          "No se pudo cancelar. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function verifyEnrollment(event: React.FormEvent) {
    event.preventDefault();
    if (
      pending ||
      !enrollment ||
      !savedBackupCodes ||
      !/^\d{6}$/.test(setupCode)
    )
      return;
    setPending("verify");
    setSetupError(null);
    setSignInAt(null);
    try {
      const { error: failed } = await authClient.twoFactor.verifyTotp({
        code: setupCode,
      });
      if (needsRecentSignIn(failed)) setSignInAt("enroll");
      else if (tooManyTries(failed)) setSetupError(tooManyTriesText(lang));
      else if (failed) {
        setSetupCode("");
        setSetupWrong(true);
        setSetupError(
          tri(
            lang,
            "Código inválido ou expirado. Confira o aplicativo.",
            "Invalid or expired code. Check your app.",
            "Código inválido o caducado. Revisa la aplicación.",
          ),
        );
      } else {
        setEnrollment(null);
        setEnrollPassword("");
        setSetupCode("");
        setResult(
          tri(
            lang,
            "Verificação em duas etapas ativada.",
            "Two-factor authentication is on.",
            "Verificación en dos pasos activada.",
          ),
        );
        await refresh();
      }
    } catch {
      setSetupError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function copySecret() {
    if (!enrollment) return;
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      setSetupError(
        tri(
          lang,
          "Não foi possível copiar. Selecione a chave e copie à mão.",
          "Could not copy. Select the key and copy it by hand.",
          "No se pudo copiar. Selecciona la clave y cópiala a mano.",
        ),
      );
    }
  }

  /**
   * Opens or closes a code dialog, always with empty fields and no error. A
   * dialog Better Auth is going to refuse opens on the sign-in step instead
   * of the code field, so no recovery code is spent on it.
   */
  function openConfirm(next: Confirming) {
    if (pending) return;
    setSignInAt(next && signInFirst() ? next : null);
    setConfirming(next);
    setConfirmCode("");
    setConfirmPassword("");
    setConfirmError(null);
    setRefused(null);
    setRecoveryCodes(null);
    setRecoverySaved(false);
  }

  /**
   * The password first, for an account that has one, so a wrong one is said
   * before any code is checked and spent. False when it was refused, with the
   * refusal shown in the dialog; the code typed is kept, since it was not
   * used.
   */
  async function passwordFirst(place: "remove" | "recovery") {
    const ask = await checkPasswordFirst(confirmPassword);
    if (ask === null) return true;
    if (ask === "failed")
      setConfirmError(
        tri(
          lang,
          "Não foi possível confirmar a senha agora. Tente novamente.",
          "Could not check the password right now. Try again.",
          "No se pudo comprobar la contraseña ahora. Inténtalo de nuevo.",
        ),
      );
    // An account with no password after all, on a session past the window:
    // the server asks for the same step the dialog would have opened on.
    else if (ask.need === "sign_in") setSignInAt(place);
    else {
      setRefused(ask);
      if (ask.need === "password") {
        setConfirmPassword("");
        setConfirmError(
          ask.wrong
            ? tri(
                lang,
                "Essa não é a senha da conta. O código não foi usado.",
                "That is not the account's password. The code was not used.",
                "Esa no es la contraseña de la cuenta. El código no se usó.",
              )
            : tri(
                lang,
                "Confirme a senha da conta para continuar.",
                "Confirm the account's password to continue.",
                "Confirma la contraseña de la cuenta para continuar.",
              ),
        );
        confirmPasswordField.current?.focus();
      }
    }
    return false;
  }

  async function confirmRemoval(event: React.FormEvent) {
    event.preventDefault();
    if (pending || passwordUnknown) return;
    // Asked again here: the dialog may have been opened inside the window
    // and sent after it. Checking the code would spend a recovery code.
    if (signInFirst()) {
      setConfirmError(null);
      setSignInAt("remove");
      return;
    }
    if (!parsedConfirm || (hasPassword === true && !confirmPassword)) return;
    setPending("remove");
    setConfirmError(null);
    setRefused(null);
    setSignInAt(null);
    try {
      if (hasPassword && !(await passwordFirst("remove"))) return;
      const verification = await verifySecondFactor(parsedConfirm);
      const removal = verification.error
        ? null
        : await authClient.twoFactor.disable({
            password: confirmPassword || undefined,
          });
      if (
        needsRecentSignIn(verification.error) ||
        needsRecentSignIn(removal?.error)
      ) {
        setSignInAt("remove");
        return;
      }
      if (tooManyTries(verification.error) || tooManyTries(removal?.error)) {
        setConfirmError(tooManyTriesText(lang));
        return;
      }
      if (verification.error || removal?.error) {
        setConfirmError(
          tri(
            lang,
            "Não foi possível desativar. Confira o código e a senha.",
            "Could not turn it off. Check the code and the password.",
            "No se pudo desactivar. Revisa el código y la contraseña.",
          ),
        );
        return;
      }
      setConfirming(null);
      setConfirmCode("");
      setConfirmPassword("");
      setResult(
        tri(
          lang,
          "Verificação em duas etapas desativada.",
          "Two-factor authentication is off.",
          "Verificación en dos pasos desactivada.",
        ),
      );
      await refresh();
    } catch {
      setConfirmError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function regenerateRecovery(event: React.FormEvent) {
    event.preventDefault();
    if (pending || passwordUnknown) return;
    if (signInFirst()) {
      setConfirmError(null);
      setSignInAt("recovery");
      return;
    }
    if (!parsedConfirm || (hasPassword === true && !confirmPassword)) return;
    setPending("recovery");
    setConfirmError(null);
    setRefused(null);
    setSignInAt(null);
    try {
      if (hasPassword && !(await passwordFirst("recovery"))) return;
      const verification = await verifySecondFactor(parsedConfirm);
      if (needsRecentSignIn(verification.error)) {
        setSignInAt("recovery");
        return;
      }
      if (tooManyTries(verification.error)) {
        setConfirmError(tooManyTriesText(lang));
        return;
      }
      if (verification.error) throw new Error("Invalid verification");
      const generated = await authClient.twoFactor.generateBackupCodes({
        password: confirmPassword || undefined,
      });
      if (needsRecentSignIn(generated.error)) {
        setSignInAt("recovery");
        return;
      }
      if (tooManyTries(generated.error)) {
        setConfirmError(tooManyTriesText(lang));
        return;
      }
      if (generated.error || !generated.data)
        throw new Error("Recovery generation failed");
      setRecoveryCodes(generated.data.backupCodes);
      setConfirmCode("");
      setConfirmPassword("");
      setResult(
        tri(
          lang,
          "Novos códigos de recuperação gerados. Os antigos não funcionam mais.",
          "New recovery codes generated. The old ones no longer work.",
          "Nuevos códigos de recuperación generados. Los anteriores ya no funcionan.",
        ),
      );
    } catch {
      setConfirmError(
        tri(
          lang,
          "Não foi possível gerar os códigos. Confira o código e a senha.",
          "Could not generate codes. Check the code and the password.",
          "No se pudieron generar los códigos. Revisa el código y la contraseña.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  const codeField = (
    <SecondFactorCodeField
      lang={lang}
      id="two-factor-code"
      labels={{
        totp: tri(
          lang,
          "Código do app autenticador",
          "Authenticator app code",
          "Código de la app autenticadora",
        ),
        backup: tri(
          lang,
          "Código de recuperação",
          "Recovery code",
          "Código de recuperación",
        ),
      }}
      value={confirmCode}
      onChange={setConfirmCode}
      autoFocus
    />
  );

  const passwordField = hasPassword && (
    <label className={settingsLabelClass}>
      {tri(lang, "Senha atual", "Current password", "Contraseña actual")}
      <input
        ref={confirmPasswordField}
        type="password"
        value={confirmPassword}
        onChange={(event) => setConfirmPassword(event.target.value)}
        autoComplete="current-password"
        aria-invalid={refused?.need === "password" || undefined}
        className={settingsInputClass}
      />
    </label>
  );

  // A wait, or the code step this session still owes, in the presence
  // check's own words. The password's refusal is the error line instead.
  const refusedStep = (place: "remove" | "recovery") =>
    refused && (refused.need === "wait" || refused.need === "second_factor") ? (
      <PresenceFields
        lang={lang}
        ask={refused}
        password={confirmPassword}
        onPassword={setConfirmPassword}
        code={confirmCode}
        onCode={setConfirmCode}
        disabled={Boolean(pending)}
        id={`two-factor-${place}`}
        tab="security"
        focus
      />
    ) : null;

  return (
    <SettingsCard
      id="security-two-factor-title"
      icon={ShieldCheck}
      title={
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {tri(
            lang,
            "Verificação em duas etapas",
            "Two-factor authentication",
            "Verificación en dos pasos",
          )}
          {enabled === null ? (
            readFailed ? null : (
              <span
                aria-hidden
                className="skeleton-block h-5 w-16 rounded-full"
              />
            )
          ) : (
            <span
              className={statusPillClass({
                tone: enabled ? "success" : "neutral",
              })}
            >
              {enabled
                ? tri(lang, "Ativa", "On", "Activa")
                : tri(lang, "Desativada", "Off", "Desactivada")}
            </span>
          )}
        </span>
      }
      description={tri(
        lang,
        "Exija um código temporário do seu aplicativo autenticador sempre que entrar em um novo dispositivo.",
        "Require a temporary code from your authenticator app whenever you sign in on a new device.",
        "Exige un código temporal de tu aplicación de autenticación cada vez que entres en un dispositivo nuevo.",
      )}
    >
      {enabled === null ? (
        readFailed ? (
          <LoadError
            lang={lang}
            message={loadError}
            onRetry={() => {
              setReadFailed(false);
              setAttempt((value) => value + 1);
            }}
          />
        ) : (
          <SettingsListSkeleton lang={lang} />
        )
      ) : enabled ? (
        <>
          <div className={settingsRowClass}>
            <span className="flex min-w-0 items-center gap-3">
              <Smartphone
                size={17}
                aria-hidden
                className="flex-none text-success"
              />
              <strong className="truncate text-12 font-[620] text-fg">
                {t.authenticatorApp}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => openConfirm("remove")}
              disabled={Boolean(pending) || passwordUnknown}
              aria-label={tri(
                lang,
                "Desativar verificação em duas etapas",
                "Turn off two-factor authentication",
                "Desactivar verificación en dos pasos",
              )}
              className={settingsIconButtonClass({ tone: "danger" })}
              data-ui
            >
              <Trash2 size={15} aria-hidden />
            </button>
          </div>
          <div className={settingsNoticeClass({ tone: "warning" })}>
            <ShieldCheck size={15} aria-hidden />
            <p className="m-0 grid gap-0.5">
              <strong className="font-semibold">
                {tri(
                  lang,
                  "Guarde seus códigos de recuperação",
                  "Keep your recovery codes",
                  "Guarda tus códigos de recuperación",
                )}
              </strong>
              <span className="text-muted">
                {tri(
                  lang,
                  "Cada código funciona uma vez se você perder o autenticador, inclusive para desativar a proteção ou gerar novos códigos.",
                  "Each code works once if you lose your authenticator, including to turn protection off or make new codes.",
                  "Cada código funciona una vez si pierdes tu autenticador, también para desactivar la protección o generar nuevos códigos.",
                )}
              </span>
            </p>
          </div>
          <div>
            <button
              type="button"
              className={settingsButtonClass}
              disabled={Boolean(pending) || passwordUnknown}
              onClick={() => openConfirm("recovery")}
              data-ui
            >
              <RefreshCw size={14} aria-hidden />
              {tri(
                lang,
                "Gerar novos códigos",
                "Generate new codes",
                "Generar nuevos códigos",
              )}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-[20px_minmax(0,1fr)] items-start gap-2.5 rounded-9 border border-dashed border-line-strong px-3.5 py-3 text-brand-bright">
            <KeyRound size={16} aria-hidden className="mt-px" />
            <p className="m-0 grid gap-0.5">
              <strong className="text-12 font-semibold text-fg">
                {tri(
                  lang,
                  "Sua conta usa apenas uma etapa",
                  "Your account uses one step",
                  "Tu cuenta usa un solo paso",
                )}
              </strong>
              <span className="text-11 leading-normal text-muted">
                {tri(
                  lang,
                  "Adicione um autenticador para impedir acessos mesmo se sua senha for descoberta.",
                  "Add an authenticator to prevent access even if your password is compromised.",
                  "Añade un autenticador para impedir accesos aunque descubran tu contraseña.",
                )}
              </span>
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            {hasPassword && (
              <input
                type="password"
                value={enrollPassword}
                onChange={(event) => setEnrollPassword(event.target.value)}
                autoComplete="current-password"
                placeholder={tri(
                  lang,
                  "Senha atual",
                  "Current password",
                  "Contraseña actual",
                )}
                aria-label={tri(
                  lang,
                  "Senha atual",
                  "Current password",
                  "Contraseña actual",
                )}
                disabled={Boolean(pending)}
                className={settingsInputClass}
              />
            )}
            <button
              type="button"
              onClick={beginEnrollment}
              disabled={
                Boolean(pending) ||
                passwordUnknown ||
                (hasPassword === true && !enrollPassword)
              }
              className={cn(
                settingsPrimaryButtonClass,
                "min-h-11",
                !hasPassword && "justify-self-start",
              )}
              data-ui
            >
              {pending === "enroll" ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Plus size={15} aria-hidden />
              )}
              {tri(
                lang,
                "Adicionar autenticador",
                "Add authenticator",
                "Añadir autenticador",
              )}
            </button>
          </div>
        </>
      )}

      {cardError && (
        <p className={settingsErrorClass} role="alert">
          {cardError}
        </p>
      )}
      {signInAt === "card" && (
        <SignInAgainStep
          ref={cardSignIn}
          lang={lang}
          tab="security"
          align="start"
          focus
        />
      )}
      {/* Turning protection on or off used to finish without a word. */}
      <SettingsResult>{result}</SettingsResult>

      <Dialog.Root
        open={Boolean(enrollment)}
        onOpenChange={(next) => {
          if (!next) void cancelEnrollment();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          {/* Closed by a refused cancel, the setup leaves the keyboard on
              the card's "Entrar de novo" rather than on the start button,
              which was disabled when the dialog opened. */}
          <Dialog.Content
            className={dialogPopupClass({ size: "lg" })}
            finalFocus={signInAt === "card" ? cardSignIn : true}
          >
            <header className={dialogHeaderClass}>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {tri(
                    lang,
                    "Conecte seu autenticador",
                    "Connect your authenticator",
                    "Conecta tu autenticador",
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {tri(
                    lang,
                    "Escaneie o QR code e confirme com o código de seis dígitos.",
                    "Scan the QR code and confirm with the six-digit code.",
                    "Escanea el código QR y confirma con el código de seis dígitos.",
                  )}
                </Dialog.Description>
              </div>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={Boolean(pending)}
                data-ui
              >
                <X size={18} />
              </Dialog.Close>
            </header>
            {enrollment && (
              <form className="flex flex-col gap-4" onSubmit={verifyEnrollment}>
                <div className="grid items-center gap-5 sm:grid-cols-[190px_minmax(0,1fr)]">
                  <div className="mx-auto grid w-[min(210px,100%)] place-items-center rounded-12 bg-(--logo-plate) p-2.5 sm:w-full">
                    <img
                      src={enrollment.qr}
                      alt={tri(
                        lang,
                        "QR code do autenticador",
                        "Authenticator QR code",
                        "Código QR del autenticador",
                      )}
                      className="block h-auto w-full"
                    />
                  </div>
                  <div className="grid min-w-0 gap-3">
                    {[
                      tri(
                        lang,
                        "Abra Google Authenticator, 1Password, Authy ou outro app TOTP.",
                        "Open Google Authenticator, 1Password, Authy, or another TOTP app.",
                        "Abre Google Authenticator, 1Password, Authy u otra app TOTP.",
                      ),
                      tri(
                        lang,
                        "Escaneie o QR code. Se não conseguir, copie a chave abaixo.",
                        "Scan the QR code. If you can't, copy the key below.",
                        "Escanea el código QR. Si no puedes, copia la clave de abajo.",
                      ),
                    ].map((step, index) => (
                      <p
                        key={step}
                        className="m-0 grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2 text-12 leading-normal text-dim"
                      >
                        <span className="grid size-5.5 place-items-center rounded-full bg-brand-wash text-11 font-bold text-brand-bright">
                          {index + 1}
                        </span>
                        {step}
                      </p>
                    ))}
                    <button
                      type="button"
                      onClick={() => void copySecret()}
                      aria-label={tri(
                        lang,
                        `Copiar a chave ${enrollment.secret}`,
                        `Copy the key ${enrollment.secret}`,
                        `Copiar la clave ${enrollment.secret}`,
                      )}
                      className={cn(
                        "flex min-h-11 min-w-0 items-center justify-between gap-2.5 rounded-8 border border-line-strong bg-inset px-3 py-2 text-dim transition-colors duration-(--motion-quick) hover:border-brand hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                        copiedSecret && "border-success/40 text-success",
                      )}
                      data-ui
                    >
                      <code className="min-w-0 truncate font-mono text-13">
                        {enrollment.secret}
                      </code>
                      {copiedSecret ? (
                        <Check size={15} aria-hidden className="flex-none" />
                      ) : (
                        <Clipboard
                          size={15}
                          aria-hidden
                          className="flex-none"
                        />
                      )}
                    </button>
                    <span role="status" className="sr-only">
                      {copiedSecret &&
                        tri(
                          lang,
                          "Chave copiada",
                          "Key copied",
                          "Clave copiada",
                        )}
                    </span>
                  </div>
                </div>
                <section className="flex flex-col gap-3 rounded-12 border border-line-strong bg-inset p-4">
                  <h3 className="m-0 text-13 font-semibold text-fg">
                    {tri(
                      lang,
                      "Códigos de recuperação",
                      "Recovery codes",
                      "Códigos de recuperación",
                    )}
                  </h3>
                  <p className="m-0 text-12 leading-normal text-dim">
                    {tri(
                      lang,
                      "Guarde estes códigos antes de continuar. Cada um funciona uma única vez.",
                      "Save these codes before continuing. Each works once.",
                      "Guarda estos códigos antes de continuar. Cada uno funciona una vez.",
                    )}
                  </p>
                  <RecoveryCodes codes={enrollment.backupCodes} lang={lang} />
                  <label className="flex cursor-pointer items-center gap-2.5 text-12 text-dim">
                    <Checkbox
                      checked={savedBackupCodes}
                      onCheckedChange={setSavedBackupCodes}
                    />
                    {tri(
                      lang,
                      "Guardei os códigos",
                      "I saved the codes",
                      "Guardé los códigos",
                    )}
                  </label>
                </section>
                <div className="flex min-w-0 flex-col gap-2">
                  <span
                    id="two-factor-setup-label"
                    className={settingsLabelClass}
                  >
                    {tri(
                      lang,
                      "Código de confirmação",
                      "Confirmation code",
                      "Código de confirmación",
                    )}
                  </span>
                  <OtpInput
                    ref={setupField}
                    lang={lang}
                    labelledBy="two-factor-setup-label"
                    value={setupCode}
                    onChange={(value) => {
                      setSetupCode(value);
                      setSetupWrong(false);
                    }}
                    invalid={setupWrong}
                    className="justify-start"
                  />
                </div>
                {setupError && (
                  <p className={settingsErrorClass} role="alert">
                    {setupError}
                  </p>
                )}
                {signInAt === "enroll" && (
                  <SignInAgainStep lang={lang} tab="security" focus />
                )}
                <footer className={dialogFooterClass}>
                  <Dialog.Close
                    type="button"
                    disabled={Boolean(pending)}
                    className={dialogActionClass({ tone: "neutral" })}
                    data-ui
                  >
                    {t.cancel}
                  </Dialog.Close>
                  <button
                    type="submit"
                    disabled={
                      pending === "verify" ||
                      setupCode.length !== 6 ||
                      !savedBackupCodes
                    }
                    className={dialogActionClass({ tone: "primary" })}
                    data-ui
                  >
                    {pending === "verify" && (
                      <LoaderCircle className="spin" size={15} aria-hidden />
                    )}
                    {tri(
                      lang,
                      "Ativar proteção",
                      "Enable protection",
                      "Activar protección",
                    )}
                  </button>
                </footer>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={confirming === "recovery"}
        onOpenChange={(next) => {
          // New codes on screen are the only copy there will ever be, so the
          // dialog stays until the person says they kept them.
          if (!next && (!recoveryCodes || recoverySaved)) openConfirm(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
            <header className={dialogHeaderClass}>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {tri(
                    lang,
                    "Códigos de recuperação",
                    "Recovery codes",
                    "Códigos de recuperación",
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {recoveryCodes
                    ? tri(
                        lang,
                        "Os códigos antigos deixaram de funcionar. Guarde os novos em um local seguro.",
                        "The old codes stopped working. Keep the new ones somewhere safe.",
                        "Los códigos anteriores dejaron de funcionar. Guarda los nuevos en un lugar seguro.",
                      )
                    : tri(
                        lang,
                        "Os códigos atuais deixam de funcionar assim que os novos forem gerados.",
                        "The current codes stop working as soon as the new ones are generated.",
                        "Los códigos actuales dejan de funcionar en cuanto se generen los nuevos.",
                      )}
                </Dialog.Description>
              </div>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={
                  Boolean(pending) || Boolean(recoveryCodes && !recoverySaved)
                }
                data-ui
              >
                <X size={18} />
              </Dialog.Close>
            </header>
            {recoveryCodes ? (
              <div className="flex flex-col gap-4">
                <RecoveryCodes codes={recoveryCodes} lang={lang} />
                <label className="flex cursor-pointer items-center gap-2.5 text-12 text-dim">
                  <Checkbox
                    checked={recoverySaved}
                    onCheckedChange={setRecoverySaved}
                  />
                  {tri(
                    lang,
                    "Guardei os códigos",
                    "I saved the codes",
                    "Guardé los códigos",
                  )}
                </label>
                <footer className={dialogFooterClass}>
                  <Dialog.Close
                    disabled={!recoverySaved}
                    className={dialogActionClass({ tone: "primary" })}
                    data-ui
                  >
                    {tri(lang, "Concluído", "Done", "Listo")}
                  </Dialog.Close>
                </footer>
              </div>
            ) : (
              <form
                className="flex flex-col gap-4"
                onSubmit={regenerateRecovery}
              >
                {/* While signing in again is the only way forward, no
                    field takes a code: each one sent spends a recovery
                    code on a request that will be refused. */}
                {signInAt !== "recovery" && (
                  <>
                    {passwordField}
                    {codeField}
                  </>
                )}
                {confirmError && (
                  <p className={settingsErrorClass} role="alert">
                    {confirmError}
                  </p>
                )}
                {refusedStep("recovery")}
                {signInAt === "recovery" && (
                  <SignInAgainStep lang={lang} tab="security" focus />
                )}
                <footer className={dialogFooterClass}>
                  <Dialog.Close
                    type="button"
                    disabled={Boolean(pending)}
                    className={dialogActionClass({ tone: "neutral" })}
                    data-ui
                  >
                    {t.cancel}
                  </Dialog.Close>
                  {signInAt !== "recovery" && (
                    <button
                      type="submit"
                      disabled={
                        Boolean(pending) ||
                        !parsedConfirm ||
                        (hasPassword === true && !confirmPassword)
                      }
                      className={dialogActionClass({ tone: "primary" })}
                      data-ui
                    >
                      {pending === "recovery" && (
                        <LoaderCircle className="spin" size={15} aria-hidden />
                      )}
                      {tri(
                        lang,
                        "Gerar novos códigos",
                        "Generate new codes",
                        "Generar nuevos códigos",
                      )}
                    </button>
                  )}
                </footer>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={confirming === "remove"}
        onOpenChange={(next) => {
          if (!next) openConfirm(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <header className="flex items-start justify-between gap-4">
              <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
                <Trash2 size={22} />
              </span>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={Boolean(pending)}
                data-ui
              >
                <X size={18} />
              </Dialog.Close>
            </header>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Desativar a verificação em duas etapas?",
                  "Turn off two-factor authentication?",
                  "¿Desactivar la verificación en dos pasos?",
                )}
              </Dialog.Title>
              {/* While signing in again is the only way forward the dialog
                  takes no code, so it does not ask for one; and an account
                  with no password does not go back to depending on one. */}
              <Dialog.Description className={dialogDescriptionClass}>
                {signInAt === "remove"
                  ? tri(
                      lang,
                      "Desativar pede uma entrada recente, então entre de novo primeiro. Sem a verificação, entrar na conta deixa de pedir um código.",
                      "Turning it off needs a recent sign-in, so sign in again first. Without it, signing in no longer asks for a code.",
                      "Desactivarla requiere un inicio de sesión reciente, así que vuelve a entrar primero. Sin la verificación, entrar en la cuenta deja de pedir un código.",
                    )
                  : hasPassword === false
                    ? tri(
                        lang,
                        "Confirme com um código do autenticador ou de recuperação. Sem a verificação, entrar na conta deixa de pedir um código.",
                        "Confirm with a code from your authenticator or a recovery code. Without it, signing in no longer asks for a code.",
                        "Confirma con un código del autenticador o de recuperación. Sin la verificación, entrar en la cuenta deja de pedir un código.",
                      )
                    : tri(
                        lang,
                        "Confirme com um código do autenticador ou de recuperação. Sem ela, a conta volta a depender só da senha.",
                        "Confirm with a code from your authenticator or a recovery code. Without it, the account depends on the password alone again.",
                        "Confirma con un código del autenticador o de recuperación. Sin ella, la cuenta vuelve a depender solo de la contraseña.",
                      )}
              </Dialog.Description>
            </div>
            <form className="flex flex-col gap-4" onSubmit={confirmRemoval}>
              {signInAt !== "remove" && (
                <>
                  {passwordField}
                  {codeField}
                </>
              )}
              {confirmError && (
                <p className={settingsErrorClass} role="alert">
                  {confirmError}
                </p>
              )}
              {refusedStep("remove")}
              {signInAt === "remove" && (
                <SignInAgainStep lang={lang} tab="security" focus />
              )}
              <footer className={dialogFooterClass}>
                <Dialog.Close
                  type="button"
                  disabled={Boolean(pending)}
                  className={dialogActionClass({ tone: "neutral" })}
                  data-ui
                >
                  {t.cancel}
                </Dialog.Close>
                {signInAt !== "remove" && (
                  <button
                    type="submit"
                    disabled={
                      Boolean(pending) ||
                      !parsedConfirm ||
                      (hasPassword === true && !confirmPassword)
                    }
                    className={dialogActionClass({ tone: "danger" })}
                    data-ui
                  >
                    {pending === "remove" && (
                      <LoaderCircle className="spin" size={15} aria-hidden />
                    )}
                    {tri(lang, "Desativar", "Turn off", "Desactivar")}
                  </button>
                )}
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </SettingsCard>
  );
}
