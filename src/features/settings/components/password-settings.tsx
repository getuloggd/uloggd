"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
} from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadError } from "@/components/ui/load-error";
import { authClient } from "@/integrations/better-auth/client";
import { passwordSchema } from "@/features/auth/auth-validation";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { SettingsCard, settingsPrimaryButtonClass } from "./settings-card";
import { SignInAgainStep } from "./presence-proof";
import {
  SettingsListSkeleton,
  settingsIconButtonClass,
  settingsInputClass,
  settingsLabelClass,
} from "./settings-parts";

/**
 * Which rule a new password breaks, if any, checked in the order a person
 * fixes them: first the password itself, then the copy of it. They used to
 * share one sentence, so "too short" and "do not match" read the same.
 */
export function passwordProblem(password: string, confirm: string) {
  if (!passwordSchema.safeParse(password).success) return "weak" as const;
  if (password !== confirm) return "mismatch" as const;
  return null;
}

/**
 * Whether `/api/account/password` asked for a recent sign-in before a first
 * password: for an account without one, that is the proof it is the owner,
 * and an old session is sent to sign in again instead of being told the
 * password could not be created.
 */
export async function asksToSignInAgain(response: Response) {
  if (response.status !== 403) return false;
  const body = (await response.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  return body?.error === "reauthentication_required";
}

/** A password field with a button that shows what was typed. */
function PasswordField({
  name,
  label,
  placeholder,
  autoComplete,
  disabled,
  invalid,
  describedBy,
  lang,
}: {
  name: string;
  label: string;
  placeholder: string;
  autoComplete: string;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
  lang: UiLang;
}) {
  const [shown, setShown] = useState(false);
  return (
    <label className={settingsLabelClass}>
      {label}
      <span className="relative flex min-w-0">
        <input
          name={name}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(settingsInputClass, "pr-12")}
        />
        <button
          type="button"
          onClick={() => setShown((value) => !value)}
          aria-pressed={shown}
          aria-label={
            shown
              ? tri(
                  lang,
                  "Ocultar senha",
                  "Hide password",
                  "Ocultar contraseña",
                )
              : tri(
                  lang,
                  "Mostrar senha",
                  "Show password",
                  "Mostrar contraseña",
                )
          }
          disabled={disabled}
          className={settingsIconButtonClass({
            className: "absolute top-1/2 right-0.5 -translate-y-1/2",
          })}
          data-ui
        >
          {shown ? (
            <EyeOff size={16} aria-hidden />
          ) : (
            <Eye size={16} aria-hidden />
          )}
        </button>
      </span>
    </label>
  );
}

/** Set the first password or verify the current password before changing it. */
export function PasswordSettings({
  hasPassword,
  readFailed = false,
  onRetry,
  lang,
}: {
  /** Null while the sign-in methods are still being read. */
  hasPassword: boolean | null;
  /** The sign-in methods could not be read: a retry, not a skeleton. */
  readFailed?: boolean;
  onRetry?: () => void;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<"saved" | "saved-signed-out" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signOutOthers, setSignOutOthers] = useState(false);
  const [signInNeeded, setSignInNeeded] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || hasPassword === null) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password") ?? "");
    const confirm = String(values.get("confirm") ?? "");
    const currentPassword = String(values.get("currentPassword") ?? "");

    if (hasPassword && !currentPassword) {
      setError(
        tri(
          lang,
          "Digite a sua senha atual.",
          "Enter your current password.",
          "Escribe tu contraseña actual.",
        ),
      );
      return;
    }
    const problem = passwordProblem(password, confirm);
    if (problem) {
      setError(
        problem === "weak"
          ? tri(
              lang,
              "Use de 8 a 72 caracteres, com pelo menos uma letra e um número.",
              "Use 8 to 72 characters, with at least one letter and one number.",
              "Usa de 8 a 72 caracteres, con al menos una letra y un número.",
            )
          : tri(
              lang,
              "As duas senhas novas não são iguais.",
              "The two new passwords do not match.",
              "Las dos contraseñas nuevas no coinciden.",
            ),
      );
      return;
    }
    setPending(true);
    setError(null);
    setDone(null);
    setSignInNeeded(false);
    try {
      let failed: boolean;
      if (hasPassword) {
        failed =
          (
            await authClient.changePassword({
              currentPassword,
              newPassword: password,
              revokeOtherSessions: signOutOthers,
            })
          ).error != null;
      } else {
        const response = await viewerFetch("/api/account/password", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword: password }),
        });
        if (await asksToSignInAgain(response)) {
          setSignInNeeded(true);
          setPending(false);
          return;
        }
        failed = !response.ok;
      }
      if (failed) {
        setError(
          // Only a change has a current password to get wrong. Creating the
          // first one was told to check a password that does not exist.
          hasPassword
            ? tri(
                lang,
                "Não foi possível salvar. Confira a senha atual e tente novamente.",
                "Could not save. Check your current password and try again.",
                "No se pudo guardar. Revisa tu contraseña actual e inténtalo de nuevo.",
              )
            : tri(
                lang,
                "Não foi possível criar a senha agora. Tente novamente.",
                "Could not create the password right now. Try again.",
                "No se pudo crear la contraseña ahora. Inténtalo de nuevo.",
              ),
        );
        setPending(false);
        return;
      }
    } catch {
      setError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
      setPending(false);
      return;
    }

    setDone(hasPassword && signOutOthers ? "saved-signed-out" : "saved");
    setSignOutOthers(false);
    form.reset();
    setPending(false);
    if (!hasPassword) router.refresh();
  }

  return (
    <SettingsCard
      id="security-password-title"
      icon={KeyRound}
      title={
        hasPassword === false
          ? tri(
              lang,
              "Criar uma senha",
              "Create a password",
              "Crear una contraseña",
            )
          : t.password
      }
      description={
        hasPassword === false
          ? tri(
              lang,
              "Você entra por outro serviço. Uma senha é um caminho de volta se algum dia perder o acesso a ele.",
              "You sign in through another service. A password is a way back if you ever lose access to it.",
              "Entras por otro servicio. Una contraseña es una vuelta si algún día pierdes el acceso a él.",
            )
          : tri(
              lang,
              "Para trocar, confirme a senha atual. Se suspeitar de alguém na conta, desconecte também os outros aparelhos.",
              "To change it, confirm your current password. If you suspect someone else is in the account, sign out the other devices too.",
              "Para cambiarla, confirma tu contraseña actual. Si sospechas de alguien en la cuenta, cierra también los otros dispositivos.",
            )
      }
    >
      {hasPassword === null ? (
        readFailed && onRetry ? (
          <LoadError
            lang={lang}
            onRetry={onRetry}
            what={tri(
              lang,
              "os seus métodos de entrada",
              "your sign-in methods",
              "tus métodos de inicio de sesión",
            )}
          />
        ) : (
          <SettingsListSkeleton lang={lang} rows={2} />
        )
      ) : (
        <form className="grid gap-3" onSubmit={submit} noValidate>
          {hasPassword && (
            <PasswordField
              name="currentPassword"
              label={tri(
                lang,
                "Senha atual",
                "Current password",
                "Contraseña actual",
              )}
              placeholder={tri(
                lang,
                "Sua senha atual",
                "Your current password",
                "Tu contraseña actual",
              )}
              autoComplete="current-password"
              disabled={pending}
              invalid={Boolean(error)}
              lang={lang}
            />
          )}
          <PasswordField
            name="password"
            label={
              hasPassword
                ? tri(lang, "Nova senha", "New password", "Nueva contraseña")
                : t.password
            }
            // Short enough to end before the eye button on a phone: the
            // whole sentence was cut at "uma letra e um" at 390px. It keeps
            // the unit ("caracteres"); the refusal spells the rule out in
            // full.
            placeholder={tri(
              lang,
              "Mín. 8 caracteres, letra e número",
              "Min. 8 characters, letter and number",
              "Mín. 8 caracteres, letra y número",
            )}
            autoComplete="new-password"
            disabled={pending}
            invalid={Boolean(error)}
            describedBy={error ? "security-password-status" : undefined}
            lang={lang}
          />
          <PasswordField
            name="confirm"
            label={tri(
              lang,
              "Confirme a senha",
              "Confirm password",
              "Confirma la contraseña",
            )}
            placeholder={tri(
              lang,
              "Digite a senha novamente",
              "Enter the password again",
              "Escribe la contraseña de nuevo",
            )}
            autoComplete="new-password"
            disabled={pending}
            invalid={Boolean(error)}
            lang={lang}
          />
          {hasPassword && (
            <label className="flex cursor-pointer items-start gap-2.5 text-11 leading-normal text-dim">
              <Checkbox
                className="mt-px"
                checked={signOutOthers}
                onCheckedChange={setSignOutOthers}
                disabled={pending}
              />
              <span>
                {tri(
                  lang,
                  "Desconectar os outros aparelhos ao trocar a senha",
                  "Sign out other devices when the password changes",
                  "Cerrar sesión en los otros dispositivos al cambiar la contraseña",
                )}
              </span>
            </label>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span
              id="security-password-status"
              className={cn(
                "flex min-w-0 flex-[1_1_220px] items-start gap-1.5 text-11 leading-normal text-dim [&>svg]:mt-px [&>svg]:flex-none",
                error && "text-danger",
                !error && done && "text-success",
              )}
              role={error ? "alert" : "status"}
            >
              {pending ? (
                <>
                  <LoaderCircle className="spin" size={13} aria-hidden />
                  {t.saving}
                </>
              ) : error ? (
                <>
                  <AlertTriangle size={13} aria-hidden />
                  {error}
                </>
              ) : done ? (
                <>
                  <CheckCircle2 size={13} aria-hidden />
                  {done === "saved-signed-out"
                    ? tri(
                        lang,
                        "Senha salva. Os outros aparelhos foram desconectados.",
                        "Password saved. Other devices were signed out.",
                        "Contraseña guardada. Se cerró la sesión en los otros dispositivos.",
                      )
                    : tri(
                        lang,
                        "Senha salva.",
                        "Password saved.",
                        "Contraseña guardada.",
                      )}
                </>
              ) : null}
            </span>
            <button
              type="submit"
              disabled={pending}
              className={cn(settingsPrimaryButtonClass, "w-full sm:w-auto")}
              data-ui
            >
              {pending && (
                <LoaderCircle className="spin" size={15} aria-hidden />
              )}
              {hasPassword
                ? tri(
                    lang,
                    "Trocar senha",
                    "Change password",
                    "Cambiar contraseña",
                  )
                : tri(
                    lang,
                    "Criar senha",
                    "Create password",
                    "Crear contraseña",
                  )}
            </button>
          </div>
          {signInNeeded && (
            <SignInAgainStep lang={lang} tab="security" align="start" focus />
          )}
          {hasPassword && (
            <p className="m-0 text-11 leading-normal text-muted">
              {tri(
                lang,
                "Esqueceu a senha atual? Saia da conta e toque em “Esqueceu a senha?” na tela de entrada para receber um link por e-mail.",
                "Forgot your current password? Sign out and choose “Forgot your password?” on the sign-in screen to get a link by email.",
                "¿Olvidaste tu contraseña actual? Cierra sesión y toca “¿Olvidaste tu contraseña?” en la pantalla de entrada para recibir un enlace por correo.",
              )}
            </p>
          )}
        </form>
      )}
    </SettingsCard>
  );
}
