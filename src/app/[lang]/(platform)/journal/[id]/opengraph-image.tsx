import type {
  JourneyResponse,
  JourneySessions,
} from "@/features/activity/content-types";
import { playtimeHours } from "@/features/play/playtime";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import {
  ogImage,
  plainCard,
  plainOgImage,
  OG_CONTENT_TYPE,
  OG_SIZE,
  type ShareDrawing,
} from "@/server/seo/og-card";
import { renderableImage } from "@/server/seo/og-image-source";
import { contentKey } from "@/shared/utils/public-id";
import { readCardData } from "@/server/seo/og-data";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";

export const alt = "Jornada no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * The card for a journey link.
 *
 * A journey is a run through one game, so the game's cover carries it and the
 * counts use the same visible sessions the public journal API returns.
 */
async function card(id: string, lang: UiLang): Promise<ShareDrawing> {
  const eyebrow = tri(lang, "JORNADA", "JOURNEY", "RECORRIDO");
  if (!contentKey(id)) return plainOgImage({ eyebrow, title: "uloggd" });

  const data = await readCardData(async (api) => {
    const response = await api.optional<JourneyResponse>(
      `/journal/journeys/${encodeURIComponent(id)}`,
    );
    if (!response || response.suspended) return null;
    const journey = response.data;
    const [game, sessions] = await Promise.all([
      getGamesForRows([journey]).then((games) => games[0]),
      api.get<JourneySessions>(
        `/journal/journeys/${journey.public_id}/entries`,
      ),
    ]);
    const played = sessions.summary;
    return {
      journey,
      gameName: game?.name ?? null,
      cover: await renderableImage(game?.coverUrl),
      sessions: played?.length ?? 0,
      total: (played ?? []).reduce((sum, row) => sum + (row.minutes ?? 0), 0),
    };
  });

  if (!data)
    return plainOgImage({
      eyebrow,
      title: "uloggd",
      body: tri(
        lang,
        "Diário e comunidade de jogos.",
        "A game journal and community.",
        "Diario y comunidad de juegos.",
      ),
    });

  const { journey, gameName, cover, sessions, total } = data;
  const author = Array.isArray(journey.profiles)
    ? journey.profiles[0]
    : journey.profiles;

  return ogImage({
    eyebrow,
    title: journey.title || gameName || journey.game_slug,
    subtitle: author?.display_name
      ? `${author.display_name} · @${author.username}`
      : `@${author?.username ?? ""}`,
    body: gameName && journey.title ? gameName : null,
    image: cover,
    imageShape: "rounded",
    fallbackText: gameName ?? slugTitle(journey.game_slug),
    stats: [
      {
        value: String(sessions),
        label: uiText(lang).sessions.toUpperCase(),
      },
      ...(total
        ? [
            {
              value: playtimeHours(total, lang),
              label: tri(lang, "JOGADO", "PLAYED", "JUGADO"),
            },
          ]
        : []),
    ],
  });
}

/**
 * The card, through `shareImage`: from Redis when it is there, and the plain
 * card rather than a five hundred when the catalogue is rate limited or
 * briefly unreachable, since crawlers are most of this traffic and a throw
 * comes back every few seconds.
 */
export default async function Image(props: Props) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "journey", lang, subject: id },
    () => card(id, lang),
    plainCard(lang),
  );
}
