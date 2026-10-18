"use client";

import { useApi } from "@/shared/hooks/use-api";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import { localFormatter } from "@/shared/utils/dates";

import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import {
  DiscordIcon,
  GoogleIcon,
  TwitchIcon,
  providerMarkClass,
} from "@/components/shared/provider-icons";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { settingsRowClass } from "./settings-card";
import {
  SettingsFactCard,
  SettingsListSkeleton,
  factNoteClass,
} from "./settings-parts";

type Identity = {
  provider: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
};

/**
 * How each provider is named and drawn: the same marks, in the same colours,
 * as the login page's buttons, so the method somebody picked there is the one
 * they recognise here.
 *
 * Unknown providers fall back to the raw name rather than being hidden: a
 * sign-in method somebody has and cannot see is worse than one shown plainly
 * without an icon.
 */
const PROVIDERS: Record<
  string,
  {
    label: (lang: UiLang) => string;
    Icon: React.ComponentType<{ size?: number; className?: string }>;
    tint: string;
  }
> = {
  email: {
    label: (lang) => tri(lang, "E-mail", "Email", "Correo"),
    Icon: Mail,
    tint: "text-dim",
  },
  google: {
    label: () => "Google",
    Icon: GoogleIcon,
    tint: providerMarkClass.google,
  },
  discord: {
    label: () => "Discord",
    Icon: DiscordIcon,
    tint: providerMarkClass.discord,
  },
  twitch: {
    label: () => "Twitch",
    Icon: TwitchIcon,
    tint: providerMarkClass.twitch,
  },
};

/**
 * The ways this account can get back in.
 *
 * Worth its own card because it answers a question nobody can answer for
 * themselves: somebody who signed up through Discord a year ago and returns to
 * a password prompt has no way to learn they never set one. Drawn like the
 * other facts of the General tab, a small heading over the answer.
 */
export function LoginMethods({ lang }: { lang: UiLang }) {
  const answer = useApi<{ data: Identity[] }>("/account/identities", {
    keepPrevious: true,
  });
  const identities = answer.payload?.data ?? null;

  const date = localFormatter(lang);

  return (
    <SettingsFactCard
      id="general-login-methods-title"
      icon={KeyRound}
      label={tri(
        lang,
        "Como você entra",
        "How you sign in",
        "Cómo inicias sesión",
      )}
    >
      {answer.error != null && (
        <LoadError
          lang={lang}
          onRetry={answer.reload}
          what={tri(
            lang,
            "os métodos de acesso",
            "the sign-in methods",
            "los métodos de acceso",
          )}
        />
      )}
      {identities === null && answer.error ? null : identities === null ? (
        <SettingsListSkeleton lang={lang} className="mt-1" />
      ) : identities.length ? (
        <ul className="m-0 mt-1 flex list-none flex-col gap-1.5 p-0">
          {identities.map((identity, index) => {
            const known = PROVIDERS[identity.provider];
            const Icon = known?.Icon ?? ShieldCheck;
            return (
              // From the top: a long address and the date wrap the row to
              // three lines on a phone, and a mark centred on all of them
              // floated beside the address rather than the provider's name.
              // The mark's box and the name's line are both a pill tall
              // (h-5), so the two stay level with or without "usado por
              // último".
              <li
                key={identity.provider}
                className={cn(settingsRowClass, "items-start justify-start")}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex h-5 flex-none items-center",
                    known?.tint ?? "text-dim",
                  )}
                >
                  <Icon size={16} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <strong className="text-12 font-semibold text-fg">
                      {known?.label(lang) ?? identity.provider}
                    </strong>
                    {/* The list is ordered by most recent sign-in, so the first
                        row is the one they actually used to get here. */}
                    {index === 0 && identities.length > 1 && (
                      <span className={statusPillClass({ tone: "brand" })}>
                        {tri(
                          lang,
                          "usado por último",
                          "last used",
                          "usado por última vez",
                        )}
                      </span>
                    )}
                  </span>
                  {/* The address and the date wrap as two wholes, and the dot
                      between them sits in the gap before the date. When the
                      date drops to a line of its own (a long address, a
                      phone), the dot falls left of that line, where the
                      clipping hides it: no line opens with "· ligado em". */}
                  <small className="flex min-w-0 flex-wrap gap-x-2.5 overflow-hidden text-11 text-muted">
                    {identity.email && (
                      <span className="min-w-0 wrap-anywhere">
                        {identity.email}
                      </span>
                    )}
                    <span className="relative before:absolute before:top-0 before:right-full before:w-2.5 before:text-center before:content-['·']">
                      {tri(lang, "ligado em", "linked on", "vinculado el")}{" "}
                      {date.format(new Date(identity.created_at))}
                    </span>
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-12 text-dim">
          {tri(
            lang,
            "Nenhum método encontrado.",
            "No methods found.",
            "No se encontró ningún método.",
          )}
        </p>
      )}
      {/* Only over methods to speak of: under "Nenhum método encontrado"
          or a list that failed to load it said the opposite of the line
          above it. While the list loads it stays, as it does in most
          accounts, so the card does not grow when the rows arrive. */}
      {(identities === null ? answer.error == null : identities.length > 0) && (
        <p className={factNoteClass}>
          {tri(
            lang,
            "Qualquer um deles entra nesta mesma conta.",
            "Any of them signs in to this same account.",
            "Cualquiera de ellos entra en esta misma cuenta.",
          )}
        </p>
      )}
    </SettingsFactCard>
  );
}
