import { getGameBySlug } from "@/integrations/igdb/igdb";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { gameCard } from "@/server/seo/og-catalogue-cards";
import { readCardData } from "@/server/seo/og-data";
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
      `${name}: capa e nota da comunidade no uloggd`,
      `${name}: cover and community score on uloggd`,
      `${name}: portada y nota de la comunidad en uloggd`,
    ),
  );
}

/**
 * The card for a game page: its cover on its hero, the year, who made it and
 * the community's score (this community's, not the catalogue's: the
 * catalogue is the same everywhere).
 *
 * Through `shareImage`: from Redis when it is there, and the plain card
 * rather than a five hundred when the catalogue is rate limited or briefly
 * unreachable, since crawlers are most of this traffic.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, slug } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = tri(lang, "Jogo", "Game", "Juego");
  return shareImage(
    { kind: "game", lang, subject: slug },
    async () => {
      const game = await getGameBySlug(slug);
      if (!game) return plainOgImage(plainCard(lang, eyebrow));
      const community = await readCardData(async (api) => {
        const ratings = await api.get<{
          data: { rating: number; rating_count: number }[];
        }>(`/games/ratings?ids=${game.id}`);
        return ratings.data[0]
          ? {
              rating: Number(ratings.data[0].rating),
              count: Number(ratings.data[0].rating_count),
            }
          : null;
      });
      return gameCard({
        lang,
        name: game.name,
        year: game.releaseYear,
        credit: [
          game.primaryCompany?.name ?? game.developers[0] ?? null,
          game.platforms?.[0] ?? null,
        ].filter((part): part is string => Boolean(part)),
        cover: game.coverUrl || null,
        hero: game.heroUrl,
        community,
      });
    },
    plainCard(lang, eyebrow),
  );
}
