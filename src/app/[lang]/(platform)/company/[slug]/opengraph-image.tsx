import { getCompanyBySlug } from "@/integrations/igdb/igdb";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { companyCard } from "@/server/seo/og-catalogue-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; slug: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  const name = slugTitle(params.slug);
  return cardImageMetadata(
    tri(
      lang,
      `${name}: logo e jogos no uloggd`,
      `${name}: logo and games on uloggd`,
      `${name}: logo y juegos en uloggd`,
    ),
  );
}

/**
 * The card for a company: its logo on the white plate (a logo drawn for a
 * white page is a dark smudge on a dark chat bubble, which is why the site
 * puts logos on `--logo-plate`; a light mark cut out of its ground gets the
 * dark one), what it published and developed, and the
 * covers of its games. `/publisher/:slug` answers here by redirect.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, slug } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "company", lang, subject: slug },
    async () => {
      const company = await getCompanyBySlug(slug);
      if (!company) return plainOgImage(plainCard(lang));
      const seen = new Set<number>();
      const covers = [...company.published, ...company.developed]
        .filter((game) => {
          if (seen.has(game.id) || !game.coverUrl) return false;
          seen.add(game.id);
          return true;
        })
        .map((game) => game.coverUrl);
      return companyCard({
        lang,
        name: company.name,
        logo: company.logoUrl,
        logoGround: company.logoGround,
        published: company.publishedCount,
        developed: company.developedCount,
        covers,
      });
    },
    plainCard(lang),
  );
}
