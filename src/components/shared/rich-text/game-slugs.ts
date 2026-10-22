/**
 * One game of a shortcode: its slug, and the `+` a grid writes after a
 * favourite (`!game:grid(a, b+)`, the crown on the page).
 */
export type PickedGame = { slug: string; favorite: boolean; name?: string };

/** The games a shortcode's parentheses name, in order. */
export function gamesOf(slugsRaw: string): PickedGame[] {
  return slugsRaw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({
      slug: part.replace(/\+$/, "").toLowerCase(),
      favorite: part.endsWith("+"),
    }));
}

/** What stands between a shortcode's parentheses for these games. */
export function slugsRawOf(games: readonly PickedGame[]) {
  return games
    .map((game) => `${game.slug}${game.favorite ? "+" : ""}`)
    .join(", ");
}
