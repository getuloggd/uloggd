import type { Metadata } from "next";
import {
  defaultLocale,
  locales,
  type Locale,
} from "@/shared/i18n/dictionaries";
import { getSiteConfig } from "@/shared/constants/site-config";
import { tri } from "@/shared/i18n/ui-text";
import { CARD_IMAGE_ID } from "./card-design";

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
   * The card's address, a path on this site: always a card uloggd draws,
   * never a third party's picture (a raw cover, a logo, an upload), which
   * previewers crop and which says nothing of the page. Left out, the page
   * gets the site's card (`siteCardPath`). `null` names no image at all, so
   * a colocated opengraph-image owns the field.
   */
  image?: `/${string}` | null;
  /** The named card's `alt`, in the page's language; the site's by default. */
  imageAlt?: string;
  /**
   * The large Twitter summary. Every card is drawn 1200x630, so it is on
   * unless a page says otherwise.
   */
  largeImage?: boolean;
};

/**
 * The site's card (`app/[lang]/opengraph-image.tsx`) at its address, which
 * carries the design's version (card-design.ts): `/pt-BR/opengraph-image`
 * stayed the same through a redesign, and chat apps went on showing the old
 * card for the home.
 */
export function siteCardPath(lang: Locale): `/${string}` {
  return `/${lang}/opengraph-image/${CARD_IMAGE_ID}`;
}

/** What the site's card shows, as its `alt`. */
export function siteCardAlt(lang: Locale) {
  return tri(
    lang,
    "uloggd: diário e comunidade de jogos",
    "uloggd: a game journal and community",
    "uloggd: diario y comunidad de juegos",
  );
}

/**
 * The complete baseline for an indexable, shareable page.
 *
 * Next replaces nested metadata objects instead of deep-merging them. A page
 * that set only an Open Graph title therefore discarded the layout's URL,
 * locale and image. Keeping the whole bundle here makes canonical, hreflang,
 * Open Graph and Twitter describe the same localized URL every time.
 *
 * The image follows the same rule. The site's card at
 * `app/[lang]/opengraph-image.tsx` is inherited only by a page that sets no
 * Open Graph of its own, and every caller of this function sets one, so a
 * page without a card of its own names that card here, explicitly, with its
 * size and its `alt`. A route with a colocated `opengraph-image` must pass a
 * null image instead: Next drops a file-based card whenever the page names
 * images itself, so the fallback would win over the route's own card. That
 * card gives its own size and `alt` (`generateImageMetadata`).
 *
 * `twitter:image` is not named when the page names no image: Next fills it
 * from `og:image`, so a page's card is one address (there are no
 * `twitter-image` files).
 */
export function socialMetadata({
  lang,
  path,
  title,
  description,
  type = "website",
  image,
  imageAlt,
  largeImage = true,
}: SocialMetadataOptions): Pick<
  Metadata,
  "alternates" | "openGraph" | "twitter"
> {
  const suffix = path === "/" ? "" : path;
  const url = `/${lang}${suffix}`;
  const socialTitle = title === "uloggd" ? title : `${title} · uloggd`;
  const card = image === undefined ? siteCardPath(lang) : image;
  const alt = imageAlt ?? siteCardAlt(lang);
  const common = {
    title: socialTitle,
    description,
    siteName: "uloggd",
    url,
    locale: socialLocale(lang),
    ...(card
      ? {
          images: [
            { url: card, width: 1200, height: 630, alt, type: "image/jpeg" },
          ],
        }
      : {}),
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
      card: largeImage ? "summary_large_image" : "summary",
      title: socialTitle,
      description,
      ...(card ? { images: [{ url: card, alt }] } : {}),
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
