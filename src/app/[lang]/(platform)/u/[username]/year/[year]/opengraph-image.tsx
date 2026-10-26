import type { ProfileYear } from "@/features/profile/profile-types";
import { parseWrappedYear } from "@/features/stats/server/year-wrapped";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { plainCard, plainOgImage } from "@/server/seo/og-card";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { yearCard } from "@/server/seo/og-person-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; username: string; year: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      `O ano de ${params.year} em jogos de @${params.username} no uloggd`,
      `@${params.username}'s ${params.year} in games on uloggd`,
      `El ${params.year} en juegos de @${params.username} en uloggd`,
    ),
  );
}

/**
 * The year in games: the person, the year's totals (games, sessions, hours,
 * reviews, the same counts the page draws) and the covers of the games they
 * played in it, most played first. A year with nothing logged says so rather
 * than drawing four zeros; an unknown person or year is the plain card.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, username, year: rawYear } = await props.params;
  // The route segment is just a string; anything unknown draws the card in
  // the default locale rather than failing the image request.
  const lang = resolveLocale(rawLang);
  const eyebrow = tri(lang, "Retrospectiva", "Year in games", "Retrospectiva");
  return shareImage(
    { kind: "year", lang, subject: `${username.toLowerCase()}:${rawYear}` },
    async () => {
      const year = parseWrappedYear(rawYear);
      const data = year
        ? await readCardData(async (api) => {
            const profile = await readCardProfile(api, username);
            if (!profile) return null;
            const answer = await api.optional<ProfileYear>(
              `/profiles/${encodeURIComponent(profile.username)}/year/${year}`,
            );
            if (!answer) return null;
            const { sessions, reviews, library } = answer.data;
            // The same count the page shows: a game logged in the library and
            // never written about is still a game played that year. Only rows
            // the year played: a wishlisted or re-rated game moved without
            // being played. Ordered by the time spent on each.
            const minutesBy = new Map<number, number>();
            for (const row of sessions)
              minutesBy.set(
                row.igdb_id,
                (minutesBy.get(row.igdb_id) ?? 0) + (row.minutes ?? 0),
              );
            for (const row of library)
              if (row.played && !minutesBy.has(row.igdb_id))
                minutesBy.set(row.igdb_id, 0);
            const played = [...minutesBy.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([id]) => id);
            const games = played.length
              ? await getGamesByIds(played.slice(0, 8))
              : [];
            const covers = new Map(
              games.map((game) => [game.id, game.coverUrl]),
            );
            return {
              profile,
              totals: {
                games: played.length,
                sessions: sessions.length,
                minutes: sessions.reduce(
                  (sum, row) => sum + (row.minutes ?? 0),
                  0,
                ),
                reviews: reviews.length,
              },
              covers: played.flatMap((id) => covers.get(id) ?? []),
            };
          })
        : null;
      if (!data || !year) return plainOgImage(plainCard(lang, eyebrow));
      return yearCard({ lang, year, ...data });
    },
    plainCard(lang, eyebrow),
  );
}
