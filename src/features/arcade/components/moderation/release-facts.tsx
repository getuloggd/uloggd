"use client";

import type { ReactNode } from "react";
import { statusPillClass } from "@/components/ui/status-pill";
import type {
  ArcadeReviewNetwork,
  ArcadeReviewPublisher,
  ReleaseDraftInput,
} from "@/features/arcade/contracts";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import {
  arcadeCapabilityWords,
  arcadeScopeWords,
} from "@/features/arcade/scopes";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import {
  asciiUrl,
  cappedText,
  networkActionLabel,
  networkKindLabel,
  networkValueText,
  orientationLabel,
  platformLabel,
} from "./arcade-labels";

/**
 * A release as it was sent: the entry URL, what the frame may do, what the
 * game may learn, the third parties it declared and why, the data events
 * URL and the notes. The developer's text is shown as text, capped, never
 * as markup or as a link to follow by accident.
 */

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-12 text-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-13 text-fg">{children}</dd>
    </div>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="font-mono text-12 break-all text-fg">{children}</code>
  );
}

export function ReleaseFacts({
  release,
  lang,
}: {
  release: ReleaseDraftInput & { entry_origin?: string };
  lang: UiLang;
}) {
  const nothing = (
    <span className="text-muted">{tri(lang, "Nenhum", "None", "Ninguno")}</span>
  );
  return (
    <dl className="m-0 grid min-w-0 gap-2.5">
      <Fact label={tri(lang, "URL de entrada", "Entry URL", "URL de entrada")}>
        <Code>{cappedText(asciiUrl(release.entry_url), 512)}</Code>
      </Fact>
      <Fact label={tri(lang, "Recursos", "Capabilities", "Recursos")}>
        {release.capabilities.length ? (
          <ul className="m-0 grid list-none gap-1 p-0">
            {release.capabilities.map((capability) => (
              <li key={capability}>
                {arcadeCapabilityWords(capability, lang).title}{" "}
                <span className="font-mono text-11 text-muted">
                  ({capability})
                </span>
              </li>
            ))}
          </ul>
        ) : (
          nothing
        )}
      </Fact>
      <Fact label={tri(lang, "Permissões", "Scopes", "Permisos")}>
        {release.scopes.length ? (
          <ul className="m-0 grid list-none gap-1 p-0">
            {release.scopes.map((scope) => (
              <li key={scope}>
                {arcadeScopeWords(scope, lang).title}{" "}
                <span className="font-mono text-11 text-muted">({scope})</span>
              </li>
            ))}
          </ul>
        ) : (
          nothing
        )}
      </Fact>
      <Fact label={tri(lang, "Orientação", "Orientation", "Orientación")}>
        {orientationLabel(release.orientation, lang)}
      </Fact>
      <Fact label={tri(lang, "Plataformas", "Platforms", "Plataformas")}>
        {release.platforms.map((one) => platformLabel(one, lang)).join(", ")}
      </Fact>
      <Fact
        label={tri(
          lang,
          "URL de eventos de dados",
          "Data events URL",
          "URL de eventos de datos",
        )}
      >
        {release.data_events_url ? (
          <Code>{cappedText(asciiUrl(release.data_events_url), 512)}</Code>
        ) : (
          nothing
        )}
      </Fact>
      <Fact label={tri(lang, "Notas", "Notes", "Notas")}>
        {release.notes.trim() ? (
          <span className="whitespace-pre-line [overflow-wrap:anywhere]">
            {cappedText(release.notes, 2000)}
          </span>
        ) : (
          nothing
        )}
      </Fact>
    </dl>
  );
}

/**
 * The third parties the release declared, beside the origins the check
 * found and the known trackers among them. An origin found and not declared
 * is the first thing to ask the developer about, so it is marked.
 */
export function ThirdParties({
  declared,
  detected,
  trackers,
  lang,
}: {
  declared: ReleaseDraftInput["third_parties"];
  detected: readonly string[];
  trackers: readonly string[];
  lang: UiLang;
}) {
  const known = new Set(declared.map((one) => arcadeAsciiHost(one.origin)));
  const tracked = new Set(trackers.map(arcadeAsciiHost));
  const found = [...new Set(detected.map(arcadeAsciiHost))].slice(0, 50);
  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-2">
      <section className="grid min-w-0 content-start gap-2">
        <h4 className="m-0 text-12 font-semibold text-dim">
          {tri(lang, "Declarados", "Declared", "Declarados")}
        </h4>
        {declared.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {declared.map((one, index) => (
              <li
                key={`${one.origin}-${index}`}
                className="grid min-w-0 gap-0.5 rounded-8 border border-edge bg-inset px-3 py-2"
              >
                <code className="font-mono text-12 break-all text-fg">
                  {arcadeAsciiHost(one.origin)}
                </code>
                <span className="text-12 leading-normal text-dim [overflow-wrap:anywhere]">
                  {cappedText(one.purpose, 200)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-12 text-muted">
            {tri(
              lang,
              "Nenhum terceiro declarado.",
              "No third party declared.",
              "Ningún tercero declarado.",
            )}
          </p>
        )}
      </section>
      <section className="grid min-w-0 content-start gap-2">
        <h4 className="m-0 text-12 font-semibold text-dim">
          {tri(
            lang,
            "Detectados na verificação",
            "Found by the check",
            "Detectados en la verificación",
          )}
        </h4>
        {found.length ? (
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {found.map((origin) => (
              <li
                key={origin}
                className="flex min-w-0 flex-wrap items-center gap-1.5"
              >
                <code
                  className={cn(
                    "font-mono text-12 break-all",
                    known.has(origin) ? "text-fg" : "text-warning",
                  )}
                >
                  {origin}
                </code>
                {!known.has(origin) && (
                  <span className={statusPillClass({ tone: "warning" })}>
                    {tri(lang, "Não declarado", "Undeclared", "No declarado")}
                  </span>
                )}
                {tracked.has(origin) && (
                  <span className={statusPillClass({ tone: "danger" })}>
                    {tri(
                      lang,
                      "Rastreador conhecido",
                      "Known tracker",
                      "Rastreador conocido",
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-12 text-muted">
            {tri(
              lang,
              "A verificação não encontrou outras origens.",
              "The check found no other origins.",
              "La verificación no encontró otros orígenes.",
            )}
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * A decoded host as ASCII text: every character outside printable ASCII
 * written as its code point (`\u{430}`), so a look-alike never reads as the
 * name it imitates, and a reviewer still sees which letters it is made of.
 * The decoding is the database's (`host_unicode`); nothing here decodes.
 */
export function escapedHost(text: string) {
  return Array.from(text, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return code >= 0x21 && code <= 0x7e
      ? character
      : `\\u{${code.toString(16)}}`;
  }).join("");
}

const dayCount = (count: number, lang: UiLang) =>
  count === 1
    ? tri(lang, "1 dia", "1 day", "1 día")
    : tri(lang, `${count} dias`, `${count} days`, `${count} días`);

/**
 * "Rede e domínio": what staff read of a release's host beyond its checks
 * (0131). The host in ASCII and, for an internationalized one, its decoded
 * form escaped beside it (the one place Arcade shows it); the registrable
 * domain, the registrar and the registration's age; the autonomous systems
 * the addresses are in; the network denylist entries the host matches; and
 * how many other accounts publish under the same domain. A fact the checker
 * never looked up, or could not, says so rather than being guessed. What
 * RDAP answered is shown as text, capped.
 */
export function NetworkFacts({
  network,
  host,
  lang,
}: {
  network: ArcadeReviewNetwork;
  /** The entry URL's host, in ASCII. */
  host: string | null;
  lang: UiLang;
}) {
  const unknown = (
    <span className="text-muted">
      {tri(lang, "Sem informação", "Not known", "Sin información")}
    </span>
  );
  return (
    <dl className="m-0 grid min-w-0 gap-2.5" data-arcade-network>
      {host && (
        <Fact label={tri(lang, "Host", "Host", "Host")}>
          <span className="grid min-w-0 gap-1">
            <Code>{host}</Code>
            {network.host_unicode && (
              <span
                className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-12 text-dim"
                data-host-escaped
              >
                <span>
                  {tri(
                    lang,
                    "Decodificado, com os caracteres não ASCII escapados:",
                    "Decoded, with the characters outside ASCII escaped:",
                    "Decodificado, con los caracteres no ASCII escapados:",
                  )}
                </span>
                <Code>
                  {cappedText(escapedHost(network.host_unicode), 600)}
                </Code>
              </span>
            )}
          </span>
        </Fact>
      )}
      <Fact
        label={tri(
          lang,
          "Domínio registrável",
          "Registrable domain",
          "Dominio registrable",
        )}
      >
        {network.registrable_domain ? (
          <Code>{network.registrable_domain}</Code>
        ) : (
          unknown
        )}
      </Fact>
      <Fact label={tri(lang, "Registrador", "Registrar", "Registrador")}>
        {network.registrar ? cappedText(network.registrar, 200) : unknown}
      </Fact>
      <Fact
        label={tri(
          lang,
          "Registro do domínio",
          "Domain registered",
          "Registro del dominio",
        )}
      >
        {network.registered_at ? (
          <span>
            {calendarDate(network.registered_at, lang)}
            {typeof network.domain_age_days === "number" && (
              <span className="text-muted">
                {" · "}
                {tri(
                  lang,
                  `há ${dayCount(network.domain_age_days, lang)}`,
                  `${dayCount(network.domain_age_days, lang)} ago`,
                  `hace ${dayCount(network.domain_age_days, lang)}`,
                )}
              </span>
            )}
          </span>
        ) : (
          unknown
        )}
      </Fact>
      <Fact label={tri(lang, "Redes", "Networks", "Redes")}>
        {network.asns.length ? (
          <ul className="m-0 grid list-none gap-1 p-0">
            {network.asns.slice(0, 8).map((one) => (
              <li key={one.asn} className="min-w-0 [overflow-wrap:anywhere]">
                <Code>{networkValueText("asn", String(one.asn))}</Code>
                {one.holder && (
                  <span className="text-dim">
                    {" "}
                    {cappedText(one.holder, 200)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          unknown
        )}
      </Fact>
      {network.flags.length > 0 && (
        <Fact
          label={tri(
            lang,
            "Lista de redes",
            "Network denylist",
            "Lista de redes",
          )}
        >
          <ul className="m-0 grid list-none gap-1.5 p-0" data-network-flags>
            {network.flags.slice(0, 20).map((flag) => (
              <li
                key={`${flag.kind}:${flag.value}`}
                className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1"
              >
                <span
                  className={statusPillClass({
                    tone: flag.action === "deny" ? "danger" : "warning",
                  })}
                >
                  {networkActionLabel(flag.action, lang)}
                </span>
                <span className="text-12 text-muted">
                  {networkKindLabel(flag.kind, lang)}
                </span>
                <Code>{networkValueText(flag.kind, flag.value)}</Code>
                {flag.reason && (
                  <span className="min-w-0 basis-full text-12 text-dim [overflow-wrap:anywhere]">
                    {cappedText(flag.reason, 200)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Fact>
      )}
      <Fact
        label={tri(
          lang,
          "Outras contas no domínio",
          "Other accounts on the domain",
          "Otras cuentas en el dominio",
        )}
      >
        {network.same_domain_accounts === 0 ? (
          <span className="text-muted">
            {tri(lang, "Nenhuma", "None", "Ninguna")}
          </span>
        ) : (
          <span className={cn(network.same_domain_banned > 0 && "text-danger")}>
            {tri(
              lang,
              `${network.same_domain_accounts} ${network.same_domain_accounts === 1 ? "conta" : "contas"}, ${network.same_domain_banned} ${network.same_domain_banned === 1 ? "suspensa" : "suspensas"}`,
              `${network.same_domain_accounts} ${network.same_domain_accounts === 1 ? "account" : "accounts"}, ${network.same_domain_banned} suspended`,
              `${network.same_domain_accounts} ${network.same_domain_accounts === 1 ? "cuenta" : "cuentas"}, ${network.same_domain_banned} ${network.same_domain_banned === 1 ? "suspendida" : "suspendidas"}`,
            )}
          </span>
        )}
      </Fact>
    </dl>
  );
}

/**
 * Who publishes (0131): an invited developer, or an account publishing
 * through open publishing, and how old the account is. Open publishing
 * brings developers nobody vouched for, so the review says which it is.
 */
export function PublisherFacts({
  publisher,
  username,
  lang,
}: {
  publisher: ArcadeReviewPublisher;
  username: string | null;
  lang: UiLang;
}) {
  return (
    <dl className="m-0 grid min-w-0 gap-2.5" data-arcade-publisher>
      <Fact label={tri(lang, "Conta", "Account", "Cuenta")}>
        {username ? (
          <span className="[overflow-wrap:anywhere]">@{username}</span>
        ) : (
          <span className="text-muted">
            {tri(lang, "Conta excluída", "Deleted account", "Cuenta eliminada")}
          </span>
        )}
      </Fact>
      <Fact label={tri(lang, "Convite", "Invitation", "Invitación")}>
        <span
          className={statusPillClass({
            tone: publisher.invited
              ? "success"
              : publisher.open_publishing
                ? "warning"
                : "neutral",
          })}
          data-publisher-invited={publisher.invited}
        >
          {publisher.invited
            ? tri(lang, "Convidado", "Invited", "Invitado")
            : publisher.open_publishing
              ? tri(
                  lang,
                  "Sem convite, pela publicação aberta",
                  "Not invited, through open publishing",
                  "Sin invitación, por la publicación abierta",
                )
              : tri(lang, "Sem convite", "Not invited", "Sin invitación")}
        </span>
      </Fact>
      <Fact
        label={tri(
          lang,
          "Idade da conta",
          "Account age",
          "Antigüedad de la cuenta",
        )}
      >
        {dayCount(publisher.account_age_days, lang)}
      </Fact>
    </dl>
  );
}
