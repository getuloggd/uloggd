import type { Metadata } from "next";
import {
  defaultLocale,
  locales,
  type Locale,
} from "@/shared/i18n/dictionaries";
import { getSiteConfig } from "@/shared/constants/site-config";

export const SITE_URL = getSiteConfig().siteUrl;

/**
 * The same content lives at /pt-BR, /en and /es. Without a canonical plus the
 * reciprocal hreflang set, a search engine sees three near-duplicate pages and
 * picks one on its own, usually not the one matching the reader's language.
 *
 * `path` is the part after the locale, always starting with "/" ("" for home).
 */
export function localeAlternates(
  lang: Locale,
  path: string,
): Metadata["alternates"] {
  const suffix = path === "/" ? "" : path;
  const languages = Object.fromEntries(
    locales.map((locale) => [locale, `/${locale}${suffix}`]),
  ) as Record<string, string>;
  return {
    canonical: `/${lang}${suffix}`,
    languages: {
      ...languages,
      // Portuguese is the project's primary locale, so it answers for readers
      // whose language matches none of the three.
      "x-default": `/${defaultLocale}${suffix}`,
    },
  };
}

export function socialLocale(lang: Locale) {
  return lang === "pt-BR" ? "pt_BR" : lang === "en" ? "en_US" : "es_ES";
}

type SocialMetadataOptions = {
  lang: Locale;
  path: string;
  title: string;
  description: string;
  type?: "website" | "article" | "profile";
  /**
   * The card's address. Left out, the page gets the locale's card
   * (`/{lang}/opengraph-image`). `null` names no image at all, so a colocated
   * opengraph-image/twitter-image owns the field.
   */
  image?: string | null;
  /**
   * The large Twitter summary. On by default for the locale's card, which is
   * wide, as the home page and the locale layout show it.
   */
  largeImage?: boolean;
};

/**
 * The complete baseline for an indexable, shareable page.
 *
 * Next replaces nested metadata objects instead of deep-merging them. A page
 * that set only an Open Graph title therefore discarded the layout's URL,
 * locale and image. Keeping the whole bundle here makes canonical, hreflang,
 * Open Graph and Twitter describe the same localized URL every time.
 *
 * The image follows the same rule. The locale's card at
 * `app/[lang]/opengraph-image.tsx` is inherited only by a page that sets no
 * Open Graph of its own, and every caller of this function sets one, so a
 * page without a card of its own names that card here, explicitly. A route
 * with colocated `opengraph-image` and `twitter-image` files must pass a null
 * image instead: Next drops a file-based card whenever the page names images
 * itself, so the fallback would win over the route's own card.
 */
export function socialMetadata({
  lang,
  path,
  title,
  description,
  type = "website",
  image,
  largeImage,
}: SocialMetadataOptions): Pick<
  Metadata,
  "alternates" | "openGraph" | "twitter"
> {
  const suffix = path === "/" ? "" : path;
  const url = `/${lang}${suffix}`;
  const socialTitle = title === "uloggd" ? title : `${title} · uloggd`;
  const card = image === undefined ? `/${lang}/opengraph-image` : image;
  const common = {
    title: socialTitle,
    description,
    siteName: "uloggd",
    url,
    locale: socialLocale(lang),
    ...(card ? { images: [{ url: card }] } : {}),
  };
  const openGraph: NonNullable<Metadata["openGraph"]> =
    type === "article"
      ? { ...common, type: "article" }
      : type === "profile"
        ? { ...common, type: "profile" }
        : { ...common, type: "website" };
  return {
    alternates: localeAlternates(lang, path),
    openGraph,
    twitter: {
      card:
        (largeImage ?? image === undefined) ? "summary_large_image" : "summary",
      title: socialTitle,
      description,
      ...(card ? { images: [card] } : {}),
    },
  };
}

/** Pages that only make sense to their signed-in viewer never belong in SERPs. */
export const privatePageMetadata = {
  robots: { index: false, follow: false },
} satisfies Metadata;

/** JSON-LD, escaped so a name with "</script>" cannot break out of the tag. */
export function jsonLd(data: Record<string, unknown>) {
  return {
    __html: JSON.stringify(data).replace(/</g, "\\u003c"),
  };
}
