import type {
  ContentResponse,
  ReviewRecord,
} from "@/features/activity/content-types";
import { reviewPlainText } from "@/features/reviews/review-excerpt";
import { getGameBySlug } from "@/integrations/igdb/igdb";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { reviewCard } from "@/server/seo/og-content-cards";
import { readCardData } from "@/server/seo/og-data";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { contentKey } from "@/shared/utils/public-id";
import { slugTitle } from "@/shared/utils/slug-title";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; id: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      "Avaliação de um jogo no uloggd: capa, nota e autor",
      "A game review on uloggd: cover, score and author",
      "Reseña de un juego en uloggd: portada, nota y autor",
    ),
  );
}

/**
 * The card for a review link.
 *
 * Reads through the ordinary client, so row-level security decides what this
 * can see exactly as it does for the page: a review whose visibility hides it
 * from a signed-out visitor resolves to nothing here too, and the plain card
 * is drawn rather than its contents.
 *
 * A spoiler review shows its verdict and never its text. The whole point of
 * the flag is that the words are not safe to read yet, and an unfurl in a
 * group chat is the last place someone consents to reading them.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = tri(lang, "Avaliação", "Review", "Reseña");
  return shareImage(
    { kind: "review", lang, subject: id },
    async () => {
      const data = contentKey(id)
        ? await readCardData(async (api) => {
            const review = (
              await api.optional<ContentResponse<ReviewRecord>>(
                `/reviews/${encodeURIComponent(id)}`,
              )
            )?.data;
            if (!review) return null;
            const game = review.game_slug
              ? await getGameBySlug(review.game_slug)
              : null;
            return { review, game };
          })
        : null;
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      const { review, game } = data;
      const owner = Array.isArray(review.profiles)
        ? review.profiles[0]
        : review.profiles;
      if (!owner?.username) return plainOgImage(plainCard(lang, eyebrow));
      return reviewCard({
        lang,
        gameName: game?.name ?? slugTitle(review.game_slug),
        cover: game?.coverUrl || null,
        person: owner,
        createdAt: review.created_at,
        rating: typeof review.rating === "number" ? review.rating : null,
        mode: review.rating_mode,
        recommended: review.recommended,
        title: review.title?.trim() || null,
        excerpt: review.contains_spoilers
          ? null
          : reviewPlainText(review.content, 260) || null,
        covered: review.contains_spoilers ? "spoiler" : null,
      });
    },
    plainCard(lang, eyebrow),
  );
}
