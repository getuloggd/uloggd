"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { authClient } from "@/integrations/better-auth/client";
import { passwordSchema } from "@/features/auth/auth-validation";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  authCardClass,
  authErrorClass,
  authFieldClass,
  authFormClass,
  authHeaderClass,
  authLabelClass,
  authLeadClass,
  authSubmitClass,
  authTitleClass,
} from "./auth-ui";

export function ResetPasswordPanel({ lang }: { lang: UiLang }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") || "");
    if (
      !passwordSchema.safeParse(password).success ||
      password !== data.get("confirm")
    ) {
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
    const token = searchParams.get("token");
    if (!token) {
      setError(
        tri(
          lang,
          "O link é inválido ou expirou. Solicite um novo.",
          "This link is invalid or expired. Request a new one.",
          "El enlace no es válido o caducó. Solicita uno nuevo.",
        ),
      );
      setPending(false);
      return;
    }
    const { error: authError } = await authClient.resetPassword({
      newPassword: password,
      token,
    });
    if (authError) {
      setError(
        tri(
          lang,
          "Não foi possível atualizar a senha.",
          "The password could not be updated.",
          "No se pudo actualizar la contraseña.",
        ),
      );
      setPending(false);
      return;
    }
    router.replace(`/${lang}/login?reset=success`);
    router.refresh();
  }
  return (
    <section className={authCardClass} aria-labelledby="reset-password-title">
      <header className={authHeaderClass}>
        <h1 id="reset-password-title" className={authTitleClass}>
          {tri(
            lang,
            "Defina uma nova senha",
            "Set a new password",
            "Define una nueva contraseña",
          )}
        </h1>
        <p className={authLeadClass}>
          {tri(
            lang,
            "Escolha uma senha forte que você não usa em outros serviços.",
            "Choose a strong password you do not use elsewhere.",
            "Elige una contraseña fuerte que no uses en otros servicios.",
          )}
        </p>
      </header>
      <form className={authFormClass} onSubmit={submit}>
        <label className={authLabelClass}>
          {tri(lang, "Nova senha", "New password", "Nueva contraseña")}
          <input
            className={authFieldClass}
            name="password"
            type="password"
            placeholder={tri(
              lang,
              "Crie uma senha",
              "Create a password",
              "Crea una contraseña",
            )}
            autoComplete="new-password"
          />
        </label>
        <label className={authLabelClass}>
          {tri(
            lang,
            "Confirmar senha",
            "Confirm password",
            "Confirmar contraseña",
          )}
          <input
            className={authFieldClass}
            name="confirm"
            type="password"
            placeholder={tri(
              lang,
              "Repita a senha",
              "Repeat the password",
              "Repite la contraseña",
            )}
            autoComplete="new-password"
          />
        </label>
        <button className={authSubmitClass} disabled={pending} data-ui>
          {pending && <LoaderCircle className="spin" size={18} />}
          {tri(
            lang,
            "Atualizar senha",
            "Update password",
            "Actualizar contraseña",
          )}
        </button>
      </form>
      {error && (
        <div className={authErrorClass} role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
