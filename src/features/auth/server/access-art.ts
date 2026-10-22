import "server-only";
import { cache } from "react";
import { getPopularGames, type Game } from "@/integrations/igdb/igdb";

/**
 * A game's picture for the sign-in pages and the welcome dialog: the
 * picture itself (IGDB's 1080p artwork, or a screenshot when the game has
 * no artwork), a small copy of it for the blurred page behind the card,
 * and the game's name, written small on the panel.
 */
export type AccessArt = { name: string; image: string; backdrop: string };

const DAY_MS = 86_400_000;

/**
 * The day's game among those with a picture: the same one all day (UTC)
 * and the next one the day after. Not a draw per request: an e-mail
 * sign-in that owes a code refreshes the frame as the code step appears
 * (`router.refresh()` in `login-panel.tsx`), and a new draw changed the
 * picture under the visitor in the middle of signing in. Taken in the
 * order of the games' ids rather than the shelf's, so a shelf read again in
 * another order keeps the same game; only a change in which games it holds
 * (the catalogue's refresh, not a reload) or midnight UTC moves the pick.
 */
export function gameOfTheDay<T extends Pick<Game, "id" | "heroUrl">>(
  games: readonly T[],
  now = Date.now(),
): T | undefined {
  const pictured = games
    .filter((game) => game.heroUrl)
    .sort((a, b) => a.id - b.id);
  if (!pictured.length) return undefined;
  return pictured[Math.floor(now / DAY_MS) % pictured.length];
}

/**
 * One of the games on the home page's popular shelf that has a picture,
 * the day's (`gameOfTheDay`). Nothing is curated: the site already reads
 * what people play. Once per request (`cache`), so the panel, the page
 * behind it and the welcome dialog read the shelf once.
 *
 * Null when there is no picture to give: the catalogue unreachable or not
 * configured, or the end-to-end fixtures, which carry none. The frame draws
 * the accent's gradient then, and a sign-in never waits on the catalogue:
 * the pages read this behind a Suspense boundary.
 */
export const getAccessArt = cache(async (): Promise<AccessArt | null> => {
  const game = gameOfTheDay(await getPopularGames().catch(() => []));
  if (!game?.heroUrl) return null;
  return {
    name: game.name,
    image: game.heroUrl,
    // Blurred by 64px, the 569px screenshot size draws the same page as the
    // 1080p picture, at a tenth of the bytes.
    backdrop: game.heroUrl.replace("/t_1080p/", "/t_screenshot_med/"),
  };
});
