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
  /** Why this game is here: a date, or that people are waiting on it. */
  kicker: string;
  /** One fact under the name, or null when the catalogue offered none. */
  fact: string | null;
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
  const kicker = unreleased
    ? tri(lang, "Chega em", "Out on", "Llega el") +
      " " +
      calendarDateFromSeconds(game.releaseTimestamp!, lang, "long")
    : tri(lang, "Em alta agora", "Big right now", "En alza ahora");

  const community = communityRatings.get(game.id);
  const fact = unreleased
    ? community?.wishlist
      ? `${community.wishlist.toLocaleString(lang)} ${tri(lang, "pessoas na lista de desejos no uloggd", "people wishlisting it on uloggd", "personas en su lista de deseos en uloggd")}`
      : null
    : community && community.count > 0
      ? `${community.rating}/100 ${tri(lang, "no uloggd", "on uloggd", "en uloggd")} · ${community.count.toLocaleString(lang)} ${tri(lang, "avaliações", "ratings", "valoraciones")}`
      : null;

  return { game, kicker, fact };
}
