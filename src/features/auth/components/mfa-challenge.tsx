"use client";

import {
  AlertTriangle,
  ArrowLeftRight,
  KeyRound,
  LoaderCircle,
  LogOut,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { safeInternalNext } from "@/features/auth/auth-validation";
import {
  formatRecoveryCode,
  isRecoveryCode,
} from "@/features/auth/recovery-code";
import { authClient } from "@/integrations/better-auth/client";
import { DEVICE_ACCOUNTS_FULL } from "@/integrations/better-auth/cookies";
import {
  leaveDeviceAccount,
  listDeviceAccounts,
  switchDeviceAccount,
} from "@/features/auth/device-accounts-client";
import type { DeviceAccount } from "@/features/auth/device-accounts";
import {
  accountHandle,
  accountName,
  afterSwitch,
  rememberWayBack,
  wayBackAccount,
} from "@/features/auth/account-switch";
import { accountSwitchText } from "@/features/auth/account-switch-text";
import { AccountAvatar } from "@/components/layout/account-switcher";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { OtpInput, type OtpInputHandle } from "@/components/ui/otp-input";
import {
  dialogActionClass,
  dialogMarkClass,
} from "@/components/ui/dialog-skin";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  MfaAccountPlaceholder,
  mfaAccountClass,
  mfaCardClass,
} from "./mfa-challenge-frame";

type Method = "totp" | "backup";

/**
 * What went wrong last: a code refused, too many tries in a row (Better
 * Auth allows three a path every ten seconds), a request that failed, a
 * browser that already holds as many accounts as it may, signing out,
 * going back to the previous account.
 */
type Problem =
  "wrong" | "busy" | "failed" | "full" | "sign_out" | "way_back" | null;

/**
 * The method picker: two halves of one row while both labels fit on a line,
 * one above the other when they do not (the largest reading size on a 320px
 * phone). An option is never narrower than its label, so a label never runs
 * out of its option; the route's skeleton stacks where this does in
 * Portuguese.
 */
const pickerClass =
  "mt-6 flex w-full flex-wrap gap-1 rounded-12 border border-line bg-inset p-1";
const optionItemClass = "group block min-w-max flex-1 rounded-8";

/**
 * The look of a picker option, on an inner box: `.ui-radio-item` in
 * `lists/styles/formats.css` is unlayered and resets border, background and
 * font, so utilities on the item itself would lose to it.
 */
const optionClass =
  "flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-8 px-2 text-12 font-semibold whitespace-nowrap text-dim transition-[background-color,color,box-shadow] duration-(--motion-quick) group-hover:text-fg group-data-checked:bg-panel group-data-checked:text-fg group-data-checked:shadow-[0_1px_2px_var(--shadow-soft)] pointer-coarse:min-h-11 [&>svg]:flex-none group-data-checked:[&>svg]:text-brand-bright";

/** The quiet ways out under the card: back to an account, or out of this one. */
const footerButtonClass =
  "inline-flex min-h-10 max-w-full min-w-0 items-center gap-1.5 rounded-8 px-3 text-12 font-medium text-muted transition-colors duration-(--motion-quick) hover:not-disabled:bg-hover hover:not-disabled:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11";

const recoveryFieldClass = cn(
  "h-13 w-full min-w-0 rounded-10 border border-field bg-inset px-3 text-center font-mono text-20 tracking-[0.12em] text-fg outline-none sm:h-14",
  "transition-[border-color,background-color] duration-(--motion-quick) placeholder:text-muted hover:not-disabled:not-focus:not-aria-invalid:border-field-hover",
  "focus:border-brand focus:bg-panel focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
  "disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:bg-danger/5",
);

/**
 * The second factor after signing in: six digits from the authenticator app,
 * sent the moment the last one lands, or a recovery code.
 *
 * "Confiar neste dispositivo" is offered only where Better Auth honours it:
 * the pending challenge an email and password sign-in leaves (its two-factor
 * cookie, no session yet). A session that already exists and owes its code
 * (a passkey or provider sign-in) is verified on its own path, which ignores
 * the flag, so offering it there promised something that never happened.
 *
 * `signedIn` is that second case: a session exists and owes its code (a
 * switch into the account, or a passkey or provider sign-in), so giving up
 * signs the account out of this browser and the way out says so. Without one
 * it only abandons a sign-in that never finished.
 */
export function MfaChallenge({
  lang,
  canTrustDevice,
  signedIn,
}: {
  lang: UiLang;
  canTrustDevice: boolean;
  signedIn: boolean;
}) {
  const searchParams = useSearchParams();
  const [method, setMethod] = useState<Method>("totp");
  const [trustDevice, setTrustDevice] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const otp = useRef<OtpInputHandle>(null);
  const recovery = useRef<HTMLInputElement>(null);
  const wrong = problem === "wrong";
  const switchText = accountSwitchText(lang);
  // The account this browser had before the one owing its code ("Mudar de
  // conta", or "Adicionar conta" by password): giving up the code should
  // not mean signing in to it again.
  const [wayBack, setWayBack] = useState<DeviceAccount | null>(null);
  const [owing, setOwing] = useState<string | null>(null);
  // The account owing the code, named under the title: undefined while the
  // list is read, null when it cannot be told. Only for a session owing its
  // code, which is the list's active account; a sign-in still waiting for
  // its code has no session, and the active one, if any, is somebody else.
  const [confirming, setConfirming] = useState<
    DeviceAccount | null | undefined
  >(undefined);

  useEffect(() => {
    let live = true;
    listDeviceAccounts()
      .then((answer) => {
        if (!live) return;
        const active =
          answer.accounts.find((account) => account.active) ?? null;
        setWayBack(wayBackAccount(answer.accounts));
        setOwing(active?.handle ?? null);
        setConfirming(active);
      })
      // No list (an older server while a deploy rolls): no way back offered,
      // and no account named.
      .catch(() => {
        if (live) setConfirming(null);
      });
    return () => {
      live = false;
    };
  }, []);

  // A refused code is cleared, and the keyboard goes back to where the next
  // one is typed, rather than staying on a button that is now disabled. One
  // sent past the limit is kept, and the keyboard goes back to it, so Enter
  // sends it again.
  useEffect(() => {
    if (problem !== "wrong" && problem !== "failed" && problem !== "busy")
      return;
    if (method === "totp") otp.current?.focus();
    else recovery.current?.focus();
  }, [problem, method]);

  async function verify(submitted: string) {
    const ready =
      method === "totp" ? /^\d{6}$/.test(submitted) : isRecoveryCode(submitted);
    if (pending || !ready) return;
    setPending(true);
    setProblem(null);
    const trust = canTrustDevice && trustDevice;
    try {
      const { error } =
        method === "totp"
          ? await authClient.twoFactor.verifyTotp({
              code: submitted,
              trustDevice: trust,
            })
          : await authClient.twoFactor.verifyBackupCode({
              code: submitted,
              trustDevice: trust,
            });
      // A code sent past the limit was never checked: it is kept, and the
      // message says to wait rather than that it was wrong.
      if (error?.status === 429) {
        setProblem("busy");
        setPending(false);
        return;
      }
      // The code was right, but this browser already holds the most
      // accounts it may: the sign-in was refused, not the code.
      if (error?.code === DEVICE_ACCOUNTS_FULL) {
        setCode("");
        setProblem("full");
        setPending(false);
        return;
      }
      if (error) {
        setCode("");
        setProblem("wrong");
        setPending(false);
        return;
      }
      // Still pending while the next page loads: nothing here can be sent
      // twice.
      window.location.replace(safeInternalNext(searchParams.get("next"), lang));
    } catch {
      setProblem("failed");
      setPending(false);
    }
  }

  /**
   * Gives this account up, and only it: a sign-in still waiting for its code
   * is abandoned ("Entrar com outra conta"), and a session owing its code is
   * signed out of this browser ("Sair da conta", as in the account menu).
   * Any other account in the browser stays, for the sign-in page to offer,
   * where signing out used to take them all.
   */
  async function signOut() {
    setPending(true);
    setProblem(null);
    try {
      await leaveDeviceAccount({ then: "none" });
      window.location.replace(`/${lang}/login`);
    } catch {
      setProblem("sign_out");
      setPending(false);
    }
  }

  /**
   * "Continuar como @a": a switch back, so no password; this account stays
   * in the browser, owing its code until the next switch into it.
   */
  async function goBack() {
    if (pending || !wayBack) return;
    setPending(true);
    setProblem(null);
    try {
      const answer = await switchDeviceAccount(wayBack.handle);
      rememberWayBack(owing);
      window.location.replace(
        afterSwitch(
          lang,
          safeInternalNext(searchParams.get("next"), lang),
          answer.account.second_factor_owed,
        ),
      );
    } catch {
      setProblem("way_back");
      setPending(false);
    }
  }

  const ready = method === "totp" ? /^\d{6}$/.test(code) : isRecoveryCode(code);
  const message =
    problem === "wrong"
      ? method === "totp"
        ? tri(
            lang,
            "Código inválido ou expirado. Confira o aplicativo e tente de novo.",
            "Invalid or expired code. Check your app and try again.",
            "Código inválido o caducado. Revisa la aplicación e inténtalo de nuevo.",
          )
        : tri(
            lang,
            "Esse código de recuperação não foi aceito. Confira o que digitou ou use outro.",
            "That recovery code was not accepted. Check what you typed or use another one.",
            "Ese código de recuperación no fue aceptado. Revisa lo que escribiste o usa otro.",
          )
      : problem === "full"
        ? switchText.full
        : problem === "busy"
          ? tri(
              lang,
              "Muitas tentativas seguidas. Espere alguns segundos e tente de novo.",
              "Too many tries in a row. Wait a few seconds and try again.",
              "Demasiados intentos seguidos. Espera unos segundos y vuelve a intentarlo.",
            )
          : problem === "failed"
            ? tri(
                lang,
                "Não foi possível verificar. Tente novamente.",
                "Could not verify. Try again.",
                "No se pudo verificar. Inténtalo de nuevo.",
              )
            : problem === "sign_out"
              ? tri(
                  lang,
                  "Não foi possível sair. Tente novamente.",
                  "Could not sign out. Try again.",
                  "No se pudo cerrar la sesión. Inténtalo de nuevo.",
                )
              : problem === "way_back"
                ? switchText.switchFailed
                : null;
  const describedBy = message ? "mfa-help mfa-problem" : "mfa-help";

  return (
    <section className={mfaCardClass} aria-labelledby="mfa-title">
      <span
        className={dialogMarkClass({ className: "size-14 rounded-14" })}
        aria-hidden
      >
        <ShieldCheck size={26} />
      </span>
      <h1
        id="mfa-title"
        className="m-0 mt-5 text-24 leading-tight font-[650] tracking-[-0.03em] text-pretty text-fg"
      >
        {tri(
          lang,
          "Confirme que é você",
          "Confirm it's you",
          "Confirma que eres tú",
        )}
      </h1>
      {signedIn && confirming !== null && (
        <ConfirmingAccount account={confirming} lang={lang} />
      )}
      {/* Held to two lines, so switching the method does not move the
          code up or down, and the route's skeleton has the same height. */}
      <p
        id="mfa-help"
        className="m-0 mt-2 min-h-[2lh] max-w-[340px] text-13 leading-relaxed text-pretty text-dim"
      >
        {method === "totp"
          ? tri(
              lang,
              "Digite o código de seis dígitos do seu aplicativo autenticador.",
              "Enter the six-digit code from your authenticator app.",
              "Escribe el código de seis dígitos de tu aplicación de autenticación.",
            )
          : tri(
              lang,
              "Use um dos códigos de recuperação que você guardou. Cada um vale uma vez.",
              "Use one of the recovery codes you saved. Each one works once.",
              "Usa uno de los códigos de recuperación que guardaste. Cada uno sirve una vez.",
            )}
      </p>
      <RadioGroup
        className={pickerClass}
        value={method}
        onValueChange={(value) => {
          setMethod(value as Method);
          setCode("");
          setProblem(null);
        }}
        disabled={pending}
        aria-label={tri(
          lang,
          "Como confirmar",
          "How to confirm",
          "Cómo confirmar",
        )}
      >
        <RadioGroupItem value="totp" className={optionItemClass}>
          <span className={optionClass}>
            <Smartphone size={15} aria-hidden />
            {tri(lang, "Autenticador", "Authenticator", "Autenticador")}
          </span>
        </RadioGroupItem>
        <RadioGroupItem value="backup" className={optionItemClass}>
          <span className={optionClass}>
            <KeyRound size={15} aria-hidden />
            {tri(lang, "Recuperação", "Recovery", "Recuperación")}
          </span>
        </RadioGroupItem>
      </RadioGroup>
      <form
        className="mt-6 flex w-full min-w-0 flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void verify(code);
        }}
      >
        {/* Before the code, not under it: the sixth digit sends the form,
            so a box ticked after typing would never be read. Centred as a
            whole; a label that wraps keeps its lines beside the box. */}
        {canTrustDevice && (
          <label className="flex cursor-pointer items-center justify-center gap-2.5 text-left text-12 text-dim">
            <Checkbox
              checked={trustDevice}
              onCheckedChange={setTrustDevice}
              disabled={pending}
            />
            {tri(
              lang,
              "Confiar neste dispositivo por 30 dias",
              "Trust this device for 30 days",
              "Confiar en este dispositivo durante 30 días",
            )}
          </label>
        )}
        <div className="flex min-w-0 flex-col gap-2.5">
          {method === "totp" ? (
            <OtpInput
              ref={otp}
              lang={lang}
              value={code}
              onChange={(value) => {
                setCode(value);
                if (problem !== "sign_out") setProblem(null);
              }}
              onComplete={(value) => void verify(value)}
              label={tri(
                lang,
                "Código de seis dígitos",
                "Six-digit code",
                "Código de seis dígitos",
              )}
              describedBy={describedBy}
              disabled={pending}
              invalid={wrong}
              autoFocus
            />
          ) : (
            <input
              ref={recovery}
              value={code}
              onChange={(event) => {
                setCode(formatRecoveryCode(event.target.value));
                if (problem !== "sign_out") setProblem(null);
              }}
              aria-label={tri(
                lang,
                "Código de recuperação",
                "Recovery code",
                "Código de recuperación",
              )}
              aria-describedby={describedBy}
              aria-invalid={wrong || undefined}
              placeholder="xxxxx-xxxxx"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={11}
              disabled={pending}
              className={recoveryFieldClass}
              data-ui
              autoFocus
            />
          )}
          {/* Centred as a whole, like the trust row: a message that wraps
              keeps its lines beside the icon, left-aligned, rather than
              centred away from it. */}
          {message && (
            <p
              id="mfa-problem"
              role="alert"
              className="m-0 flex items-start justify-center gap-1.5 text-left text-12 leading-normal text-pretty text-danger"
            >
              <AlertTriangle
                className="mt-0.5 flex-none"
                size={14}
                aria-hidden
              />
              <span className="min-w-0">{message}</span>
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={pending || !ready}
          className={dialogActionClass({
            tone: "primary",
            className: "w-full",
          })}
          data-ui
        >
          {pending && <LoaderCircle className="spin" size={16} aria-hidden />}
          {tri(
            lang,
            "Verificar e continuar",
            "Verify and continue",
            "Verificar y continuar",
          )}
        </button>
      </form>
      <div className="mt-5 flex w-full flex-wrap justify-center gap-x-2 gap-y-1 border-t border-line pt-4">
        {wayBack && (
          <button
            type="button"
            onClick={goBack}
            disabled={pending}
            className={footerButtonClass}
            data-way-back
            data-ui
          >
            <ArrowLeftRight size={14} aria-hidden />
            <span className="min-w-0 truncate">
              {switchText.continueAs(
                accountHandle(wayBack) ?? accountName(wayBack),
              )}
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={signOut}
          disabled={pending}
          className={footerButtonClass}
          data-ui
        >
          <LogOut size={14} aria-hidden />
          {signedIn
            ? uiText(lang).signOut
            : tri(
                lang,
                "Entrar com outra conta",
                "Use another account",
                "Usar otra cuenta",
              )}
        </button>
      </div>
    </section>
  );
}

/**
 * Whose code it is: with several accounts in one browser, the card named the
 * way back ("Continuar como @a") but not the account it asked about, so the
 * person could not tell whose authenticator to open. Its picture and
 * @username, as the account menu already lists it; until the list arrives,
 * a placeholder of the same height, as the route's skeleton draws it.
 */
export function ConfirmingAccount({
  account,
  lang,
}: {
  account: DeviceAccount | undefined;
  lang: UiLang;
}) {
  if (!account) return <MfaAccountPlaceholder />;
  return (
    <p className={mfaAccountClass} data-confirming-account>
      <AccountAvatar account={account} size="xs" />
      <span className="sr-only">
        {tri(lang, "Conta:", "Account:", "Cuenta:")}{" "}
      </span>
      <span className="min-w-0 truncate">
        {accountHandle(account) ?? accountName(account)}
      </span>
    </p>
  );
}
