import "server-only";

import { getGameFactsByIds } from "@/integrations/igdb/igdb";
import { getCommunityGameRatings } from "@/features/games/server/community-ratings";
import { shortPlatform } from "@/features/games/game-company";
import type { ListStatsGame, StatFacet } from "@/features/lists/list-stats";
import type { UiLang } from "@/shared/i18n/ui-text";

/** What the page already holds for each game on the list. */
export type ListStatsEntry = {
  igdbId: number;
  slug: string;
  name: string;
  coverUrl: string;
  fallbackUrl: string;
  tierId: string | null;
};

/** The ratings read answers 200 games at a time. */
const RATINGS_PAGE = 200;

/**
 * The games of a list with what their statistics are made of: the
 * catalogue's facts (genres, themes, platforms, studios, series, release)
 * and the community's average from this site's own ratings, the number the
 * game page shows. Both are reads the page makes anyway for other parts:
 * the catalogue rows come from the lookup the board's covers came from, and
 * the ratings from the same endpoint the game page uses.
 *
 * Each name carries where it leads, the way "Os números" links its rows: a
 * genre, a theme, a platform or a series to the search filtered by it, a
 * studio to its page. A game the catalogue said nothing about keeps its name
 * and cover and has no facts, and a breakdown counts it as missing.
 */
export async function readListStatsGames(
  entries: ListStatsEntry[],
  lang: UiLang,
): Promise<ListStatsGame[]> {
  const ids = [...new Set(entries.map((entry) => entry.igdbId))];
  const pages: number[][] = [];
  for (let start = 0; start < ids.length; start += RATINGS_PAGE)
    pages.push(ids.slice(start, start + RATINGS_PAGE));
  const [facts, ...ratingPages] = await Promise.all([
    getGameFactsByIds(ids),
    ...pages.map((page) => getCommunityGameRatings(page)),
  ]);
  const ratings = new Map(ratingPages.flatMap((page) => [...page]));
  const search = (param: string, id: number) =>
    `/${lang}/search?${param}=${id}`;

  return entries.map((entry) => {
    const game = facts.get(entry.igdbId);
    const rating = ratings.get(entry.igdbId);
    const series: StatFacet | null = game?.series
      ? {
          name: game.series.name,
          href: search(
            game.series.kind === "franchise" ? "franchises" : "series",
            game.series.id,
          ),
        }
      : null;
    return {
      ...entry,
      releaseYear: game?.releaseYear ?? null,
      releaseTimestamp: game?.releaseTimestamp ?? null,
      genres: (game?.genres ?? []).map((genre) => ({
        name: genre.name,
        href: search("genres", genre.id),
      })),
      themes: (game?.themes ?? []).map((theme) => ({
        name: theme.name,
        href: search("themes", theme.id),
      })),
      platforms: (game?.platforms ?? []).map((platform) => ({
        name: shortPlatform(platform.name) || platform.name,
        href: search("platforms", platform.id),
      })),
      developers: (game?.developers ?? []).map((developer) => ({
        name: developer.name,
        href: developer.slug ? `/${lang}/company/${developer.slug}` : null,
      })),
      series,
      score: rating && rating.count > 0 ? rating.rating : null,
      scoreCount: rating?.count ?? 0,
    };
  });
}
