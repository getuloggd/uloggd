"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  CAPABILITIES,
  ORIENTATIONS,
  PLATFORMS,
  RELEASE_LIMITS,
  type ReleaseDraftInput,
} from "@/features/arcade/contracts";
import {
  arcadeCapabilityWords,
  arcadeScopeWords,
} from "@/features/arcade/scopes";
import {
  portalInput,
  portalSecondary,
} from "@/features/developers/components/portal/portal-ui";
import {
  arcadeGuideHref,
  type ArcadeGuideKey,
} from "@/features/docs/docs-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { orientationLabel, platformLabel } from "../moderation/arcade-labels";
import {
  CheckRow,
  Counter,
  FieldError,
  PortalField,
  PortalSelect,
  fieldDescribedBy,
} from "./portal-fields";
import { releaseFieldMessage, savedUrl } from "./portal-rules";

/** An empty release, for "Novo lançamento". */
export function blankRelease(): ReleaseDraftInput {
  return {
    entry_url: "",
    capabilities: [],
    scopes: [],
    orientation: "any",
    platforms: ["desktop"],
    third_parties: [],
    data_events_url: null,
    notes: "",
  };
}

/** A release's fields, as a new draft copies them ("Reenviar como novo lançamento"). */
export function releaseFields(release: ReleaseDraftInput): ReleaseDraftInput {
  return {
    entry_url: release.entry_url,
    capabilities: [...release.capabilities],
    scopes: [...release.scopes],
    orientation: release.orientation,
    platforms: [...release.platforms],
    third_parties: release.third_parties.map((one) => ({ ...one })),
    data_events_url: release.data_events_url,
    notes: release.notes,
  };
}

/**
 * What the API takes: trimmed, empty third-party rows dropped, an empty URL
 * as null, and each address with accents or another script in the ASCII
 * form it is saved in (`savedUrl`), which the form says under it.
 */
export function releaseBody(fields: ReleaseDraftInput): ReleaseDraftInput {
  const url = (value: string, as?: "origin") =>
    savedUrl(value, as) ?? value.trim();
  return {
    ...fields,
    entry_url: url(fields.entry_url),
    third_parties: fields.third_parties
      .map((one) => ({
        origin: url(one.origin, "origin"),
        purpose: one.purpose.trim(),
      }))
      .filter((one) => one.origin || one.purpose),
    data_events_url: fields.data_events_url?.trim()
      ? url(fields.data_events_url)
      : null,
  };
}

/**
 * "Será salvo como https://xn--...": the address an input will be saved as,
 * when that is not what was typed, tied to the input it is about.
 */
function SavedAs({
  id,
  url,
  lang,
  className,
}: {
  id: string;
  url: string;
  lang: UiLang;
  className?: string;
}) {
  return (
    <span
      id={id}
      className={cn("text-11 leading-snug font-normal text-dim", className)}
      data-arcade-saved-as
    >
      {tri(lang, "Será salvo como ", "Will be saved as ", "Se guardará como ")}
      <code className="font-mono text-fg [overflow-wrap:anywhere]">{url}</code>
    </span>
  );
}

/** The ids an input is described by, with its "Será salvo como" line when drawn. */
function describedWith(base: string | undefined, saved: string | null) {
  return [base, saved].filter(Boolean).join(" ") || undefined;
}

/** A server refusal about one field, in its own words (`url_invalid`...). */
export type ReleaseFieldRefusal = { field: string; message: string };

/**
 * A release's fields: the entry URL, what the frame may do, what the game
 * may learn, orientation and platforms, the third parties the game loads and
 * why, the data events URL (required with identify) and notes for the
 * reviewer. Every field is part of what is reviewed; a change after
 * submission is a new release. A refused field says what is wrong under it,
 * and the first one takes the focus.
 */
export function ReleaseForm({
  lang,
  fields,
  onChange,
  invalid,
  refusal = null,
  focusRefused = 0,
  disabled = false,
}: {
  lang: UiLang;
  fields: ReleaseDraftInput;
  onChange: (fields: ReleaseDraftInput) => void;
  /** The paths refused after a try: the schema's, or the one the server named. */
  invalid: ReadonlySet<string>;
  /** The server's refusal of one field when it has words of its own. */
  refusal?: ReleaseFieldRefusal | null;
  /** Bumped by each refused try, to move the focus to the first refused input. */
  focusRefused?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const identify = fields.scopes.includes("identify");
  const eventsMissing = identify && !fields.data_events_url?.trim();

  useEffect(() => {
    if (!focusRefused) return;
    box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRefused]);

  /**
   * What is wrong with the input at `path`, in words, or null. A refused
   * list (`third_parties`) marks each of its inputs; `exact` leaves those
   * out, for the one line said under the whole list.
   */
  const errorFor = (path: string, exact = false) => {
    const marks = (one: string) =>
      one === path ||
      (!exact && (one.startsWith(`${path}.`) || path.startsWith(`${one}.`)));
    if (refusal && marks(refusal.field)) return refusal.message;
    if (![...invalid].some(marks)) return null;
    if (path === "data_events_url" && eventsMissing)
      return t(
        "Obrigatória quando o jogo pede identify.",
        "Required when the game asks for identify.",
        "Obligatoria cuando el juego pide identify.",
      );
    return releaseFieldMessage(path, lang);
  };
  const bad = (path: string) => errorFor(path) !== null;
  const set = <K extends keyof ReleaseDraftInput>(
    key: K,
    value: ReleaseDraftInput[K],
  ) => onChange({ ...fields, [key]: value });

  // A hint, and the guide's section that says the rest.
  const guided = (
    hint: string,
    key: ArcadeGuideKey,
    label: string,
  ): ReactNode => (
    <>
      {hint}{" "}
      <Link
        href={arcadeGuideHref(lang, key)}
        className="font-semibold text-brand-bright no-underline hover:underline"
        data-ui
        data-arcade-guide={key}
      >
        {label}
      </Link>
    </>
  );
  const urlHint = guided(
    t(
      "https, na porta padrão, sem consulta nem fragmento: o uloggd acrescenta os parâmetros da partida. Uma origem por jogo, de preferência um subdomínio só dele.",
      "https, on the default port, with no query or fragment: uloggd adds the play's parameters. One origin per game, ideally a subdomain of its own.",
      "https, en el puerto predeterminado, sin consulta ni fragmento: uloggd añade los parámetros de la partida. Un origen por juego, de preferencia un subdominio propio.",
    ),
    "entryUrl",
    t("As regras da URL", "The URL rules", "Las reglas de la URL"),
  );
  const partiesError = errorFor("third_parties", true);
  const entrySaved = savedUrl(fields.entry_url);
  const eventsSaved = savedUrl(fields.data_events_url ?? "");

  return (
    <fieldset
      ref={box}
      className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0"
      disabled={disabled}
    >
      <PortalField
        label={t("URL de entrada", "Entry URL", "URL de entrada")}
        htmlFor={`${id}-url`}
        hint={urlHint}
        error={errorFor("entry_url")}
      >
        <input
          id={`${id}-url`}
          type="url"
          inputMode="url"
          className={cn(portalInput, "h-11 font-mono text-13")}
          value={fields.entry_url}
          maxLength={512}
          placeholder={t(
            "https://jogo.exemplo.com/",
            "https://game.example.com/",
            "https://juego.ejemplo.com/",
          )}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={bad("entry_url")}
          aria-describedby={describedWith(
            fieldDescribedBy(`${id}-url`, {
              hint: true,
              error: errorFor("entry_url"),
            }),
            entrySaved && `${id}-url-saved`,
          )}
          onChange={(event) => set("entry_url", event.target.value)}
        />
        {entrySaved && (
          <SavedAs id={`${id}-url-saved`} url={entrySaved} lang={lang} />
        )}
      </PortalField>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-12 font-semibold text-dim">
          {t(
            "O que o jogo pode pedir ao jogador",
            "What the game may ask the player",
            "Lo que el juego puede pedir al jugador",
          )}
        </legend>
        <CheckRow
          title={arcadeScopeWords("identify", lang).title}
          detail={arcadeScopeWords("identify", lang).detail}
          checked={identify}
          onChange={(on) => set("scopes", on ? ["identify"] : [])}
        />
        {bad("scopes") && <FieldError>{errorFor("scopes")}</FieldError>}
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-12 font-semibold text-dim">
          {t(
            "O que o jogo pode fazer na página",
            "What the game may do on the page",
            "Lo que el juego puede hacer en la página",
          )}
        </legend>
        <div className="grid gap-2 md:grid-cols-2">
          {CAPABILITIES.map((capability) => (
            <CheckRow
              key={capability}
              title={arcadeCapabilityWords(capability, lang).title}
              detail={arcadeCapabilityWords(capability, lang).detail}
              checked={fields.capabilities.includes(capability)}
              onChange={(on) =>
                set(
                  "capabilities",
                  on
                    ? [...new Set([...fields.capabilities, capability])]
                    : fields.capabilities.filter((one) => one !== capability),
                )
              }
            />
          ))}
        </div>
        {bad("capabilities") && (
          <FieldError>{errorFor("capabilities")}</FieldError>
        )}
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <PortalField
          label={t("Orientação", "Orientation", "Orientación")}
          htmlFor={`${id}-orientation`}
          error={errorFor("orientation")}
        >
          <PortalSelect
            label={t("Orientação", "Orientation", "Orientación")}
            value={fields.orientation}
            disabled={disabled}
            invalid={bad("orientation")}
            describedBy={fieldDescribedBy(`${id}-orientation`, {
              error: errorFor("orientation"),
            })}
            options={ORIENTATIONS.map((one) => ({
              value: one,
              label: orientationLabel(one, lang),
            }))}
            onChange={(value) =>
              set("orientation", value as ReleaseDraftInput["orientation"])
            }
          />
        </PortalField>
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-2 text-12 font-semibold text-dim">
            {t("Plataformas", "Platforms", "Plataformas")}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {PLATFORMS.map((platform) => (
              <CheckRow
                key={platform}
                title={platformLabel(platform, lang)}
                checked={fields.platforms.includes(platform)}
                onChange={(on) =>
                  set(
                    "platforms",
                    on
                      ? [...new Set([...fields.platforms, platform])]
                      : fields.platforms.filter((one) => one !== platform),
                  )
                }
              />
            ))}
          </div>
          {bad("platforms") && (
            <FieldError>
              {t(
                "Escolha pelo menos uma.",
                "Choose at least one.",
                "Elige al menos una.",
              )}
            </FieldError>
          )}
        </fieldset>
      </div>

      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-2 text-12 font-semibold text-dim">
          {t("Terceiros", "Third parties", "Terceros")}
        </legend>
        <p className="-mt-1 text-12 leading-relaxed text-muted">
          {t(
            "Cada serviço de fora que o jogo carrega ou chama, com a finalidade. A verificação compara com o que encontra, e rastreadores e anúncios não são aceitos.",
            "Every outside service the game loads or calls, with its purpose. The check compares them with what it finds, and trackers and ads are not accepted.",
            "Cada servicio externo que el juego carga o llama, con su finalidad. La verificación los compara con lo que encuentra, y no se aceptan rastreadores ni anuncios.",
          )}
        </p>
        {fields.third_parties.map((party, index) => {
          const origin = `third_parties.${index}.origin`;
          const purpose = `third_parties.${index}.purpose`;
          const originError = errorFor(origin, true);
          const purposeError = errorFor(purpose, true);
          const originSaved = savedUrl(party.origin, "origin");
          const rowError = `${id}-party-${index}`;
          return (
            <div
              key={index}
              className="grid min-w-0 gap-2 rounded-12 border border-line bg-inset p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-start"
            >
              <input
                className={cn(portalInput, "h-10 bg-panel font-mono text-12")}
                value={party.origin}
                maxLength={512}
                placeholder={t(
                  "https://api.exemplo.com",
                  "https://api.example.com",
                  "https://api.ejemplo.com",
                )}
                spellCheck={false}
                aria-label={t(
                  `Origem do terceiro ${index + 1}`,
                  `Third party ${index + 1} origin`,
                  `Origen del tercero ${index + 1}`,
                )}
                aria-invalid={bad(origin)}
                aria-describedby={
                  [
                    originError ? `${rowError}-origin` : null,
                    originSaved ? `${rowError}-origin-saved` : null,
                    partiesError ? `${id}-parties-error` : null,
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onChange={(event) =>
                  set(
                    "third_parties",
                    fields.third_parties.map((one, at) =>
                      at === index
                        ? { ...one, origin: event.target.value }
                        : one,
                    ),
                  )
                }
              />
              <div className="flex min-w-0 flex-col gap-1">
                <input
                  className={cn(portalInput, "h-10 bg-panel")}
                  value={party.purpose}
                  maxLength={RELEASE_LIMITS.purpose}
                  placeholder={t(
                    "Para que serve",
                    "What it is for",
                    "Para qué sirve",
                  )}
                  aria-label={t(
                    `Finalidade do terceiro ${index + 1}`,
                    `Third party ${index + 1} purpose`,
                    `Finalidad del tercero ${index + 1}`,
                  )}
                  aria-invalid={bad(purpose)}
                  aria-describedby={
                    [
                      purposeError ? `${rowError}-purpose` : null,
                      partiesError ? `${id}-parties-error` : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  onChange={(event) =>
                    set(
                      "third_parties",
                      fields.third_parties.map((one, at) =>
                        at === index
                          ? { ...one, purpose: event.target.value }
                          : one,
                      ),
                    )
                  }
                />
              </div>
              <button
                type="button"
                className={cn(
                  portalSecondary,
                  "min-h-10 justify-self-start px-3",
                )}
                aria-label={t(
                  `Tirar o terceiro ${index + 1}`,
                  `Remove third party ${index + 1}`,
                  `Quitar el tercero ${index + 1}`,
                )}
                data-ui
                onClick={() =>
                  set(
                    "third_parties",
                    fields.third_parties.filter((_, at) => at !== index),
                  )
                }
              >
                <Trash2 size={14} aria-hidden />
              </button>
              {originError && (
                <FieldError id={`${rowError}-origin`} className="sm:col-span-3">
                  {originError}
                </FieldError>
              )}
              {originSaved && (
                <SavedAs
                  id={`${rowError}-origin-saved`}
                  url={originSaved}
                  lang={lang}
                  className="sm:col-span-3"
                />
              )}
              {purposeError && (
                <FieldError
                  id={`${rowError}-purpose`}
                  className="sm:col-span-3"
                >
                  {purposeError}
                </FieldError>
              )}
            </div>
          );
        })}
        {partiesError && (
          <FieldError id={`${id}-parties-error`}>{partiesError}</FieldError>
        )}
        <button
          type="button"
          className={cn(portalSecondary, "self-start")}
          disabled={fields.third_parties.length >= RELEASE_LIMITS.third_parties}
          data-ui
          onClick={() =>
            set("third_parties", [
              ...fields.third_parties,
              { origin: "", purpose: "" },
            ])
          }
        >
          <Plus size={15} aria-hidden />
          {t("Adicionar terceiro", "Add a third party", "Añadir un tercero")}
        </button>
      </fieldset>

      <PortalField
        label={t(
          identify
            ? "URL de eventos de dados"
            : "URL de eventos de dados (opcional)",
          identify ? "Data events URL" : "Data events URL (optional)",
          identify
            ? "URL de eventos de datos"
            : "URL de eventos de datos (opcional)",
        )}
        htmlFor={`${id}-events`}
        error={errorFor("data_events_url")}
        hint={guided(
          t(
            "Onde o uloggd avisa quando um jogador revoga, esquece o jogo, muda o apelido ou apaga a conta. Obrigatória com identify.",
            "Where uloggd tells you when a player revokes, forgets the game, changes the nickname or deletes the account. Required with identify.",
            "Donde uloggd te avisa cuando un jugador revoca, olvida el juego, cambia el apodo o borra la cuenta. Obligatoria con identify.",
          ),
          "dataEventsUrl",
          t("Como recebê-los", "How to receive them", "Cómo recibirlos"),
        )}
      >
        <input
          id={`${id}-events`}
          type="url"
          inputMode="url"
          className={cn(portalInput, "h-11 font-mono text-13")}
          value={fields.data_events_url ?? ""}
          maxLength={512}
          placeholder={t(
            "https://jogo.exemplo.com/uloggd-events",
            "https://game.example.com/uloggd-events",
            "https://juego.ejemplo.com/uloggd-events",
          )}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={bad("data_events_url")}
          aria-describedby={describedWith(
            fieldDescribedBy(`${id}-events`, {
              hint: true,
              error: errorFor("data_events_url"),
            }),
            eventsSaved && `${id}-events-saved`,
          )}
          onChange={(event) =>
            set("data_events_url", event.target.value || null)
          }
        />
        {eventsSaved && (
          <SavedAs id={`${id}-events-saved`} url={eventsSaved} lang={lang} />
        )}
      </PortalField>

      <PortalField
        label={t(
          "Notas para a revisão",
          "Notes for the review",
          "Notas para la revisión",
        )}
        htmlFor={`${id}-notes`}
        error={errorFor("notes")}
        hint={t(
          "Por que o jogo precisa de cada recurso e permissão, e o que quem revisa precisa saber para jogar.",
          "Why the game needs each capability and permission, and what the reviewer needs to know to play.",
          "Por qué el juego necesita cada recurso y permiso, y lo que quien revisa necesita saber para jugar.",
        )}
      >
        <textarea
          id={`${id}-notes`}
          className={cn(portalInput, "py-3 leading-relaxed")}
          value={fields.notes}
          maxLength={RELEASE_LIMITS.notes}
          aria-invalid={bad("notes")}
          aria-describedby={fieldDescribedBy(`${id}-notes`, {
            hint: true,
            error: errorFor("notes"),
          })}
          onChange={(event) => set("notes", event.target.value)}
        />
        <Counter value={fields.notes} max={RELEASE_LIMITS.notes} />
      </PortalField>
    </fieldset>
  );
}
