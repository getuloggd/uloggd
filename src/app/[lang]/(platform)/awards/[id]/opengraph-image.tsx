import { getMediaUrl } from "@/features/media/media-url";
import type { ProfileResponse } from "@/features/profile/profile-types";
import { awardsLabel, type AwardAnswer } from "@/features/awards/awards";
import {
  clamp,
  ogResponse,
  OG_CONTENT_TYPE,
  OG_SIZE,
} from "@/server/seo/og-card";
import { renderableImage } from "@/server/seo/og-image-source";
import { cachedCardData } from "@/server/seo/og-data";
import { contentKey } from "@/shared/utils/public-id";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

export const alt = "Premiação no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * The card for an awards link.
 *
 * An edition shows who won: the first category's winner as the cover
 * and how many categories were decided. A username is
 * a shelf and gets the author's card, the way a list shelf does. A draft or
 * a private edition draws the plain card, by the same rule the page uses.
 */
export default async function Image({ params }: Props) {
  const { lang: rawLang, id } = await params;
  const lang = resolveLocale(rawLang);
  const key = contentKey(id);
  const label = awardsLabel(lang);

  if (!key) {
    const shelf = await cachedCardData(["awards-index", id], async (api) => {
      const profile = (
        await api.optional<ProfileResponse>(
          `/profiles/${encodeURIComponent(id)}`,
        )
      )?.data;
      if (!profile?.username) return null;
      const { matching } = await api.get<{ matching: number }>(
        `/awards?username=${encodeURIComponent(profile.username)}&limit=1`,
      );
      return {
        profile,
        count: matching ?? 0,
        avatar: await renderableImage(getMediaUrl(profile.avatar_url)),
      };
    });
    if (shelf) {
      const name = shelf.profile.display_name || `@${shelf.profile.username}`;
      return ogResponse({
        eyebrow: label.toUpperCase(),
        title: tri(
          lang,
          `Premiações de ${name}`,
          `${name}'s awards`,
          `Premios de ${name}`,
        ),
        subtitle: `@${shelf.profile.username}`,
        image: shelf.avatar,
        fallbackText: name,
        imageShape: "circle",
        verified: Boolean(shelf.profile.verified),
        stats: [{ value: String(shelf.count), label: label.toUpperCase() }],
      });
    }
  }

  const data = key
    ? await cachedCardData(["award", key[0], key[1]], async (api) => {
        const answer = await api.optional<AwardAnswer>(
          `/awards/${encodeURIComponent(id)}`,
        );
        if (
          !answer ||
          answer.data.status !== "PUBLISHED" ||
          answer.data.visibility !== "PUBLIC"
        )
          return null;
        const covers = new Map(
          answer.games.map((game) => [game.id, game.coverUrl]),
        );
        const firstWinner = answer.data.categories.find(
          (category) => category.winner && covers.get(category.winner),
        );
        const cover = firstWinner?.winner
          ? await renderableImage(covers.get(firstWinner.winner) ?? null)
          : null;
        return { answer, cover };
      })
    : null;

  if (!data)
    return ogResponse({
      eyebrow: label.toUpperCase(),
      title: "uloggd",
      body: tri(
        lang,
        "Crie premiações com suas categorias, indicados e vencedores.",
        "Create awards with your own categories, nominees and winners.",
        "Crea premios con tus categorías, nominados y ganadores.",
      ),
    });

  const { answer, cover } = data;
  const award = answer.data;
  const decided = award.categories.filter((category) => category.winner);
  const author = answer.author.display_name || `@${answer.author.username}`;
  return ogResponse({
    eyebrow: `${label.toUpperCase()} · ${award.year}`,
    title: award.name,
    subtitle: tri(lang, `por ${author}`, `by ${author}`, `por ${author}`),
    // The rules' words, read as the page draws them (the caption dialect),
    // before the cut, so no marker shows and none is left open.
    body: clamp(markdownPlainText(award.rules, "caption"), 140),
    image: cover,
    fallbackText: award.name,
    imageShape: "rounded",
    stats: [
      {
        value: String(award.categories.length),
        label: tri(lang, "CATEGORIAS", "CATEGORIES", "CATEGORÍAS"),
      },
      {
        value: String(decided.length),
        label: tri(lang, "VENCEDORES", "WINNERS", "GANADORES"),
      },
      {
        value: String(answer.social.like_count),
        label: tri(lang, "CURTIDAS", "LIKES", "ME GUSTA"),
      },
    ],
  });
}
