"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import type { Listing } from "@/features/arcade/contracts";
import { arcadeRatingText } from "@/features/arcade/components/common/rating-badge";
import {
  ARCADE_EXTERNAL_REL,
  arcadeExternalLink,
} from "@/features/arcade/components/common/urls";
import { arcadeTagLabel } from "@/features/arcade/tags";
import { getMediaUrl } from "@/features/media/media-url";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  asciiUrl,
  cappedText,
  orientationLabel,
  platformLabel,
} from "./arcade-labels";

/**
 * A store page revision field by field, beside the approved one it would
 * replace (`arcade.md` 10.1). A field that changed is marked; one that did
 * not is still shown, quieter, because a reviewer approves the whole page
 * players will see, not only the edit. With no approved page yet, it is the
 * first revision and every field is new.
 */

type Field = {
  key: string;
  label: string;
  value: (listing: Listing) => string;
  render?: (listing: Listing) => ReactNode;
};

function urlCell(value: string | null) {
  if (!value) return null;
  const link = arcadeExternalLink(value);
  return (
    <span className="grid min-w-0 gap-0.5">
      <code className="font-mono text-12 break-all text-fg">
        {cappedText(asciiUrl(value), 512)}
      </code>
      {link && (
        // A reviewer checks that the developer's pages work; the link opens
        // apart, with nothing of the console sent along.
        <a
          href={link.href}
          target="_blank"
          rel={ARCADE_EXTERNAL_REL}
          referrerPolicy="no-referrer"
          className="justify-self-start text-11 font-semibold text-dim underline decoration-line-strong underline-offset-2 hover:text-brand-bright"
          data-ui
        >
          {link.host}
        </a>
      )}
    </span>
  );
}

function fields(lang: UiLang): Field[] {
  const description = (locale: "pt-BR" | "en" | "es") => ({
    key: `description-${locale}`,
    label: tri(
      lang,
      `Descrição (${locale})`,
      `Description (${locale})`,
      `Descripción (${locale})`,
    ),
    value: (listing: Listing) => listing.description[locale] ?? "",
  });
  return [
    {
      key: "name",
      label: uiText(lang).name,
      value: (listing) => listing.name,
    },
    {
      key: "tagline",
      label: tri(lang, "Frase de apresentação", "Tagline", "Eslogan"),
      value: (listing) => listing.tagline,
    },
    {
      key: "default_locale",
      label: tri(lang, "Idioma principal", "Main language", "Idioma principal"),
      value: (listing) => listing.description.default_locale,
    },
    description("pt-BR"),
    description("en"),
    description("es"),
    {
      key: "tags",
      label: tri(lang, "Etiquetas", "Tags", "Etiquetas"),
      // Labels as the store shows them, with the slug kept for an exact read.
      value: (listing) =>
        listing.tags
          .map((tag) => {
            const label = arcadeTagLabel(tag, lang);
            return label === tag ? tag : `${label} (${tag})`;
          })
          .join(", "),
    },
    {
      key: "age_rating",
      label: tri(
        lang,
        "Classificação indicativa",
        "Age rating",
        "Clasificación por edad",
      ),
      value: (listing) => listing.age_rating,
      render: (listing) => arcadeRatingText(listing.age_rating, lang),
    },
    {
      key: "orientation",
      label: tri(lang, "Orientação", "Orientation", "Orientación"),
      value: (listing) => listing.orientation,
      render: (listing) => orientationLabel(listing.orientation, lang),
    },
    {
      key: "platforms",
      label: tri(lang, "Plataformas", "Platforms", "Plataformas"),
      value: (listing) => [...listing.platforms].sort().join(","),
      render: (listing) =>
        listing.platforms.map((one) => platformLabel(one, lang)).join(", "),
    },
    {
      key: "privacy_url",
      label: tri(
        lang,
        "Política de privacidade",
        "Privacy policy",
        "Política de privacidad",
      ),
      value: (listing) => listing.privacy_url,
      render: (listing) => urlCell(listing.privacy_url),
    },
    {
      key: "terms_url",
      label: tri(lang, "Termos", "Terms", "Términos"),
      value: (listing) => listing.terms_url ?? "",
      render: (listing) => urlCell(listing.terms_url),
    },
    {
      key: "support_url",
      label: tri(lang, "Suporte", "Support", "Soporte"),
      value: (listing) => listing.support_url,
      render: (listing) => urlCell(listing.support_url),
    },
    {
      key: "controller_name",
      label: tri(lang, "Responsável", "Controller", "Responsable"),
      value: (listing) => listing.controller_name,
    },
    {
      key: "controller_country",
      label: tri(
        lang,
        "País do responsável",
        "Controller's country",
        "País del responsable",
      ),
      value: (listing) => listing.controller_country,
    },
    {
      key: "privacy_contact",
      label: tri(
        lang,
        "Contato de privacidade",
        "Privacy contact",
        "Contacto de privacidad",
      ),
      value: (listing) => listing.privacy_contact,
    },
    {
      key: "media",
      label: tri(lang, "Imagens", "Images", "Imágenes"),
      value: (listing) =>
        listing.media
          .map((one) => `${one.kind}:${one.position}:${one.image_url}`)
          .sort()
          .join("|"),
      render: (listing) => <MediaStrip listing={listing} lang={lang} />,
    },
  ];
}

/** The listing's images in a row, at fixed sizes whatever was uploaded. */
export function MediaStrip({
  listing,
  lang,
}: {
  listing: Listing;
  lang: UiLang;
}) {
  if (!listing.media.length)
    return (
      <span className="text-12 text-muted">
        {tri(lang, "Nenhuma imagem", "No images", "Ninguna imagen")}
      </span>
    );
  const order = { icon: 0, tile: 1, cover: 2, screenshot: 3 } as const;
  const media = [...listing.media].sort(
    (a, b) => order[a.kind] - order[b.kind] || a.position - b.position,
  );
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5">
      {media.map((one) => (
        <Image
          key={`${one.kind}-${one.position}`}
          src={getMediaUrl(one.image_url)}
          alt=""
          width={one.kind === "icon" || one.kind === "tile" ? 48 : 85}
          height={48}
          className={cn(
            "h-12 flex-none rounded-6 border border-line bg-inset object-cover",
            one.kind === "icon" || one.kind === "tile" ? "w-12" : "w-[85px]",
          )}
        />
      ))}
    </span>
  );
}

function Cell({
  listing,
  field,
  lang,
}: {
  listing: Listing | null;
  field: Field;
  lang: UiLang;
}) {
  if (!listing) return <span className="text-12 text-muted">-</span>;
  if (field.render)
    return <>{field.render(listing) ?? <Empty lang={lang} />}</>;
  const text = field.value(listing);
  return text ? (
    <span className="text-13 whitespace-pre-line text-fg [overflow-wrap:anywhere]">
      {cappedText(text, 2000)}
    </span>
  ) : (
    <Empty lang={lang} />
  );
}

function Empty({ lang }: { lang: UiLang }) {
  return (
    <span className="text-12 text-muted">
      {tri(lang, "Vazio", "Empty", "Vacío")}
    </span>
  );
}

export function ListingDiff({
  listing,
  previous,
  lang,
}: {
  listing: Listing;
  /** The approved page this revision replaces; null for the first one. */
  previous: Listing | null;
  lang: UiLang;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <div
        className={cn(
          eyebrowClass,
          "hidden min-w-0 gap-3 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]",
        )}
      >
        <span />
        <span>{tri(lang, "Aprovada", "Approved", "Aprobada")}</span>
        <span>{tri(lang, "Nova", "New", "Nueva")}</span>
      </div>
      <dl className="m-0 grid min-w-0">
        {fields(lang).map((field) => {
          const changed =
            !previous || field.value(previous) !== field.value(listing);
          return (
            <div
              key={field.key}
              className={cn(
                "grid min-w-0 gap-1 border-b border-line py-2.5 last:border-b-0 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3",
                !changed && "opacity-60",
              )}
              data-changed={changed || undefined}
            >
              {/* At the row's top, with the values: stretched, the label and
                  its pill were centred down a two-line value. */}
              <dt className="flex min-w-0 flex-wrap items-center gap-1.5 self-start text-12 text-muted">
                {field.label}
                {changed && previous && (
                  <span className={statusPillClass({ tone: "warning" })}>
                    {tri(lang, "Mudou", "Changed", "Cambió")}
                  </span>
                )}
              </dt>
              <dd className="m-0 grid min-w-0 gap-0.5">
                <span className={cn(eyebrowClass, "sm:hidden")}>
                  {tri(lang, "Aprovada", "Approved", "Aprobada")}
                </span>
                <Cell listing={previous} field={field} lang={lang} />
              </dd>
              <dd className="m-0 grid min-w-0 gap-0.5">
                <span className={cn(eyebrowClass, "sm:hidden")}>
                  {tri(lang, "Nova", "New", "Nueva")}
                </span>
                <Cell listing={listing} field={field} lang={lang} />
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
