"use client";

import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  Mail,
  X,
} from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { authClient } from "@/integrations/better-auth/client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { SettingsCard, settingsPrimaryButtonClass } from "./settings-card";
import {
  settingsIconButtonClass,
  settingsInputClass,
  settingsLabelClass,
  settingsNoticeClass,
} from "./settings-parts";

/** The parameter the confirmation links come back with. */
export const EMAIL_RETURN_PARAM = "email";

/**
 * Changing the address this account signs in with.
 *
 * The address is the account's last way back in: whoever holds it can reset
 * the password. So this is deliberately not instant. The application sends a
 * confirmation to the old address as well as the new one, and neither side
 * moves until both are clicked, which means a stolen session cannot quietly
 * walk off with the account while its owner is away from the keyboard.
 *
 * Nothing here writes anything. The change lands when the links are followed,
 * so the message afterwards says "check your email", not "saved". Both links
 * come back here with `email=confirmed`, and an expired or broken one with
 * Better Auth's `error`, so the person who clicked one is told what happened.
 */
export function EmailSettings({
  currentEmail,
  lang,
}: {
  currentEmail: string | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const returned =
    searchParams.get(EMAIL_RETURN_PARAM) === "confirmed"
      ? searchParams.get("error")
        ? "failed"
        : "confirmed"
      : null;

  function dismissReturn() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete(EMAIL_RETURN_PARAM);
    params.delete("error");
    shallowNavigate(`${pathname}?${params.toString()}`, { replace: true });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email") ?? "")
      .trim()
      .toLowerCase();
    const confirm = String(values.get("confirm") ?? "")
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setError(
        tri(
          lang,
          "Digite um e-mail válido.",
          "Enter a valid email address.",
          "Escribe un correo válido.",
        ),
      );
      return;
    }
    // Typed twice because a typo here does not bounce, it silently sends the
    // only way back into this account to a stranger's inbox.
    if (email !== confirm) {
      setError(
        tri(
          lang,
          "Os dois e-mails precisam ser iguais.",
          "The two addresses must match.",
          "Los dos correos deben coincidir.",
        ),
      );
      return;
    }
    if (email === currentEmail?.toLowerCase()) {
      setError(
        tri(
          lang,
          "Esse já é o e-mail da sua conta.",
          "That is already your account's address.",
          "Ese ya es el correo de tu cuenta.",
        ),
      );
      return;
    }

    setPending(true);
    setError(null);
    setSentTo(null);
    const { error: authError } = await authClient.changeEmail({
      newEmail: email,
      callbackURL: `${window.location.origin}/${lang}/settings?tab=security&${EMAIL_RETURN_PARAM}=confirmed#security-email-title`,
    });
    if (authError)
      setError(
        // The one case worth naming: everything else is a transport failure
        // and reads the same to the person either way.
        /already|registered|exists/i.test(authError.message ?? "")
          ? tri(
              lang,
              "Esse e-mail já está em uso em outra conta.",
              "That address is already in use on another account.",
              "Ese correo ya está en uso en otra cuenta.",
            )
          : tri(
              lang,
              "Não foi possível iniciar a troca. Tente de novo.",
              "Could not start the change. Try again.",
              "No se pudo iniciar el cambio. Inténtalo de nuevo.",
            ),
      );
    else {
      setSentTo(email);
      form.reset();
    }
    setPending(false);
  }

  return (
    <SettingsCard
      id="security-email-title"
      icon={Mail}
      title={tri(
        lang,
        "E-mail da conta",
        "Account email",
        "Correo de la cuenta",
      )}
      description={tri(
        lang,
        "É por aqui que você recupera o acesso, então a troca só vale depois de confirmada nos dois endereços.",
        "This is how you get back in, so a change only takes effect after both addresses confirm it.",
        "Es por aquí que recuperas el acceso, así que el cambio solo vale tras confirmarse en ambas direcciones.",
      )}
    >
      {returned && (
        <div
          role={returned === "failed" ? "alert" : "status"}
          className={settingsNoticeClass({
            tone: returned === "failed" ? "danger" : "success",
            className: "items-center pr-1",
          })}
        >
          {returned === "failed" ? (
            <AlertTriangle size={14} aria-hidden />
          ) : (
            <CheckCircle2 size={14} aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            {returned === "failed"
              ? tri(
                  lang,
                  "Esse link de confirmação expirou ou não é mais válido. Peça a troca de novo abaixo.",
                  "That confirmation link has expired or is no longer valid. Request the change again below.",
                  "Ese enlace de confirmación caducó o ya no es válido. Pide el cambio de nuevo abajo.",
                )
              : tri(
                  lang,
                  "Confirmação recebida. Depois dos dois endereços confirmados, o novo e-mail aparece aqui; se ainda falta um, confira a outra caixa de entrada.",
                  "Confirmation received. Once both addresses have confirmed, the new email shows here; if one is still missing, check the other inbox.",
                  "Confirmación recibida. Cuando ambas direcciones confirmen, el nuevo correo aparece aquí; si falta una, revisa la otra bandeja de entrada.",
                )}
          </span>
          <button
            type="button"
            onClick={dismissReturn}
            aria-label={t.close}
            className={settingsIconButtonClass()}
            data-ui
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      )}

      <p className="m-0 grid gap-0.5 rounded-9 border border-edge bg-inset px-3.5 py-3">
        <small className={eyebrowClass}>
          {tri(lang, "E-mail atual", "Current email", "Correo actual")}
        </small>
        <strong className="text-13 font-[560] wrap-anywhere text-fg">
          {currentEmail ??
            tri(
              lang,
              "Nenhum e-mail nesta conta",
              "No email on this account",
              "Ningún correo en esta cuenta",
            )}
        </strong>
      </p>

      {/* No browser validation: the bubbles came first, in the browser's
          language and wording, before the site's own messages below, which
          already explain each rule in the reader's language. */}
      <form className="grid gap-3" onSubmit={submit} noValidate>
        <label className={settingsLabelClass}>
          {tri(lang, "Novo e-mail", "New email", "Nuevo correo")}
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            placeholder={tri(
              lang,
              "voce@exemplo.com",
              "you@example.com",
              "tu@ejemplo.com",
            )}
            disabled={pending}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? "security-email-status" : undefined}
            className={settingsInputClass}
          />
        </label>
        <label className={settingsLabelClass}>
          {tri(
            lang,
            "Confirme o novo e-mail",
            "Confirm the new email",
            "Confirma el nuevo correo",
          )}
          <input
            name="confirm"
            type="email"
            autoComplete="off"
            maxLength={254}
            placeholder={tri(
              lang,
              "voce@exemplo.com",
              "you@example.com",
              "tu@ejemplo.com",
            )}
            disabled={pending}
            aria-invalid={Boolean(error) || undefined}
            className={settingsInputClass}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span
            id="security-email-status"
            className={cn(
              "flex min-w-0 flex-[1_1_220px] items-start gap-1.5 text-11 leading-normal text-dim [&>svg]:mt-px [&>svg]:flex-none",
              error && "text-danger",
              !error && sentTo && "text-success",
            )}
            role={error ? "alert" : "status"}
          >
            {pending ? (
              <>
                <LoaderCircle className="spin" size={13} aria-hidden />
                {tri(lang, "Enviando…", "Sending…", "Enviando…")}
              </>
            ) : error ? (
              <>
                <AlertTriangle size={13} aria-hidden />
                {error}
              </>
            ) : sentTo ? (
              <>
                <CheckCircle2 size={13} aria-hidden />
                <span className="wrap-anywhere">
                  {tri(
                    lang,
                    `Confirme nos dois endereços: ${currentEmail ?? "o atual"} e ${sentTo}.`,
                    `Confirm from both addresses: ${currentEmail ?? "the current one"} and ${sentTo}.`,
                    `Confirma en ambas direcciones: ${currentEmail ?? "la actual"} y ${sentTo}.`,
                  )}
                </span>
              </>
            ) : null}
          </span>
          <button
            type="submit"
            disabled={pending}
            className={cn(settingsPrimaryButtonClass, "w-full sm:w-auto")}
            data-ui
          >
            {tri(lang, "Trocar e-mail", "Change email", "Cambiar correo")}
          </button>
        </div>
      </form>
    </SettingsCard>
  );
}
