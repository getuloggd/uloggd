"use client";

import { api, ApiError, settle } from "@/shared/api/api-client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, LogOut, X } from "lucide-react";
import { usernameSchema } from "@/features/auth/auth-validation";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { LeaveAccountForm } from "./leave-account-form";
import { OnboardingSteps } from "./auth-step-frame";
import {
  authAffixClass,
  authAffixedFieldClass,
  authCardClass,
  authErrorClass,
  authFooterButtonClass,
  authFooterClass,
  authFormClass,
  authHeaderClass,
  authHintClass,
  authLabelClass,
  authLeadClass,
  authSubmitClass,
  authTitleClass,
} from "./auth-ui";

const reserved = new Set([
  "admin",
  "administrator",
  "api",
  "auth",
  "callback",
  "help",
  "legal",
  "login",
  "logout",
  "moderator",
  "onboarding",
  "privacy",
  "profile",
  "reset-password",
  "settings",
  "support",
  "terms",
  "uloggd",
  "www",
]);
export function UsernamePanel({ lang }: { lang: UiLang }) {
  const router = useRouter();
  const t = uiText(lang);
  const [value, setValue] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalized = value.trim().toLowerCase();
  const valid =
    usernameSchema.safeParse(normalized).success && !reserved.has(normalized);
  const hint = useMemo(
    () =>
      !normalized
        ? tri(
            lang,
            "3–32 caracteres: letras minúsculas, números e _.",
            "3–32 characters: lowercase letters, numbers and _.",
            "3–32 caracteres: letras minúsculas, números y _.",
          )
        : reserved.has(normalized)
          ? tri(
              lang,
              "Esse nome é reservado.",
              "This name is reserved.",
              "Ese nombre está reservado.",
            )
          : !valid
            ? t.invalidFormat
            : available === false
              ? tri(
                  lang,
                  "Esse nome de usuário já está em uso.",
                  "That username is taken.",
                  "Ese nombre de usuario ya está en uso.",
                )
              : available === true
                ? tri(
                    lang,
                    "Nome de usuário disponível.",
                    "Username available.",
                    "Nombre de usuario disponible.",
                  )
                : t.validFormat,
    [normalized, valid, available, lang, t.invalidFormat, t.validFormat],
  );
  async function check(candidate: string) {
    const clean = candidate.trim().toLowerCase();
    if (!usernameSchema.safeParse(clean).success || reserved.has(clean)) {
      setAvailable(null);
      return;
    }
    const { data, error: checkError } = await settle(
      api.get<{ data: { available: boolean } }>(
        `/account/username?q=${encodeURIComponent(clean)}`,
      ),
    );
    if (checkError || !data) {
      setAvailable(null);
      setError(
        tri(
          lang,
          "Não foi possível verificar a disponibilidade agora. Tente novamente.",
          "Could not check availability right now. Try again.",
          "No se pudo verificar la disponibilidad ahora. Inténtalo de nuevo.",
        ),
      );
      return;
    }
    setError(null);
    setAvailable(data.available);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setPending(true);
    setError(null);
    const { error: rpcError } = await settle(
      api.put<{ data: unknown }>("/account/username", {
        username: normalized,
      }),
    );
    if (rpcError) {
      const occupied =
        rpcError instanceof ApiError && rpcError.code === "conflict";
      const unavailableRpc = false;
      setError(
        occupied
          ? tri(
              lang,
              "Esse nome de usuário acabou de ser escolhido. Tente outro.",
              "That username was just claimed. Try another.",
              "Ese nombre de usuario acaba de ser tomado. Prueba otro.",
            )
          : unavailableRpc
            ? tri(
                lang,
                "A escolha de nome de usuário ainda não está disponível. A configuração do banco precisa ser aplicada.",
                "Username selection is not available yet. The database configuration must be applied.",
                "La elección de nombre de usuario todavía no está disponible. Falta aplicar la configuración de la base de datos.",
              )
            : tri(
                lang,
                "Não foi possível salvar o nome de usuário. Tente novamente.",
                "Could not save the username. Try again.",
                "No se pudo guardar el nombre de usuario. Inténtalo de nuevo.",
              ),
      );
      setAvailable(occupied ? false : null);
      setPending(false);
      return;
    }
    router.replace(`/${lang}/onboarding/username`);
    router.refresh();
  }
  return (
    <section className={authCardClass} aria-labelledby="username-title">
      <OnboardingSteps lang={lang} current={1} />
      <header className={authHeaderClass}>
        <h1 id="username-title" className={authTitleClass}>
          {tri(
            lang,
            "Escolha seu nome de usuário",
            "Choose your username",
            "Elige tu nombre de usuario",
          )}
        </h1>
        <p className={authLeadClass}>
          {tri(
            lang,
            "Este será seu endereço público no uloggd. Você poderá definir um nome de exibição depois.",
            "This will be your public uloggd address. You can add a display name later.",
            "Esta será tu dirección pública en uloggd. Podrás definir un nombre visible después.",
          )}
        </p>
      </header>
      <form className={authFormClass} onSubmit={submit}>
        <div className="flex flex-col gap-2">
          <label className={authLabelClass}>
            {tri(lang, "Nome de usuário", "Username", "Nombre de usuario")}
            <span className="relative">
              <span className={authAffixClass} aria-hidden>
                @
              </span>
              <input
                className={authAffixedFieldClass}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value.toLowerCase());
                  setAvailable(null);
                }}
                onBlur={() => check(value)}
                maxLength={32}
                autoComplete="username"
                aria-describedby="username-hint"
              />
            </span>
          </label>
          <p
            id="username-hint"
            className={cn(
              authHintClass,
              available === false ? "text-danger" : valid && "text-success",
            )}
          >
            {available === true ? (
              <Check size={14} aria-hidden />
            ) : available === false ? (
              <X size={14} aria-hidden />
            ) : null}
            {hint}
          </p>
        </div>
        <button
          className={authSubmitClass}
          disabled={!valid || available === false || pending}
          data-ui
        >
          {pending && <LoaderCircle className="spin" size={18} />}
          {tri(lang, "Continuar", "Continue", "Continuar")}
        </button>
      </form>
      {error && (
        <div className={authErrorClass} role="alert">
          {error}
        </div>
      )}
      {/* This account alone leaves the browser, which may hold others, and
          its notifications here go with it. */}
      <LeaveAccountForm lang={lang} className={authFooterClass}>
        <button className={authFooterButtonClass} type="submit" data-ui>
          <LogOut size={15} aria-hidden />
          {t.signOut}
        </button>
      </LeaveAccountForm>
    </section>
  );
}
