"use client";

import { tabBarClass, tabClass } from "@/components/ui/tabs";

import { Checkbox } from "@/components/ui/checkbox";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Fingerprint, LoaderCircle, MailCheck } from "lucide-react";
import { IconTile } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import type { Dictionary, Locale } from "@/shared/i18n/dictionaries";
import { authClient } from "@/integrations/better-auth/client";
import { emailSchema, safeInternalNext } from "@/features/auth/auth-validation";
import { DiscordIcon, GoogleIcon, TwitchIcon } from "./provider-icons";
import { AuthTurnstile } from "./turnstile";
import { tri, uiText } from "@/shared/i18n/ui-text";
import {
  rememberSignInMethod,
  useLastSignInMethod,
} from "@/features/auth/last-sign-in-method";
import { DEVICE_ACCOUNTS_FULL } from "@/integrations/better-auth/cookies";
import { accountSwitchText } from "@/features/auth/account-switch-text";

const providers = [
  ["google", "Google", GoogleIcon],
  ["discord", "Discord", DiscordIcon],
  ["twitch", "Twitch", TwitchIcon],
] as const;

type Mode = "signin" | "signup" | "forgot" | "check-email";
type Provider = "google" | "discord" | "twitch";
type FieldName = "email" | "password" | "confirmPassword" | "terms";
type FieldErrors = Partial<Record<FieldName, string>>;

export function LoginPanel({
  lang,
  dictionary: d,
  addAccount = false,
  savedAccounts = null,
}: {
  lang: Locale;
  dictionary: Dictionary;
  /**
   * "Adicionar conta" (/login?add=1): somebody already signed in brings
   * another account into this browser.
   */
  addAccount?: boolean;
  /** "Continuar como @a", for accounts the browser holds with none active. */
  savedAccounts?: ReactNode;
}) {
  const t = uiText(lang);
  const switchText = accountSwitchText(lang);
  const router = useRouter();
  const searchParams = useSearchParams();
  // Which button this browser used last time. Four identical provider buttons
  // are a coin flip for anyone who signed up a year ago, and picking the wrong
  // one makes a second account holding none of their entries. Not while
  // adding an account: the hint is the browser's, and it would point at the
  // way the account already here signed in.
  const rememberedMethod = useLastSignInMethod();
  const lastMethod = addAccount ? null : rememberedMethod;
  const lastUsedLabel = tri(
    lang,
    "usado por último",
    "last used",
    "usado por última vez",
  );
  const [mode, setMode] = useState<Mode>(
    searchParams.get("mode") === "signup"
      ? "signup"
      : searchParams.get("mode") === "forgot"
        ? "forgot"
        : "signin",
  );
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => {
    const failure = searchParams.get("error");
    // A provider's sign-in refused for want of room lands back here.
    if (failure === DEVICE_ACCOUNTS_FULL.toLowerCase()) return switchText.full;
    return failure ? d.auth.callbackError : null;
  });
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [cooldown, setCooldown] = useState(false);
  const turnstile = useRef<TurnstileInstance>(null);
  const copy = {
    signin: tri(lang, "Entrar", "Sign in", "Entrar"),
    signup: tri(lang, "Criar conta", "Create account", "Crear cuenta"),
    forgot: tri(
      lang,
      "Esqueci a senha",
      "Forgot password",
      "Olvidé mi contraseña",
    ),
    signinDescription: tri(
      lang,
      "Acesse sua biblioteca e continue de onde parou.",
      "Access your library and continue where you left off.",
      "Accede a tu biblioteca y continúa donde lo dejaste.",
    ),
    signupDescription: tri(
      lang,
      "Crie sua conta e comece a organizar seus jogos.",
      "Create your account and start organizing your games.",
      "Crea tu cuenta y empieza a organizar tus juegos.",
    ),
    forgotDescription: tri(
      lang,
      "Digite seu e-mail para receber o link de recuperação.",
      "Enter your email to receive a recovery link.",
      "Introduce tu correo para recibir el enlace de recuperación.",
    ),
    continueWith: tri(lang, "Continue com", "Continue with", "Continuar con"),
    forgotLink: tri(
      lang,
      "Esqueceu a senha?",
      "Forgot your password?",
      "¿Olvidaste tu contraseña?",
    ),
    continueWithEmail: tri(
      lang,
      "ou continue com e-mail",
      "or continue with email",
      "o continúa con correo",
    ),
    email: tri(lang, "E-mail", "Email", "Correo electrónico"),
    password: t.password,
    confirm: tri(
      lang,
      "Confirmar senha",
      "Confirm password",
      "Confirmar contraseña",
    ),
    submitSignin: tri(
      lang,
      "Entrar com e-mail",
      "Sign in with email",
      "Entrar con correo",
    ),
    submitSignup: tri(
      lang,
      "Criar minha conta",
      "Create my account",
      "Crear mi cuenta",
    ),
    submitForgot: tri(
      lang,
      "Enviar link de recuperação",
      "Send recovery link",
      "Enviar enlace de recuperación",
    ),
    terms: tri(
      lang,
      "Aceito os Termos de Uso e a Política de Privacidade.",
      "I accept the Terms of Use and Privacy Policy.",
      "Acepto los Términos de Uso y la Política de Privacidad.",
    ),
    invalid: tri(
      lang,
      "Confira os dados informados e tente novamente.",
      "Check the information and try again.",
      "Revisa los datos e inténtalo de nuevo.",
    ),
    emailRequired: tri(
      lang,
      "Informe seu e-mail.",
      "Enter your email address.",
      "Indica tu correo electrónico.",
    ),
    emailInvalid: tri(
      lang,
      "Digite um e-mail válido, como nome@exemplo.com.",
      "Enter a valid email, such as name@example.com.",
      "Escribe un correo válido, como nombre@ejemplo.com.",
    ),
    passwordRequired: tri(
      lang,
      "Informe sua senha.",
      "Enter your password.",
      "Indica tu contraseña.",
    ),
    passwordShort: tri(
      lang,
      "A senha precisa ter pelo menos 8 caracteres.",
      "Password must be at least 8 characters.",
      "La contraseña debe tener al menos 8 caracteres.",
    ),
    passwordLong: tri(
      lang,
      "A senha pode ter no máximo 72 caracteres.",
      "Password can have at most 72 characters.",
      "La contraseña puede tener como máximo 72 caracteres.",
    ),
    passwordLetter: tri(
      lang,
      "Inclua pelo menos uma letra.",
      "Include at least one letter.",
      "Incluye al menos una letra.",
    ),
    passwordNumber: tri(
      lang,
      "Inclua pelo menos um número.",
      "Include at least one number.",
      "Incluye al menos un número.",
    ),
    passwordRules: tri(
      lang,
      "Use de 8 a 72 caracteres, com pelo menos uma letra e um número.",
      "Use 8–72 characters with at least one letter and one number.",
      "Usa de 8 a 72 caracteres, con al menos una letra y un número.",
    ),
    confirmRequired: tri(
      lang,
      "Confirme sua senha.",
      "Confirm your password.",
      "Confirma tu contraseña.",
    ),
    termsRequired: tri(
      lang,
      "Você precisa aceitar os Termos de Uso e a Política de Privacidade.",
      "You must accept the Terms of Use and Privacy Policy.",
      "Debes aceptar los Términos de Uso y la Política de Privacidad.",
    ),
    invalidCredentials: tri(
      lang,
      "E-mail ou senha incorretos.",
      "Incorrect email or password.",
      "Correo o contraseña incorrectos.",
    ),
    captchaFailed: tri(
      lang,
      "A verificação de segurança expirou ou falhou. Faça-a novamente.",
      "The security check expired or failed. Complete it again.",
      "La verificación de seguridad expiró o falló. Vuelve a completarla.",
    ),
    signupDisabled: tri(
      lang,
      "Novos cadastros estão temporariamente indisponíveis.",
      "New registrations are temporarily unavailable.",
      "Los nuevos registros no están disponibles temporalmente.",
    ),
    network: tri(
      lang,
      "Não foi possível conectar ao serviço. Verifique sua conexão e tente novamente.",
      "Could not connect to the service. Check your connection and try again.",
      "No se pudo conectar al servicio. Revisa tu conexión e inténtalo de nuevo.",
    ),
    captcha: tri(
      lang,
      "Conclua a verificação de segurança.",
      "Complete the security check.",
      "Completa la verificación de seguridad.",
    ),
    mismatch: tri(
      lang,
      "As senhas não coincidem.",
      "Passwords do not match.",
      "Las contraseñas no coinciden.",
    ),
    genericRecovery: tri(
      lang,
      "Se existir uma conta para este e-mail, enviaremos um link de recuperação.",
      "If an account exists for this email, we will send a recovery link.",
      "Si existe una cuenta para este correo, enviaremos un enlace de recuperación.",
    ),
    checkTitle: tri(
      lang,
      "Confira seu e-mail",
      "Check your email",
      "Revisa tu correo",
    ),
    checkBody: tri(
      lang,
      "Se o cadastro puder ser concluído, você receberá um link de confirmação.",
      "If registration can be completed, you will receive a confirmation link.",
      "Si el registro se puede completar, recibirás un enlace de confirmación.",
    ),
    resend: tri(
      lang,
      "Reenviar confirmação",
      "Resend confirmation",
      "Reenviar confirmación",
    ),
    resent: tri(
      lang,
      "Se aplicável, uma nova confirmação foi enviada.",
      "If applicable, a new confirmation was sent.",
      "Si corresponde, se envió una nueva confirmación.",
    ),
    unconfirmed: tri(
      lang,
      "Confirme seu e-mail antes de entrar.",
      "Confirm your email before signing in.",
      "Confirma tu correo antes de entrar.",
    ),
    rate: tri(
      lang,
      "Muitas tentativas. Aguarde um pouco e tente novamente.",
      "Too many attempts. Wait a moment and try again.",
      "Demasiados intentos. Espera un momento e inténtalo de nuevo.",
    ),
  };

  function resetCaptcha() {
    setCaptchaToken(null);
    turnstile.current?.reset();
  }
  function changeMode(next: Mode) {
    setMode(next);
    setError(null);
    setMessage(null);
    setFieldErrors({});
    resetCaptcha();
  }

  function clearFieldError(field: FieldName) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function validateFields(data: FormData) {
    const errors: FieldErrors = {};
    const submittedEmail = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const confirmation = String(data.get("confirmPassword") || "");

    if (!submittedEmail) errors.email = copy.emailRequired;
    else if (!emailSchema.safeParse(submittedEmail).success)
      errors.email = copy.emailInvalid;

    if (mode !== "forgot") {
      if (!password) errors.password = copy.passwordRequired;
      else if (mode === "signup") {
        if (password.length < 8) errors.password = copy.passwordShort;
        else if (password.length > 72) errors.password = copy.passwordLong;
        else if (!/[a-zA-Z]/.test(password))
          errors.password = copy.passwordLetter;
        else if (!/[0-9]/.test(password)) errors.password = copy.passwordNumber;
      }
    }

    if (mode === "signup") {
      if (!confirmation) errors.confirmPassword = copy.confirmRequired;
      else if (password !== confirmation)
        errors.confirmPassword = copy.mismatch;
      if (data.get("terms") !== "on") errors.terms = copy.termsRequired;
    }

    return { errors, submittedEmail, password };
  }

  function authErrorMessage(authError: { code?: string; status?: number }) {
    if (
      authError.status === 429 ||
      authError.code?.toLowerCase().includes("rate_limit")
    )
      return copy.rate;
    switch (authError.code) {
      case DEVICE_ACCOUNTS_FULL:
        return switchText.full;
      case "EMAIL_NOT_VERIFIED":
      case "PROVIDER_EMAIL_NOT_VERIFIED":
        return copy.unconfirmed;
      case "INVALID_EMAIL_OR_PASSWORD":
        return copy.invalidCredentials;
      case "CAPTCHA_VERIFICATION_FAILED":
        return copy.captchaFailed;
      case "SIGN_UP_DISABLED":
        return copy.signupDisabled;
      case "INVALID_PASSWORD":
        return copy.passwordRules;
      default:
        return copy.invalid;
    }
  }

  async function signInWithOAuth(provider: Provider, label: string) {
    setPending(provider);
    setError(null);
    const next = safeInternalNext(searchParams.get("next"), lang);
    const redirectTo = `${window.location.origin}/${lang}/auth/callback?next=${encodeURIComponent(next)}`;
    try {
      const { error: authError } = await authClient.signIn.social({
        provider,
        callbackURL: redirectTo,
        errorCallbackURL: `${window.location.origin}/${lang}/login?error=oauth&next=${encodeURIComponent(next)}`,
      });
      if (authError) {
        setError(d.auth.oauthError.replace("{provider}", label));
        setPending(null);
      }
    } catch {
      setError(copy.network);
      setPending(null);
    }
  }

  async function signInWithPasskey() {
    setError(null);
    if (!captchaToken) {
      setError(copy.captcha);
      return;
    }
    if (!("PublicKeyCredential" in window)) {
      setError(d.auth.passkeyUnsupported);
      return;
    }
    setPending("passkey");
    try {
      const { error: authError } = await authClient.signIn.passkey({
        fetchOptions: { headers: { "x-captcha-response": captchaToken } },
      });
      if (!authError) {
        rememberSignInMethod("passkey");
        // A full load: the callback is a route handler that answers with a
        // redirect (to the second factor when the account owes one), not a
        // page the client router can render. Replace, so going back does not
        // land on the sign-in form again.
        window.location.replace(
          `/${lang}/auth/callback?next=${encodeURIComponent(safeInternalNext(searchParams.get("next"), lang))}`,
        );
        return;
      }
      const errorCode = "code" in authError ? authError.code : undefined;
      setError(
        errorCode === DEVICE_ACCOUNTS_FULL
          ? switchText.full
          : errorCode === "CAPTCHA_VERIFICATION_FAILED"
            ? copy.captchaFailed
            : ("status" in authError && authError.status === 429) ||
                errorCode?.includes("RATE_LIMIT")
              ? copy.rate
              : errorCode === "PASSKEY_DISABLED"
                ? d.auth.passkeyDisabled
                : d.auth.passkeyCancelled,
      );
    } catch {
      setError(copy.network);
    } finally {
      setPending(null);
      resetCaptcha();
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const data = new FormData(event.currentTarget);
    const { errors, submittedEmail, password } = validateFields(data);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    if (!captchaToken) {
      setError(copy.captcha);
      return;
    }
    setPending(mode);
    try {
      if (mode === "signin") {
        const { data: signedIn, error: authError } =
          await authClient.signIn.email({
            email: submittedEmail,
            password,
            fetchOptions: { headers: { "x-captcha-response": captchaToken } },
          });
        if (authError) {
          setError(authErrorMessage(authError));
          return;
        }
        rememberSignInMethod("email");
        const destination = safeInternalNext(searchParams.get("next"), lang);
        const onward =
          signedIn &&
          "twoFactorRedirect" in signedIn &&
          signedIn.twoFactorRedirect
            ? `/${lang}/auth/mfa?next=${encodeURIComponent(destination)}`
            : destination;
        // An added account takes over a page that was drawn for another
        // one, menus and all: a full load starts every part of it over.
        if (addAccount) {
          window.location.replace(onward);
          return;
        }
        router.replace(onward);
        router.refresh();
      } else if (mode === "signup") {
        // The link in the verification email goes through the callback,
        // which sends a new account to onboarding; the destination rides
        // along for an account that already has a profile.
        const redirect = `${window.location.origin}/${lang}/auth/callback?next=${encodeURIComponent(safeInternalNext(searchParams.get("next"), lang))}`;
        const { error: authError } = await authClient.signUp.email({
          email: submittedEmail,
          password,
          name: "",
          callbackURL: redirect,
          fetchOptions: { headers: { "x-captcha-response": captchaToken } },
        });
        if (authError) {
          setError(authErrorMessage(authError));
          return;
        }
        setEmail(submittedEmail);
        setMode("check-email");
      } else {
        const { error: authError } = await authClient.requestPasswordReset({
          email: submittedEmail,
          redirectTo: `${window.location.origin}/${lang}/auth/reset-password`,
          fetchOptions: { headers: { "x-captcha-response": captchaToken } },
        });
        if (
          authError?.status === 429 ||
          authError?.code?.includes("rate_limit")
        ) {
          setError(copy.rate);
          return;
        }
        setMessage(copy.genericRecovery);
      }
    } catch {
      setError(copy.network);
    } finally {
      setPending(null);
      resetCaptcha();
    }
  }

  async function resend() {
    if (cooldown) return;
    setPending("resend");
    setError(null);
    if (!captchaToken) {
      setError(copy.captcha);
      setPending(null);
      return;
    }
    try {
      const { error: resendError } = await authClient.sendVerificationEmail({
        email,
        callbackURL: `${window.location.origin}/${lang}/auth/callback?next=${encodeURIComponent(safeInternalNext(searchParams.get("next"), lang))}`,
        fetchOptions: { headers: { "x-captcha-response": captchaToken } },
      });
      if (resendError) {
        setError(authErrorMessage(resendError));
        return;
      }
      setMessage(copy.resent);
      setCooldown(true);
      window.setTimeout(() => setCooldown(false), 60_000);
    } catch {
      setMessage(copy.resent);
    } finally {
      setPending(null);
      resetCaptcha();
    }
  }

  if (mode === "check-email")
    return (
      <section
        className="flex w-full flex-col items-center gap-5 rounded-16 border border-line bg-panel p-6 text-center sm:p-8"
        aria-live="polite"
      >
        <IconTile icon={MailCheck} size="lg" />
        <div className="flex flex-col gap-2">
          <h1 className="text-[1.75rem] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
            {copy.checkTitle}
          </h1>
          <p className="text-14 leading-relaxed text-dim">{copy.checkBody}</p>
        </div>
        <div className="w-full">
          <AuthTurnstile
            ref={turnstile}
            language={lang}
            onToken={setCaptchaToken}
          />
        </div>
        <button
          type="button"
          className={submitClass}
          onClick={resend}
          disabled={pending !== null || cooldown}
          data-ui
        >
          {pending === "resend" && <LoaderCircle className="spin" size={18} />}
          {cooldown ? "60s" : copy.resend}
        </button>
        {message && (
          <div className={successClass} role="status">
            {message}
          </div>
        )}
        <button
          type="button"
          className={inlineLinkClass}
          onClick={() => changeMode("signin")}
          data-ui
        >
          {copy.signin}
        </button>
      </section>
    );

  const showProviders = mode === "signin" || mode === "signup";

  return (
    <section
      className="flex w-full flex-col gap-6 rounded-16 border border-line bg-panel p-5 sm:p-8"
      aria-labelledby="login-title"
    >
      <div className={tabBarClass()} role="tablist" aria-label={d.auth.title}>
        {(["signin", "signup"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={mode === tab}
            className={tabClass({ fill: true })}
            data-ui
            tabIndex={
              mode === tab || (mode === "forgot" && tab === "signin") ? 0 : -1
            }
            onClick={() => changeMode(tab)}
          >
            {tab === "signin" ? copy.signin : copy.signup}
          </button>
        ))}
      </div>

      <header className="flex flex-col gap-2">
        <h1
          id="login-title"
          className="text-[1.875rem] leading-[1.08] font-[740] tracking-[-0.04em] text-balance text-fg"
        >
          {mode === "signin"
            ? addAccount
              ? switchText.addAccountTitle
              : copy.signin
            : mode === "signup"
              ? copy.signup
              : copy.forgot}
        </h1>
        <p className="text-14 leading-relaxed text-dim">
          {mode === "signin"
            ? addAccount
              ? switchText.addAccountDescription
              : copy.signinDescription
            : mode === "signup"
              ? copy.signupDescription
              : copy.forgotDescription}
        </p>
      </header>

      {mode === "signin" && savedAccounts && (
        <div className="flex flex-col gap-4">
          {savedAccounts}
          <Divider>{switchText.orAnotherAccount}</Divider>
        </div>
      )}

      {showProviders && (
        <div className="flex flex-col gap-4">
          <div
            className="grid grid-cols-3 gap-2"
            role="group"
            aria-label={copy.continueWith}
          >
            {providers.map(([provider, label, Icon]) => (
              <button
                type="button"
                key={provider}
                data-provider={provider}
                onClick={() => signInWithOAuth(provider, label)}
                disabled={pending !== null}
                data-last-used={lastMethod === provider ? "true" : undefined}
                className={cn(
                  "relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-10 border border-line bg-raised px-2 py-2.5 text-12 font-semibold text-fg transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-row sm:gap-2",
                  lastMethod === provider && "border-brand/45",
                )}
                data-ui
                // Part of the name, not decoration: a badge only somebody
                // looking at the screen can see would leave the person using a
                // reader with the same identical buttons.
                aria-label={
                  lastMethod === provider
                    ? `${copy.continueWith} ${label} (${lastUsedLabel})`
                    : `${copy.continueWith} ${label}`
                }
              >
                {pending === provider ? (
                  <LoaderCircle className="spin" size={20} />
                ) : (
                  <Icon
                    className={cn(
                      "flex-none",
                      provider === "discord" && "text-[#5865f2]",
                      provider === "twitch" && "text-[#9146ff]",
                    )}
                  />
                )}
                <span>{label}</span>
                {lastMethod === provider && (
                  <em className={cn(lastUsedClass, "absolute -top-2 right-2")}>
                    {lastUsedLabel}
                  </em>
                )}
              </button>
            ))}
          </div>
          <Divider>
            {copy.continueWithEmail}
            {/* On the divider rather than on the submit button: the form below
                is where an email sign-in happens, and the button says "sign
                in", not which method it is. */}
            {lastMethod === "email" && mode === "signin" && (
              <em className={lastUsedClass}>{lastUsedLabel}</em>
            )}
          </Divider>
        </div>
      )}

      {error && (
        <div
          className="rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-danger"
          role="alert"
        >
          {error}
        </div>
      )}

      {message && (
        <div className={successClass} role="status">
          {message}
        </div>
      )}

      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <label className={labelClass}>
          {copy.email}
          <input
            className={inputClass}
            name="email"
            type="email"
            placeholder={tri(
              lang,
              "voce@exemplo.com",
              "you@example.com",
              "tu@ejemplo.com",
            )}
            autoComplete="email"
            required
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "email-error" : undefined}
            onChange={() => clearFieldError("email")}
          />
          {fieldErrors.email && (
            <span className={fieldErrorClass} id="email-error">
              {fieldErrors.email}
            </span>
          )}
        </label>

        {mode !== "forgot" && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <label className={labelClass} htmlFor="login-password">
                {copy.password}
              </label>
              {mode === "signin" && (
                <button
                  type="button"
                  className={inlineLinkClass}
                  onClick={() => changeMode("forgot")}
                  data-ui
                >
                  {copy.forgotLink}
                </button>
              )}
            </div>
            <input
              id="login-password"
              className={inputClass}
              name="password"
              type="password"
              placeholder={
                mode === "signup"
                  ? tri(
                      lang,
                      "Crie uma senha",
                      "Create a password",
                      "Crea una contraseña",
                    )
                  : tri(lang, "Sua senha", "Your password", "Tu contraseña")
              }
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
              required
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password
                  ? "password-error"
                  : mode === "signup"
                    ? "password-hint"
                    : undefined
              }
              onChange={() => clearFieldError("password")}
            />

            {mode === "signup" && !fieldErrors.password && (
              <span
                className="text-12 leading-snug text-muted"
                id="password-hint"
              >
                {copy.passwordRules}
              </span>
            )}

            {fieldErrors.password && (
              <span className={fieldErrorClass} id="password-error">
                {fieldErrors.password}
              </span>
            )}
          </div>
        )}

        {mode === "signup" && (
          <>
            <label className={labelClass}>
              {copy.confirm}
              <input
                className={inputClass}
                name="confirmPassword"
                type="password"
                placeholder={tri(
                  lang,
                  "Repita a senha",
                  "Repeat the password",
                  "Repite la contraseña",
                )}
                autoComplete="new-password"
                required
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={
                  fieldErrors.confirmPassword ? "confirm-error" : undefined
                }
                onChange={() => clearFieldError("confirmPassword")}
              />
              {fieldErrors.confirmPassword && (
                <span className={fieldErrorClass} id="confirm-error">
                  {fieldErrors.confirmPassword}
                </span>
              )}
            </label>

            <div className="flex flex-col gap-1.5">
              <label className="flex cursor-pointer items-start gap-2.5 text-13 leading-relaxed text-dim">
                <Checkbox
                  className="mt-0.5"
                  name="terms"
                  required
                  aria-invalid={Boolean(fieldErrors.terms)}
                  aria-describedby={
                    fieldErrors.terms ? "terms-error" : undefined
                  }
                  onCheckedChange={() => clearFieldError("terms")}
                />
                <span>{copy.terms}</span>
              </label>
              {fieldErrors.terms && (
                <span className={fieldErrorClass} id="terms-error">
                  {fieldErrors.terms}
                </span>
              )}
            </div>
          </>
        )}

        <AuthTurnstile
          ref={turnstile}
          language={lang}
          onToken={setCaptchaToken}
        />

        <button
          type="submit"
          className={submitClass}
          disabled={pending !== null}
          data-ui
        >
          {pending === mode && <LoaderCircle className="spin" size={18} />}
          {mode === "signin"
            ? copy.submitSignin
            : mode === "signup"
              ? copy.submitSignup
              : copy.submitForgot}
        </button>
      </form>

      {mode === "signin" && (
        <div className="flex flex-col gap-4">
          <Divider>{d.auth.otherMethods}</Divider>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-3.5 rounded-12 border border-line bg-raised p-3 text-left transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-brand/45 hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            onClick={signInWithPasskey}
            disabled={pending !== null}
            data-last-used={lastMethod === "passkey" ? "true" : undefined}
            data-ui
          >
            <span className="grid size-11 flex-none place-items-center rounded-10 border border-brand/25 bg-brand-wash text-brand-bright">
              {pending === "passkey" ? (
                <LoaderCircle className="spin" size={21} />
              ) : (
                <Fingerprint size={22} />
              )}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <strong className="flex flex-wrap items-center gap-2 text-14 font-semibold text-fg">
                {d.auth.passkeyLabel}
                {lastMethod === "passkey" && (
                  <em className={lastUsedClass}>{lastUsedLabel}</em>
                )}
              </strong>
              <small className="text-12 leading-snug text-dim">
                {d.auth.passkeyHint}
              </small>
            </span>
          </button>
        </div>
      )}

      <p className="text-center text-12 leading-relaxed text-muted">
        {d.auth.legalPrefix}{" "}
        <Link className={legalLinkClass} href={`/${lang}/legal/terms`} data-ui>
          {d.legal.terms}
        </Link>{" "}
        {d.auth.and}{" "}
        <Link
          className={legalLinkClass}
          href={`/${lang}/legal/privacy`}
          data-ui
        >
          {d.legal.privacy}
        </Link>
        .
      </p>
    </section>
  );
}

/** A rule with a few words in the middle, between ways of signing in. */
function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-12 text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
      <span className="flex items-center gap-2">{children}</span>
    </div>
  );
}

const labelClass = "flex flex-col gap-2 text-12 font-semibold text-dim";

const inputClass =
  "h-11 w-full rounded-10 border border-field bg-inset px-3.5 text-14 font-normal text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-invalid:border-danger";

const fieldErrorClass = "text-12 font-medium text-danger";

const submitClass =
  "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-10 bg-brand px-4 text-14 font-semibold text-white transition-[background-color,transform] duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const successClass =
  "w-full rounded-10 border border-success/30 bg-success/10 px-3.5 py-2.5 text-13 leading-relaxed text-success";

const inlineLinkClass =
  "cursor-pointer border-0 bg-transparent p-0 text-12 font-semibold text-brand-bright hover:underline focus-visible:underline";

const legalLinkClass =
  "text-dim underline decoration-(--underline-quiet) underline-offset-3 hover:text-brand-bright hover:decoration-current";

const lastUsedClass =
  "rounded-full border border-brand/30 bg-brand-wash px-1.5 py-px text-10 font-semibold whitespace-nowrap text-brand-tonal not-italic";
