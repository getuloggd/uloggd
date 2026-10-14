"use client";

import type { ReactNode } from "react";
import { statusPillClass } from "@/components/ui/status-pill";
import type { ReleaseDraftInput } from "@/features/arcade/contracts";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import {
  arcadeCapabilityWords,
  arcadeScopeWords,
} from "@/features/arcade/scopes";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  asciiUrl,
  cappedText,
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
