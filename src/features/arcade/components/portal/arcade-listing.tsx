"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, LoaderCircle, Send } from "lucide-react";
import { statusPillClass } from "@/components/ui/status-pill";
import { Toggle } from "@/components/ui/toggle";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import {
  AGE_RATINGS,
  ARCADE_LOCALES,
  ARCADE_TAGS,
  LISTING_LIMITS,
  PLATFORMS,
  listingDraftInputSchema,
  type ArcadeOwnerView,
  type ArcadeTag,
  type Listing,
  type ListingDraftInput,
  type ListingResponse,
  type Locale,
} from "@/features/arcade/contracts";
import { arcadeCountryName } from "@/features/arcade/consent";
import { FlagMark } from "@/components/shared/flag-mark";
import {
  ArcadeRatingBadge,
  arcadeRatingText,
} from "@/features/arcade/components/common/rating-badge";
import { arcadeTagLabel, isArcadeTag } from "@/features/arcade/tags";
import {
  formError,
  portalCard,
  portalInput,
  portalPrimary,
  portalSecondary,
} from "@/features/developers/components/portal/portal-ui";
import { api } from "@/shared/api/api-client";
import { RelativeTime } from "@/components/shared/relative-time";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  listingStatusLabel,
  platformLabel,
  revisionStatusTone,
  reviewReasonLabel,
} from "../moderation/arcade-labels";
import { MediaStrip } from "../moderation/listing-diff";
import {
  arcadePath,
  portalFailure,
  useArcadePortal,
  type PortalFailure,
} from "./arcade-portal-data";
import { ArcadeMedia } from "./arcade-media";
import {
  CheckRow,
  Counter,
  FieldError,
  PortalField,
  PortalSelect,
  fieldDescribedBy,
  orientationOptions,
} from "./portal-fields";
import {
  fieldsRefusedMessage,
  listingFieldMessage,
  listingSource,
  pathRefused,
  rejectedListing,
  serverFieldMarks,
} from "./portal-rules";
import { ArcadeSignInAgain } from "./sign-in-again";
import { ArcadeTermsAgain } from "./terms-dialog";

const LOCALE_NAMES: Record<Locale, string> = {
  "pt-BR": "Português",
  en: "English",
  es: "Español",
};

/** The flag each language is shown by, as the site's language menu has it. */
const LOCALE_FLAGS: Record<Locale, string> = {
  "pt-BR": "BR",
  en: "US",
  es: "ES",
};

/**
 * The editor's starting point: the draft, else what is in review, else the
 * page moderation refused (so the refused text is there to fix), else what
 * is live.
 */
function initialFields(app: ArcadeOwnerView, lang: UiLang): ListingDraftInput {
  const base = listingSource(app);
  if (base)
    return {
      name: base.name,
      tagline: base.tagline,
      description: {
        default_locale: base.description.default_locale,
        "pt-BR": base.description["pt-BR"] ?? "",
        en: base.description.en ?? "",
        es: base.description.es ?? "",
      },
      // Only tags this build offers: one it does not know yet could not be
      // shown as chosen, nor taken off.
      tags: base.tags.filter(isArcadeTag),
      age_rating: base.age_rating,
      orientation: base.orientation,
      platforms: [...base.platforms],
      privacy_url: base.privacy_url,
      terms_url: base.terms_url,
      support_url: base.support_url,
      controller_name: base.controller_name,
      controller_country: base.controller_country,
      privacy_contact: base.privacy_contact,
    };
  return {
    name: "",
    tagline: "",
    description: { default_locale: lang, "pt-BR": "", en: "", es: "" },
    tags: [],
    age_rating: "L",
    orientation: "any",
    platforms: ["desktop"],
    privacy_url: "",
    terms_url: null,
    support_url: "",
    controller_name: "",
    controller_country: "BR",
    privacy_contact: "",
  };
}

/** What the API takes: empty descriptions left out, the optional URL as null. */
function payload(fields: ListingDraftInput): ListingDraftInput {
  const description: ListingDraftInput["description"] = {
    default_locale: fields.description.default_locale,
  };
  for (const locale of ARCADE_LOCALES) {
    const text = fields.description[locale]?.trim();
    if (text) description[locale] = text;
  }
  return {
    ...fields,
    name: fields.name.trim(),
    tagline: fields.tagline.trim(),
    description,
    privacy_url: fields.privacy_url.trim(),
    terms_url: fields.terms_url?.trim() ? fields.terms_url.trim() : null,
    support_url: fields.support_url.trim(),
    controller_name: fields.controller_name.trim(),
    controller_country: fields.controller_country.trim().toUpperCase(),
    privacy_contact: fields.privacy_contact.trim(),
  };
}

/** Every input of the form, by the path its refusals name. */
const LISTING_PATHS = [
  "name",
  "tagline",
  "description",
  ...ARCADE_LOCALES.map((locale) => `description.${locale}`),
  "tags",
  "age_rating",
  "orientation",
  "platforms",
  "privacy_url",
  "terms_url",
  "support_url",
  "controller_name",
  "controller_country",
  "privacy_contact",
];

/**
 * The store's tags, picked from the fixed list the database accepts, in the
 * reader's alphabetical order. Once five are on, the rest wait until one
 * comes off, so the count can never pass the limit.
 */
function TagPicker({
  lang,
  value,
  invalid,
  onChange,
}: {
  lang: UiLang;
  value: ArcadeTag[];
  invalid: boolean;
  onChange: (tags: ArcadeTag[]) => void;
}) {
  const id = useId();
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const tags = useMemo(
    () =>
      ARCADE_TAGS.map((tag) => ({
        tag,
        label: arcadeTagLabel(tag, lang),
      })).sort((a, b) => a.label.localeCompare(b.label, lang)),
    [lang],
  );
  const full = value.length >= LISTING_LIMITS.tags;
  return (
    <fieldset
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
      aria-describedby={`${id}-hint`}
      data-arcade-tags
    >
      <legend className="mb-2 text-12 font-semibold text-dim">
        {t("Etiquetas", "Tags", "Etiquetas")}
      </legend>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {tags.map(({ tag, label }) => {
          const on = value.includes(tag);
          return (
            <Toggle
              key={tag}
              pressed={on}
              disabled={!on && full}
              onPressedChange={(pressed) =>
                onChange(
                  pressed
                    ? [...value, tag]
                    : value.filter((other) => other !== tag),
                )
              }
              className="inline-flex min-h-8 items-center gap-1.5 px-3 text-12 font-medium transition-colors duration-(--motion-quick) pointer-coarse:min-h-10"
              data-ui
              data-arcade-tag={tag}
            >
              {on && <Check size={12} aria-hidden />}
              {label}
            </Toggle>
          );
        })}
      </div>
      <div className="flex items-start justify-between gap-3">
        <span
          id={`${id}-hint`}
          className={cn("text-11", invalid ? "text-danger" : "text-muted")}
        >
          {invalid
            ? t(
                "Uma destas etiquetas não foi aceita. Troque-a e salve de novo.",
                "One of these tags was not accepted. Change it and save again.",
                "Una de estas etiquetas no fue aceptada. Cámbiala y guarda de nuevo.",
              )
            : full
              ? t(
                  "Tire uma para escolher outra.",
                  "Remove one to choose another.",
                  "Quita una para elegir otra.",
                )
              : t(
                  `Escolha até ${LISTING_LIMITS.tags} que descrevam o jogo.`,
                  `Choose up to ${LISTING_LIMITS.tags} that describe the game.`,
                  `Elige hasta ${LISTING_LIMITS.tags} que describan el juego.`,
                )}
        </span>
        <span
          className="flex-none text-11 text-muted tabular-nums"
          aria-live="polite"
        >
          {t(
            `${value.length} de ${LISTING_LIMITS.tags}`,
            `${value.length} of ${LISTING_LIMITS.tags}`,
            `${value.length} de ${LISTING_LIMITS.tags}`,
          )}
        </span>
      </div>
    </fieldset>
  );
}

/**
 * The store page: what players read about the game, edited as one draft and
 * sent for review. Players keep seeing the approved page until the next one
 * is approved, so it stays in sight beside the draft. Only a higher age
 * rating takes effect at submission, before review.
 */
export function ArcadeListing({
  lang,
  app,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
}) {
  const { appId, storeListing } = useArcadePortal();
  const id = useId();
  const [fields, setFields] = useState(() => initialFields(app, lang));
  const [saved, setSaved] = useState(() =>
    JSON.stringify(payload(initialFields(app, lang))),
  );
  const [pending, setPending] = useState<"save" | "submit" | null>(null);
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  /** Bumped by a refused save: the first refused input takes the focus. */
  const [focusRefused, setFocusRefused] = useState(0);
  const form = useRef<HTMLFormElement>(null);

  const body = payload(fields);
  const dirty = JSON.stringify(body) !== saved;
  const parsed = listingDraftInputSchema.safeParse(body);
  const invalid = useMemo(() => {
    const set = new Set<string>();
    if (!parsed.success)
      for (const issue of parsed.error.issues) set.add(issue.path.join("."));
    return set;
  }, [parsed]);
  /** The input the server named in its refusal, if any input here is it. */
  const named =
    failure?.field &&
    LISTING_PATHS.some((path) => serverFieldMarks(failure.field, path))
      ? failure.field
      : null;
  /**
   * What is wrong with the input at `path`, in words, or null: the field
   * the server named first, then the schema's misses once a save was tried.
   * `exact` leaves out a refusal of the whole group the input is in.
   */
  const errorFor = (path: string, exact = false) => {
    if (named && (exact ? named === path : serverFieldMarks(named, path)))
      return failure?.reason === "fields_invalid"
        ? listingFieldMessage(path, lang, named)
        : (failure?.message ?? null);
    if (tried && (exact ? invalid.has(path) : pathRefused(invalid, path)))
      return listingFieldMessage(path, lang);
    return null;
  };
  const bad = (path: string) => errorFor(path) !== null;
  // The rule over every description (the main one is required), said once
  // under all three.
  const descriptionError = errorFor("description", true);
  const inReview = app.listing.pending;
  const removed = app.status === "removed";
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  useEffect(() => {
    if (!focusRefused) return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRefused]);

  /** A refusal: said under the inputs it names, which take the focus. */
  function refused(failed: PortalFailure) {
    setFailure(failed);
    setFocusRefused((count) => count + 1);
  }
  // When the refusal is about inputs here, their own words are under them
  // and the line above the buttons only points there.
  const said =
    failure && (named ? fieldsRefusedMessage(lang) : failure.message);

  const set = <K extends keyof ListingDraftInput>(
    key: K,
    value: ListingDraftInput[K],
  ) => setFields((current) => ({ ...current, [key]: value }));

  async function save(): Promise<Listing | null> {
    setTried(true);
    if (!parsed.success) {
      setNotice(null);
      refused({
        reason: "fields_invalid",
        need: null,
        message: fieldsRefusedMessage(lang),
      });
      return null;
    }
    const { data } = await api.put<ListingResponse>(
      arcadePath(appId, "/listing"),
      body,
    );
    storeListing(data.listing);
    setSaved(JSON.stringify(body));
    return data.listing;
  }

  async function onSave(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending("save");
    setFailure(null);
    setNotice(null);
    try {
      if (await save())
        setNotice(t("Rascunho salvo.", "Draft saved.", "Borrador guardado."));
    } catch (error) {
      refused(portalFailure(error, lang));
    } finally {
      setPending(null);
    }
  }

  async function onSubmit() {
    if (pending) return;
    setPending("submit");
    setFailure(null);
    setNotice(null);
    try {
      if (dirty || !app.listing.draft) {
        if (!(await save())) return;
      }
      const { data } = await api.post<ListingResponse>(
        arcadePath(appId, "/listing/submit"),
      );
      storeListing(data.listing);
      setNotice(
        t(
          "Enviada para revisão. Os jogadores continuam vendo a página aprovada até a nova ser aprovada.",
          "Submitted for review. Players keep seeing the approved page until the new one is approved.",
          "Enviada a revisión. Los jugadores siguen viendo la página aprobada hasta que se apruebe la nueva.",
        ),
      );
    } catch (error) {
      refused(portalFailure(error, lang));
    } finally {
      setPending(null);
    }
  }

  // A draft is never reviewed: the reasons are on the revision that was
  // refused, shown until something newer is sent.
  const review = rejectedListing(app)?.review ?? null;
  const countryName = /^[A-Z]{2}$/.test(
    fields.controller_country.trim().toUpperCase(),
  )
    ? arcadeCountryName(fields.controller_country.trim().toUpperCase(), lang)
    : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-start">
      <UnsavedChangesGuard dirty={dirty && pending === null} lang={lang} />
      <div className="flex min-w-0 flex-col gap-6">
        {review && review.decision === "rejected" && (
          <section className="flex flex-col gap-2 rounded-16 border border-danger/30 bg-danger/6 p-5">
            <h2 className="text-15 font-semibold text-fg">
              {t(
                "A última revisão recusou a página",
                "The last review rejected the page",
                "La última revisión rechazó la página",
              )}
            </h2>
            {review.reasons.length > 0 && (
              <ul className="m-0 list-disc pl-5 text-13 leading-relaxed text-dim">
                {review.reasons.map((reason) => (
                  <li key={reason}>{reviewReasonLabel(reason, lang)}</li>
                ))}
              </ul>
            )}
            {review.note_to_developer && (
              <p className="text-13 leading-relaxed whitespace-pre-line text-fg [overflow-wrap:anywhere]">
                {review.note_to_developer}
              </p>
            )}
            <Link
              href={arcadeGuideHref(lang, "refusalReasons")}
              className="self-start text-13 font-semibold text-brand-bright no-underline hover:underline"
              data-ui
              data-arcade-guide="refusalReasons"
            >
              {t(
                "O que cada motivo quer dizer",
                "What each reason means",
                "Qué significa cada motivo",
              )}
            </Link>
          </section>
        )}

        <form
          ref={form}
          className={cn(portalCard, "flex flex-col gap-5 p-5 sm:p-6")}
          onSubmit={onSave}
          aria-labelledby={`${id}-title`}
          noValidate
        >
          <div className="flex flex-col gap-1.5">
            <h2 id={`${id}-title`} className="text-17 font-semibold text-fg">
              {t("Rascunho", "Draft", "Borrador")}
            </h2>
            <p className="text-13 leading-relaxed text-dim">
              {t(
                "Tudo aqui é revisado antes de aparecer na loja.",
                "Everything here is reviewed before it shows in the store.",
                "Todo aquí se revisa antes de aparecer en la tienda.",
              )}
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <PortalField
              label={uiText(lang).name}
              htmlFor={`${id}-name`}
              error={errorFor("name")}
              hint={
                <>
                  {t(
                    'Não pode conter "uloggd", "oficial" nem "verificado".',
                    'It cannot contain "uloggd", "official" or "verified".',
                    'No puede contener "uloggd", "oficial" ni "verificado".',
                  )}{" "}
                  <Link
                    href={arcadeGuideHref(lang, "names")}
                    className="font-semibold text-brand-bright no-underline hover:underline"
                    data-ui
                    data-arcade-guide="names"
                  >
                    {t("Regras de nomes", "Name rules", "Reglas de nombres")}
                  </Link>
                </>
              }
            >
              <input
                id={`${id}-name`}
                className={cn(portalInput, "h-11")}
                value={fields.name}
                maxLength={LISTING_LIMITS.name[1]}
                aria-invalid={bad("name")}
                aria-describedby={fieldDescribedBy(`${id}-name`, {
                  hint: true,
                  error: errorFor("name"),
                })}
                onChange={(event) => set("name", event.target.value)}
              />
              <Counter value={fields.name} max={LISTING_LIMITS.name[1]} />
            </PortalField>
            <PortalField
              label={t("Frase de apresentação", "Tagline", "Eslogan")}
              htmlFor={`${id}-tagline`}
              error={errorFor("tagline")}
            >
              <input
                id={`${id}-tagline`}
                className={cn(portalInput, "h-11")}
                value={fields.tagline}
                maxLength={LISTING_LIMITS.tagline}
                aria-invalid={bad("tagline")}
                aria-describedby={fieldDescribedBy(`${id}-tagline`, {
                  error: errorFor("tagline"),
                })}
                onChange={(event) => set("tagline", event.target.value)}
              />
              <Counter value={fields.tagline} max={LISTING_LIMITS.tagline} />
            </PortalField>
          </div>

          <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
            <legend className="mb-3 text-12 font-semibold text-dim">
              {uiText(lang).description}
            </legend>
            <PortalField
              label={t("Idioma principal", "Main language", "Idioma principal")}
              hint={t(
                "A descrição neste idioma é obrigatória; as outras aparecem para quem usa o site nelas.",
                "The description in this language is required; the others show to people using the site in them.",
                "La descripción en este idioma es obligatoria; las otras aparecen a quien usa el sitio en ellas.",
              )}
            >
              <PortalSelect
                label={t(
                  "Idioma principal",
                  "Main language",
                  "Idioma principal",
                )}
                value={fields.description.default_locale}
                options={ARCADE_LOCALES.map((locale) => ({
                  value: locale,
                  label: LOCALE_NAMES[locale],
                  icon: <FlagMark region={LOCALE_FLAGS[locale]} />,
                }))}
                onChange={(value) =>
                  set("description", {
                    ...fields.description,
                    default_locale: value as Locale,
                  })
                }
                className="sm:max-w-64"
              />
            </PortalField>
            {ARCADE_LOCALES.map((locale) => {
              const control = `${id}-description-${locale}`;
              const own = errorFor(`description.${locale}`, true);
              // The rule over all three (the main one is required, none may
              // hold invisible characters) marks the main one and any that
              // has text, since the refusal cannot say which.
              const shared =
                descriptionError !== null &&
                (locale === fields.description.default_locale ||
                  Boolean(fields.description[locale]?.trim()));
              return (
                <PortalField
                  key={locale}
                  htmlFor={control}
                  error={own}
                  label={`${LOCALE_NAMES[locale]}${
                    locale === fields.description.default_locale
                      ? ""
                      : t(" (opcional)", " (optional)", " (opcional)")
                  }`}
                >
                  <textarea
                    id={control}
                    className={cn(portalInput, "py-3 leading-relaxed")}
                    value={fields.description[locale] ?? ""}
                    maxLength={LISTING_LIMITS.description}
                    aria-invalid={own !== null || shared}
                    aria-describedby={
                      [
                        fieldDescribedBy(control, { error: own }),
                        shared ? `${id}-description-error` : null,
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    onChange={(event) =>
                      set("description", {
                        ...fields.description,
                        [locale]: event.target.value,
                      })
                    }
                  />
                  <Counter
                    value={fields.description[locale] ?? ""}
                    max={LISTING_LIMITS.description}
                  />
                </PortalField>
              );
            })}
            {descriptionError && (
              <FieldError id={`${id}-description-error`}>
                {descriptionError}
              </FieldError>
            )}
          </fieldset>

          <TagPicker
            lang={lang}
            value={fields.tags}
            invalid={bad("tags")}
            onChange={(tags) => set("tags", tags)}
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <PortalField
              label={t(
                "Classificação indicativa",
                "Age rating",
                "Clasificación por edad",
              )}
              htmlFor={`${id}-rating`}
              error={errorFor("age_rating")}
              hint={t(
                "Revisada como o resto da página. Só um aumento vale já no envio.",
                "Reviewed like the rest of the page. Only a higher rating takes effect at submission.",
                "Se revisa como el resto de la página. Solo un aumento rige ya al enviar.",
              )}
            >
              <PortalSelect
                label={t(
                  "Classificação indicativa",
                  "Age rating",
                  "Clasificación por edad",
                )}
                value={fields.age_rating}
                options={AGE_RATINGS.map((rating) => ({
                  value: rating,
                  label: `${rating}: ${arcadeRatingText(rating, lang)}`,
                  icon: (
                    <ArcadeRatingBadge
                      rating={rating}
                      lang={lang}
                      size={16}
                      decorative
                    />
                  ),
                }))}
                invalid={bad("age_rating")}
                describedBy={fieldDescribedBy(`${id}-rating`, {
                  hint: true,
                  error: errorFor("age_rating"),
                })}
                onChange={(value) =>
                  set("age_rating", value as ListingDraftInput["age_rating"])
                }
              />
            </PortalField>
            <PortalField
              label={t("Orientação", "Orientation", "Orientación")}
              htmlFor={`${id}-orientation`}
              error={errorFor("orientation")}
            >
              <PortalSelect
                label={t("Orientação", "Orientation", "Orientación")}
                value={fields.orientation}
                options={orientationOptions(lang)}
                invalid={bad("orientation")}
                describedBy={fieldDescribedBy(`${id}-orientation`, {
                  error: errorFor("orientation"),
                })}
                onChange={(value) =>
                  set("orientation", value as ListingDraftInput["orientation"])
                }
              />
            </PortalField>
          </div>

          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
            <legend className="mb-2 text-12 font-semibold text-dim">
              {t("Plataformas", "Platforms", "Plataformas")}
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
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

          <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
            <legend className="mb-3 text-12 font-semibold text-dim">
              {t(
                "Quem responde pelo jogo",
                "Who answers for the game",
                "Quién responde por el juego",
              )}
            </legend>
            <p className="-mt-1 text-12 leading-relaxed text-muted">
              {t(
                "Aparece na loja e no aviso que o jogador lê antes de jogar: quem trata os dados do jogador, de onde, e como falar sobre privacidade.",
                "It shows in the store and in the notice players read before playing: who handles their data, from where, and how to ask about privacy.",
                "Aparece en la tienda y en el aviso que el jugador lee antes de jugar: quién trata sus datos, desde dónde, y cómo consultar sobre privacidad.",
              )}{" "}
              <Link
                href={arcadeGuideHref(lang, "controller")}
                className="font-semibold text-brand-bright no-underline hover:underline"
                data-ui
                data-arcade-guide="controller"
              >
                {t(
                  "O que cada campo pede",
                  "What each field asks for",
                  "Qué pide cada campo",
                )}
              </Link>
            </p>
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <PortalField
                label={t(
                  "Responsável (pessoa ou empresa)",
                  "Controller (person or company)",
                  "Responsable (persona o empresa)",
                )}
                htmlFor={`${id}-controller`}
                error={errorFor("controller_name")}
              >
                <input
                  id={`${id}-controller`}
                  className={cn(portalInput, "h-11")}
                  value={fields.controller_name}
                  maxLength={LISTING_LIMITS.controller_name[1]}
                  aria-invalid={bad("controller_name")}
                  aria-describedby={fieldDescribedBy(`${id}-controller`, {
                    error: errorFor("controller_name"),
                  })}
                  onChange={(event) =>
                    set("controller_name", event.target.value)
                  }
                />
              </PortalField>
              <PortalField
                label={t(
                  "País (código ISO)",
                  "Country (ISO code)",
                  "País (código ISO)",
                )}
                htmlFor={`${id}-country`}
                error={errorFor("controller_country")}
                hint={
                  countryName ??
                  t(
                    "Duas letras, como BR.",
                    "Two letters, like BR.",
                    "Dos letras, como BR.",
                  )
                }
              >
                <input
                  id={`${id}-country`}
                  className={cn(portalInput, "h-11 uppercase")}
                  value={fields.controller_country}
                  maxLength={2}
                  autoComplete="off"
                  aria-invalid={bad("controller_country")}
                  aria-describedby={fieldDescribedBy(`${id}-country`, {
                    hint: true,
                    error: errorFor("controller_country"),
                  })}
                  onChange={(event) =>
                    set("controller_country", event.target.value.toUpperCase())
                  }
                />
              </PortalField>
            </div>
            <PortalField
              label={t(
                "Contato de privacidade",
                "Privacy contact",
                "Contacto de privacidad",
              )}
              htmlFor={`${id}-contact`}
              error={errorFor("privacy_contact")}
              hint={t(
                "Um e-mail ou uma página https.",
                "An email address or an https page.",
                "Un correo o una página https.",
              )}
            >
              <input
                id={`${id}-contact`}
                className={cn(portalInput, "h-11")}
                value={fields.privacy_contact}
                maxLength={LISTING_LIMITS.privacy_contact}
                aria-invalid={bad("privacy_contact")}
                aria-describedby={fieldDescribedBy(`${id}-contact`, {
                  hint: true,
                  error: errorFor("privacy_contact"),
                })}
                onChange={(event) => set("privacy_contact", event.target.value)}
              />
            </PortalField>
            <div className="grid gap-5 sm:grid-cols-2">
              <PortalField
                label={t(
                  "Política de privacidade",
                  "Privacy policy",
                  "Política de privacidad",
                )}
                htmlFor={`${id}-privacy`}
                error={errorFor("privacy_url")}
              >
                <input
                  id={`${id}-privacy`}
                  type="url"
                  inputMode="url"
                  className={cn(portalInput, "h-11")}
                  value={fields.privacy_url}
                  placeholder="https://"
                  aria-invalid={bad("privacy_url")}
                  aria-describedby={fieldDescribedBy(`${id}-privacy`, {
                    error: errorFor("privacy_url"),
                  })}
                  onChange={(event) => set("privacy_url", event.target.value)}
                />
              </PortalField>
              <PortalField
                label={t("Suporte", "Support", "Soporte")}
                htmlFor={`${id}-support`}
                error={errorFor("support_url")}
              >
                <input
                  id={`${id}-support`}
                  type="url"
                  inputMode="url"
                  className={cn(portalInput, "h-11")}
                  value={fields.support_url}
                  placeholder="https://"
                  aria-invalid={bad("support_url")}
                  aria-describedby={fieldDescribedBy(`${id}-support`, {
                    error: errorFor("support_url"),
                  })}
                  onChange={(event) => set("support_url", event.target.value)}
                />
              </PortalField>
            </div>
            <PortalField
              label={t(
                "Termos de uso (opcional)",
                "Terms of use (optional)",
                "Términos de uso (opcional)",
              )}
              htmlFor={`${id}-terms`}
              error={errorFor("terms_url")}
            >
              <input
                id={`${id}-terms`}
                type="url"
                inputMode="url"
                className={cn(portalInput, "h-11")}
                value={fields.terms_url ?? ""}
                placeholder="https://"
                aria-invalid={bad("terms_url")}
                aria-describedby={fieldDescribedBy(`${id}-terms`, {
                  error: errorFor("terms_url"),
                })}
                onChange={(event) =>
                  set("terms_url", event.target.value || null)
                }
              />
            </PortalField>
          </fieldset>

          {said && (
            <p className={formError} role="alert">
              {said}
            </p>
          )}
          {failure?.need && (
            <ArcadeSignInAgain lang={lang} need={failure.need} />
          )}
          {failure?.reason === "terms_required" && (
            <ArcadeTermsAgain lang={lang} onAccepted={() => setFailure(null)} />
          )}
          <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-end">
            <span className="text-13 text-success sm:mr-auto" role="status">
              {notice}
            </span>
            <button
              type="submit"
              className={portalSecondary}
              disabled={!dirty || pending !== null || removed}
              data-ui
            >
              {pending === "save" && (
                <LoaderCircle className="spin" size={16} />
              )}
              {t("Salvar rascunho", "Save draft", "Guardar borrador")}
            </button>
            <button
              type="button"
              className={portalPrimary}
              disabled={
                pending !== null ||
                Boolean(inReview) ||
                removed ||
                (!dirty && !app.listing.draft)
              }
              data-ui
              onClick={() => void onSubmit()}
            >
              {pending === "submit" ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Send size={15} aria-hidden />
              )}
              {t(
                "Enviar para revisão",
                "Submit for review",
                "Enviar a revisión",
              )}
            </button>
          </div>
          {inReview && (
            <p className="-mt-2 text-12 leading-relaxed text-muted">
              {t(
                "Já há uma versão em revisão. Você pode continuar editando o rascunho e enviar depois da decisão.",
                "A version is already in review. You can keep editing the draft and submit it after the decision.",
                "Ya hay una versión en revisión. Puedes seguir editando el borrador y enviarlo después de la decisión.",
              )}
            </p>
          )}
        </form>

        <ArcadeMedia lang={lang} app={app} />
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24">
        {inReview && (
          <section className={cn(portalCard, "flex flex-col gap-2 p-5")}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-15 font-semibold text-fg">
                {t("Em revisão", "In review", "En revisión")}
              </h2>
              <span
                className={statusPillClass({
                  tone: revisionStatusTone(inReview.status),
                })}
              >
                {listingStatusLabel(inReview.status, lang)}
              </span>
            </div>
            {inReview.submitted_at && (
              <p className="text-12 text-muted">
                {t("Enviada ", "Submitted ", "Enviada ")}
                <RelativeTime value={inReview.submitted_at} lang={lang} />
              </p>
            )}
          </section>
        )}
        <section
          className={cn(portalCard, "flex flex-col gap-3 p-5")}
          aria-labelledby={`${id}-approved`}
        >
          <h2 id={`${id}-approved`} className="text-15 font-semibold text-fg">
            {t("Na loja agora", "In the store now", "En la tienda ahora")}
          </h2>
          {app.listing.approved ? (
            <ApprovedSnapshot listing={app.listing.approved} lang={lang} />
          ) : (
            <p className="text-13 leading-relaxed text-dim">
              {t(
                "Nada aprovado ainda. A primeira página aprovada é a que os jogadores vão ver.",
                "Nothing approved yet. The first approved page is the one players will see.",
                "Nada aprobado aún. La primera página aprobada es la que verán los jugadores.",
              )}
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}

/** The approved page in short: what players read right now. */
function ApprovedSnapshot({
  listing,
  lang,
}: {
  listing: Listing;
  lang: UiLang;
}) {
  const text = listing.description[listing.description.default_locale] ?? "";
  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-approved-listing>
      <span className="text-14 font-semibold text-fg [overflow-wrap:anywhere]">
        {listing.name}
      </span>
      {listing.tagline && (
        <span className="text-13 text-dim [overflow-wrap:anywhere]">
          {listing.tagline}
        </span>
      )}
      <MediaStrip listing={listing} lang={lang} />
      {text && (
        <p className="line-clamp-6 text-12 leading-relaxed whitespace-pre-line text-dim [overflow-wrap:anywhere]">
          {text}
        </p>
      )}
      <span className="text-12 text-muted">
        {arcadeRatingText(listing.age_rating, lang)} ·{" "}
        {listing.platforms.map((one) => platformLabel(one, lang)).join(", ")}
      </span>
    </div>
  );
}
