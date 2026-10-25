import { getGameBySlug } from "@/integrations/igdb/igdb";
import { formatRating } from "@/features/reviews/review-rating";
import {
  clamp,
  ogImage,
  plainCard,
  plainOgImage,
  OG_CONTENT_TYPE,
  OG_SIZE,
  type ShareDrawing,
} from "@/server/seo/og-card";
import { renderableImage } from "@/server/seo/og-image-source";
import { readCardData } from "@/server/seo/og-data";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export const alt = "Jogo no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; slug: string }> };

/**
 * The card for a game page.
 *
 * Carries the community rating rather than the catalogue's own, because the
 * catalogue is the same everywhere and what people came here for is what this
 * community thought. A game nobody has rated shows the year instead of a
 * number, since an empty average reads as a bad one.
 */
async function card(slug: string, lang: UiLang): Promise<ShareDrawing> {
  const game = await getGameBySlug(slug);

  if (!game)
    return plainOgImage({
      eyebrow: tri(lang, "JOGO", "GAME", "JUEGO"),
      title: "uloggd",
      body: tri(
        lang,
        "Diário e comunidade de jogos.",
        "A game journal and community.",
        "Diario y comunidad de juegos.",
      ),
    });

  // The cover goes through `renderableImage` like every other card's does.
  // This one handed satori the raw URL, which works only as long as the URL is
  // absolute and the bytes are PNG or JPEG: a relative path kills the request
  // outright, and a WebP draws nothing. It also skips the size cap the others
  // get.
  const { community, cover } = await readCardData(async (api) => {
    const [ratings, rendered] = await Promise.all([
      api.get<{ data: { rating: number; rating_count: number }[] }>(
        `/games/ratings?ids=${game.id}`,
      ),
      renderableImage(game.coverUrl),
    ]);
    return {
      community: ratings.data[0]
        ? {
            rating: Number(ratings.data[0].rating),
            count: Number(ratings.data[0].rating_count),
          }
        : null,
      cover: rendered,
    };
  });

  return ogImage({
    eyebrow: tri(lang, "JOGO", "GAME", "JUEGO"),
    title: game.name,
    subtitle: [game.releaseYear, game.platforms?.[0]]
      .filter(Boolean)
      .join(" · "),
    body: clamp(game.summary, 150),
    image: cover,
    fallbackText: game.name,
    badge:
      community && community.count > 0
        ? formatRating(community.rating, "stars_5", lang)
        : null,
  });
}

/**
 * The card, through `shareImage`: from Redis when it is there, and the plain
 * card rather than a five hundred when the catalogue is rate limited or
 * briefly unreachable, since crawlers are most of this traffic and a throw
 * comes back every few seconds.
 */
export default async function Image(props: Props) {
  const { lang: rawLang, slug } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "game", lang, subject: slug },
    () => card(slug, lang),
    plainCard(lang),
  );
}
