"use client";

import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
} from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/integrations/better-auth/client";
import { passwordSchema } from "@/features/auth/auth-validation";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/** Set the first password or verify the current password before changing it. */
export function PasswordSettings({
  hasPassword,
  lang,
}: {
  hasPassword: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password") ?? "");
    const confirm = String(values.get("confirm") ?? "");
    const currentPassword = String(values.get("currentPassword") ?? "");

    if (!passwordSchema.safeParse(password).success || password !== confirm) {
      setError(
        tri(
          lang,
          "Use pelo menos 8 caracteres, uma letra e um número; as senhas devem coincidir.",
          "Use at least 8 characters, a letter and a number; passwords must match.",
          "Usa al menos 8 caracteres, una letra y un número; las contraseñas deben coincidir.",
        ),
      );
      return;
    }
    setPending(true);
    setError(null);
    setDone(false);
    try {
      const failed = hasPassword
        ? (
            await authClient.changePassword({
              currentPassword,
              newPassword: password,
              revokeOtherSessions: false,
            })
          ).error != null
        : !(
            await fetch("/api/account/password", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ newPassword: password }),
            })
          ).ok;
      if (failed) {
        setError(
          tri(
            lang,
            "Não foi possível salvar. Confira a senha atual e tente novamente.",
            "Could not save. Check your current password and try again.",
            "No se pudo guardar. Revisa tu contraseña actual e inténtalo de nuevo.",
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

    setDone(true);
    form.reset();
    setPending(false);
    if (!hasPassword) router.refresh();
  }

  return (
    <section className="settings-security-card">
      <header>
        <span>
          <KeyRound size={20} />
        </span>
        <div>
          <h2>
            {hasPassword
              ? t.password
              : tri(
                  lang,
                  "Criar uma senha",
                  "Create a password",
                  "Crear una contraseña",
                )}
          </h2>
          <p>
            {hasPassword
              ? tri(
                  lang,
                  "Trocar a senha não desconecta suas outras sessões. Para isso, use a lista de sessões abaixo.",
                  "Changing your password does not sign out your other sessions. Use the session list below for that.",
                  "Cambiar la contraseña no cierra tus otras sesiones. Para eso, usa la lista de sesiones de abajo.",
                )
              : tri(
                  lang,
                  "Você entra por outro serviço. Uma senha é um caminho de volta se algum dia perder o acesso a ele.",
                  "You sign in through another service. A password is a way back if you ever lose access to it.",
                  "Entras por otro servicio. Una contraseña es una vuelta si algún día pierdes el acceso a él.",
                )}
          </p>
        </div>
      </header>

      <form className="settings-email-form" onSubmit={submit}>
        {hasPassword && (
          <label>
            {tri(lang, "Senha atual", "Current password", "Contraseña actual")}
            <input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              placeholder={tri(
                lang,
                "Sua senha atual",
                "Your current password",
                "Tu contraseña actual",
              )}
              required
              disabled={pending}
            />
          </label>
        )}
        <label>
          {hasPassword
            ? tri(lang, "Nova senha", "New password", "Nueva contraseña")
            : t.password}
          <input
            name="password"
            type="password"
            placeholder={tri(
              lang,
              "Pelo menos 8 caracteres, uma letra e um número",
              "At least 8 characters, a letter and a number",
              "Al menos 8 caracteres, una letra y un número",
            )}
            autoComplete="new-password"
            required
            minLength={8}
          />
        </label>
        <label>
          {tri(
            lang,
            "Confirme a senha",
            "Confirm password",
            "Confirma la contraseña",
          )}
          <input
            name="confirm"
            type="password"
            placeholder={tri(
              lang,
              "Digite a senha novamente",
              "Enter the password again",
              "Escribe la contraseña de nuevo",
            )}
            autoComplete="new-password"
            required
            minLength={8}
          />
        </label>
        <div className="settings-email-footer">
          <span
            className="settings-save-status"
            data-state={
              pending ? "saving" : error ? "error" : done ? "saved" : undefined
            }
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
                {tri(
                  lang,
                  "Senha salva.",
                  "Password saved.",
                  "Contraseña guardada.",
                )}
              </>
            ) : null}
          </span>
          <button type="submit" disabled={pending}>
            {pending && <LoaderCircle className="spin" size={15} />}
            {hasPassword
              ? tri(
                  lang,
                  "Trocar senha",
                  "Change password",
                  "Cambiar contraseña",
                )
              : tri(lang, "Criar senha", "Create password", "Crear contraseña")}
          </button>
        </div>
      </form>
    </section>
  );
}
