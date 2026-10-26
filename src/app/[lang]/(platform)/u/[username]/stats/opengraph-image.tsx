import { getGamesByIds } from "@/integrations/igdb/igdb";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { statsCard } from "@/server/seo/og-person-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; username: string };

type StatsAnswer = {
  data: {
    totals: { sessions: number; minutes: number; games: number };
    games: { igdb_id: number; minutes: number }[];
  };
};

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      `Os números de @${params.username} no uloggd: horas, sessões e jogos`,
      `@${params.username}'s numbers on uloggd: hours, sessions and games`,
      `Los números de @${params.username} en uloggd: horas, sesiones y juegos`,
    ),
  );
}

/**
 * The card for somebody's numbers: hours played, sessions and games, as the
 * page totals them (read as a signed-out visitor, so a private session is
 * not in them), and the covers of the games they played most. A private
 * profile keeps its card without them, as everywhere.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = tri(lang, "Estatísticas", "Stats", "Estadísticas");
  return shareImage(
    { kind: "stats", lang, subject: username.toLowerCase() },
    async () => {
      const data = await readCardData(async (api) => {
        const profile = await readCardProfile(api, username);
        if (!profile) return null;
        if (profile.is_private) return { profile, totals: null, covers: [] };
        const { data: stats } = await api.get<StatsAnswer>(
          `/profiles/${encodeURIComponent(profile.username)}/stats`,
        );
        const top = stats.games.slice(0, 6).map((row) => row.igdb_id);
        const games = top.length ? await getGamesByIds(top) : [];
        const covers = new Map(games.map((game) => [game.id, game.coverUrl]));
        return {
          profile,
          totals: {
            minutes: stats.totals.minutes ?? 0,
            sessions: stats.totals.sessions ?? 0,
            games: stats.totals.games ?? 0,
          },
          covers: top.flatMap((id) => covers.get(id) ?? []),
        };
      });
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      return statsCard({ lang, ...data });
    },
    plainCard(lang, eyebrow),
  );
}
