import { primaryGameCompany } from "@/features/games/game-company";
import { calendarDateFromSeconds } from "@/shared/utils/dates";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { Game } from "@/integrations/igdb/igdb";

/**
 * What the band at the top of the home page is for.
 *
 * It held the page's own name, a sentence describing the site to somebody
 * already using it, and two links: a hundred and sixty pixels of chrome
 * saying nothing a reader did not know. The band stays, because the two links
 * are worth having where the eye starts, and it now carries one real thing:
 * a game from the most anticipated shelf.
 *
 * Nothing here is curated. The site already reads what people are waiting on,
 * and this picks one of those games with a picture behind it. When the catalogue is unreachable
 * there is no spotlight and the band falls back to its sentence, which is the
 * honest empty state: a banner with nothing in it is worse than a line of
 * text.
 */
export type Spotlight = {
  game: Game;
  /**
   * The one line under the name: when a game still to come arrives, with how
   * many people here are waiting on it, or uloggd's rating of one already
   * out, or else its year and who made it.
   *
   * There is no line over the name. "Em alta agora" said what being in the
   * band already says, and the release date it shared that line with is a
   * fact about the game, so it leads the line under it (2026-10-26).
   *
   * Always there, so the band is the same height whatever the game and its
   * placeholder can draw it (`HomePageSkeleton`). It was null for a game out
   * already that nobody here had rated, and on a phone everything under the
   * band rose a line when the page replaced its skeleton (2026-10-26).
   */
  fact: string;
};

/**
 * Picks it, from what the home page has already read.
 *
 * Draw from the same most anticipated games shown below the banner. The
 * catalogue's other shelves are only fallbacks when that shelf is empty.
 */
export function chooseSpotlight(
  lang: UiLang,
  candidates: { upcoming: Game[]; anticipated: Game[]; popular: Game[] },
  /**
   * uloggd's own numbers per game: the rating, how many rated, and how many
   * people have it on their wishlist. Never IGDB's.
   */
  communityRatings: Map<
    number,
    { rating: number; count: number; wishlist?: number }
  >,
  random = Math.random,
): Spotlight | null {
  const withArt = (games: Game[]) => games.find((game) => game.heroUrl);
  const illustrated = candidates.anticipated.filter((game) => game.heroUrl);
  const anticipated = illustrated.length ? illustrated : candidates.anticipated;
  const game =
    anticipated[Math.floor(random() * anticipated.length)] ??
    withArt(candidates.upcoming) ??
    withArt(candidates.popular) ??
    candidates.upcoming[0] ??
    candidates.popular[0];
  if (!game) return null;

  const now = Date.now() / 1000;
  const unreleased = game.releaseTimestamp && game.releaseTimestamp > now;
  const community = communityRatings.get(game.id);
  const fact = unreleased
    ? [
        `${tri(lang, "Chega em", "Out on", "Llega el")} ${calendarDateFromSeconds(game.releaseTimestamp!, lang, "long")}`,
        community?.wishlist
          ? `${community.wishlist.toLocaleString(lang)} ${tri(lang, "na lista de desejos", "wishlisting", "en lista de deseos")}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : community && community.count > 0
      ? `${community.rating}/100 ${tri(lang, "no uloggd", "on uloggd", "en uloggd")} · ${community.count.toLocaleString(lang)} ${tri(lang, "avaliações", "ratings", "valoraciones")}`
      : aboutTheGame(lang, game);

  return { game, fact };
}

/**
 * The line when uloggd has no number for the game yet: its year and who made
 * it, what a game card prints under its name (`GameMetaLine`), the studio
 * before the publisher (`primaryGameCompany`). A game the catalogue gave no
 * date says so where the year goes, so the line is never empty.
 */
function aboutTheGame(lang: UiLang, game: Game) {
  return [
    game.releaseYear ||
      tri(
        lang,
        "Sem data de lançamento",
        "No release date",
        "Sin fecha de lanzamiento",
      ),
    primaryGameCompany(game),
  ]
    .filter(Boolean)
    .join(" · ");
}
