import type {
  JourneyResponse,
  JourneySessions,
} from "@/features/activity/content-types";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { journeyCard } from "@/server/seo/og-content-cards";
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
      "Jornada num jogo no uloggd: capa, sessões e horas jogadas",
      "A journey through a game on uloggd: cover, sessions and hours played",
      "Recorrido por un juego en uloggd: portada, sesiones y horas jugadas",
    ),
  );
}

/**
 * The card for a journey link: a run through one game, so the game's cover
 * on its hero carries it, and the counts are the visible sessions the public
 * journal API returns. A suspended author's journey draws the plain card, as
 * its page shows nothing of it.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = tri(lang, "Jornada", "Journey", "Recorrido");
  return shareImage(
    { kind: "journey", lang, subject: id },
    async () => {
      const data = contentKey(id)
        ? await readCardData(async (api) => {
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
            const played = sessions.summary ?? [];
            return {
              journey,
              game,
              sessions: played.length,
              minutes: played.reduce((sum, row) => sum + (row.minutes ?? 0), 0),
            };
          })
        : null;
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      const { journey, game } = data;
      const owner = Array.isArray(journey.profiles)
        ? journey.profiles[0]
        : journey.profiles;
      if (!owner?.username) return plainOgImage(plainCard(lang, eyebrow));
      return journeyCard({
        lang,
        title: journey.title,
        gameName: game?.name ?? slugTitle(journey.game_slug),
        cover: game?.coverUrl || null,
        hero: game?.heroUrl ?? null,
        person: owner,
        sessions: data.sessions,
        minutes: data.minutes,
      });
    },
    plainCard(lang, eyebrow),
  );
}
