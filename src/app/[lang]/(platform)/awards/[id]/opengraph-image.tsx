import type { AwardAnswer, AwardPreview } from "@/features/awards/awards";
import { awardsLabel } from "@/features/awards/awards";
import { clamp, plainCard, plainOgImage } from "@/server/seo/og-card";
import { awardCard } from "@/server/seo/og-content-cards";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { shelfCard } from "@/server/seo/og-person-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { contentKey } from "@/shared/utils/public-id";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; id: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  const id = params.id ?? "";
  return cardImageMetadata(
    contentKey(id)
      ? tri(
          lang,
          "Premiação no uloggd: categorias e vencedores",
          "Awards on uloggd: categories and winners",
          "Premios en uloggd: categorías y ganadores",
        )
      : tri(
          lang,
          `Premiações de @${id} no uloggd`,
          `@${id}'s awards on uloggd`,
          `Premios de @${id} en uloggd`,
        ),
  );
}

/**
 * The card for an awards link.
 *
 * An edition shows who won: its first decided categories as a board (the
 * winner's cover, the category, the game) and how many it decided. A
 * username is a shelf and gets the person's card with their winners' covers,
 * the way a list shelf does. A draft or a private edition draws the plain
 * card, by the same rule the page uses.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  const key = contentKey(id);
  const eyebrow = awardsLabel(lang);
  return shareImage(
    key
      ? { kind: "award", lang, subject: id }
      : { kind: "awards-shelf", lang, subject: id.toLowerCase() },
    async () => {
      if (!key) {
        const shelf = await readCardData(async (api) => {
          const profile = await readCardProfile(api, id);
          if (!profile) return null;
          const { data, matching } = await api.get<{
            data: AwardPreview[];
            matching: number;
          }>(
            `/awards?username=${encodeURIComponent(profile.username)}&limit=6`,
          );
          return { profile, count: matching ?? 0, editions: data ?? [] };
        });
        if (!shelf) return plainOgImage(plainCard(lang, eyebrow));
        return shelfCard({
          lang,
          kind: "awards",
          profile: shelf.profile,
          count: shelf.count,
          covers: shelf.editions.flatMap((edition) =>
            edition.rows.flatMap((row) =>
              row.covers
                .filter((cover) => cover.id === row.winner)
                .map((cover) => cover.url),
            ),
          ),
        });
      }

      const answer = await readCardData((api) =>
        api.optional<AwardAnswer>(`/awards/${encodeURIComponent(id)}`),
      );
      if (
        !answer ||
        answer.data.status !== "PUBLISHED" ||
        answer.data.visibility !== "PUBLIC"
      )
        return plainOgImage(plainCard(lang, eyebrow));
      const award = answer.data;
      const games = new Map(answer.games.map((game) => [game.id, game]));
      const decided = award.categories.filter(
        (category) => category.winner && games.has(category.winner),
      );
      return awardCard({
        lang,
        name: award.name,
        year: award.year,
        // The rules' words, read as the page draws them (the caption
        // dialect), before the cut, so no marker shows and none is left open.
        body: clamp(markdownPlainText(award.rules, "caption"), 140),
        categories: award.categories.length,
        winners: award.categories.filter((category) => category.winner).length,
        rows: decided.map((category) => {
          const game = games.get(category.winner!)!;
          return {
            category: category.name,
            winner: game.name,
            cover: game.coverUrl || null,
          };
        }),
        person: answer.author,
      });
    },
    plainCard(lang, eyebrow),
  );
}
