"use client";

import {
  Fingerprint,
  KeyRound,
  Mail,
  MonitorSmartphone,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import {
  statusPillClass,
  type StatusPillTone,
} from "@/components/ui/status-pill";
import { authClient } from "@/integrations/better-auth/client";
import { useStill } from "@/shared/hooks/use-still";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { revealSettingsCard } from "./settings-search";
import { countLabel } from "./settings-parts";

/**
 * One thing a card below has learned: null while it is still reading,
 * "failed" when its read failed (the card says so and has the retry).
 */
export type SecurityFact<T> = T | null | "failed";

/** What the cards below have learned, reported up as each one loads. */
export type SecurityFacts = {
  twoFactor: SecurityFact<boolean>;
  passkeys: SecurityFact<number>;
  sessions: SecurityFact<number>;
};

/**
 * Whether the address is confirmed, from the session this browser holds:
 * null while that read is on its way, "failed" when it ended without one (an
 * error, or no session at all). The pill waited for a session that never
 * came, a placeholder forever, beside facts that already said they could not
 * load. Better Auth reads the session again when the tab regains focus.
 */
export function emailVerifiedFact(session: {
  data: { user: { emailVerified: boolean } } | null;
  error: unknown;
  isPending: boolean;
}): SecurityFact<boolean> {
  const verified = session.data?.user.emailVerified;
  if (verified !== undefined) return verified;
  return session.error || !session.isPending ? "failed" : null;
}

type Fact = {
  id: string;
  icon: LucideIcon;
  label: string;
  /**
   * Null while the card that knows it is still loading; false when it could
   * not be read, which says so in a plain pill rather than keeping a
   * placeholder forever. The retry is the card's own, one link away: a
   * second one here would only compete with it.
   */
  value: { text: string; tone: StatusPillTone } | null | false;
};

/**
 * "Is my account safe?", answered in one row before five cards.
 *
 * Each item is a link to the card that changes it, and each reads what that
 * card already loaded instead of asking the server again, so the strip and
 * the cards can never disagree. Amber marks what is worth doing (an address
 * not confirmed, two-factor off), green what is on, grey plain facts.
 */
export function SecurityOverview({
  lang,
  currentEmail,
  hasPassword,
  passwordUnknown = false,
  facts,
}: {
  lang: UiLang;
  currentEmail: string | null;
  hasPassword: boolean | null;
  /** The sign-in methods could not be read; the password card has the retry. */
  passwordUnknown?: boolean;
  facts: SecurityFacts;
}) {
  const t = uiText(lang);
  const still = useStill();
  const verified = emailVerifiedFact(authClient.useSession());

  const items: Fact[] = [
    {
      id: "security-email-title",
      icon: Mail,
      label: tri(lang, "E-mail", "Email", "Correo"),
      value: !currentEmail
        ? {
            text: tri(lang, "Nenhum", "None", "Ninguno"),
            tone: "warning",
          }
        : verified === "failed"
          ? false
          : verified === null
            ? null
            : verified
              ? {
                  text: tri(lang, "Confirmado", "Confirmed", "Confirmado"),
                  tone: "success",
                }
              : {
                  text: tri(
                    lang,
                    "Não confirmado",
                    "Not confirmed",
                    "Sin confirmar",
                  ),
                  tone: "warning",
                },
    },
    {
      id: "security-password-title",
      icon: KeyRound,
      label: t.password,
      value:
        hasPassword === null
          ? passwordUnknown
            ? false
            : null
          : hasPassword
            ? {
                text: tri(lang, "Definida", "Set", "Definida"),
                tone: "success",
              }
            : {
                text: tri(lang, "Sem senha", "No password", "Sin contraseña"),
                tone: "neutral",
              },
    },
    {
      id: "security-two-factor-title",
      icon: ShieldCheck,
      label: tri(lang, "Duas etapas", "Two-factor", "Dos pasos"),
      value:
        facts.twoFactor === "failed"
          ? false
          : facts.twoFactor === null
            ? null
            : facts.twoFactor
              ? { text: tri(lang, "Ativa", "On", "Activa"), tone: "success" }
              : {
                  text: tri(lang, "Desativada", "Off", "Desactivada"),
                  tone: "warning",
                },
    },
    {
      id: "security-passkeys-title",
      icon: Fingerprint,
      label: tri(lang, "Chaves de acesso", "Passkeys", "Llaves de acceso"),
      value:
        facts.passkeys === "failed"
          ? false
          : facts.passkeys === null
            ? null
            : {
                text:
                  facts.passkeys === 0
                    ? tri(lang, "Nenhuma", "None", "Ninguna")
                    : countLabel(
                        lang,
                        facts.passkeys,
                        ["cadastrada", "registered", "registrada"],
                        ["cadastradas", "registered", "registradas"],
                      ),
                tone: "neutral",
              },
    },
    {
      id: "security-sessions-title",
      icon: MonitorSmartphone,
      label: t.sessions,
      value:
        facts.sessions === "failed"
          ? false
          : facts.sessions === null
            ? null
            : {
                text: countLabel(
                  lang,
                  facts.sessions,
                  ["ativa", "active", "activa"],
                  ["ativas", "active", "activas"],
                ),
                tone: "neutral",
              },
    },
  ];

  return (
    <section
      aria-labelledby="security-overview-title"
      className="relative min-w-0"
    >
      <h2 id="security-overview-title" className="sr-only">
        {tri(
          lang,
          "Resumo da segurança",
          "Security overview",
          "Resumen de seguridad",
        )}
      </h2>
      <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 lg:grid-cols-5">
        {items.map(({ id, icon: Icon, label, value }) => (
          <li key={id} className="min-w-0 last:col-span-2 lg:last:col-span-1">
            <a
              href={`#${id}`}
              onClick={(event) => {
                event.preventDefault();
                window.history.replaceState(null, "", `#${id}`);
                revealSettingsCard(id, "security", still);
              }}
              className="flex min-h-15 min-w-0 items-center gap-3 rounded-10 border border-edge bg-panel px-3 py-2.5 no-underline transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              data-ui
            >
              <Icon size={16} aria-hidden className="flex-none text-dim" />
              <span className="flex min-w-0 flex-col items-start gap-1">
                <span className="max-w-full truncate text-11 font-[560] text-dim">
                  {label}
                </span>
                {value ? (
                  <span className={statusPillClass({ tone: value.tone })}>
                    {value.text}
                  </span>
                ) : value === null ? (
                  <span aria-hidden className="skeleton-block h-5 w-16" />
                ) : (
                  <span className={statusPillClass({ tone: "neutral" })}>
                    {tri(lang, "Não carregou", "Not loaded", "No se cargó")}
                  </span>
                )}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
