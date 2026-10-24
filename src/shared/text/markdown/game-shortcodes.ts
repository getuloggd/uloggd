/**
 * The game shortcodes a showcase is written with: `!game(slug)`,
 * `!game:mini(slug)`, `!game:grid(a, b+)` and `!game:grid-auto(a, b)`. The
 * page turns them into its game elements (`processContent`, pipeline.ts);
 * the source editor reads and writes them with these same patterns. They
 * live apart from the pipeline so the editor can know a shortcode without
 * loading the renderer and its packages.
 */

export type GameShortcodeKind = "card" | "mini" | "grid" | "grid-auto";

// Ported from the legacy uloggd markdown editor: shortcut syntax becomes
// custom elements that survive sanitization and render as rich components.
// The patterns are global and shared: `replace` and `matchAll` leave them as
// they found them, so a loop over `exec`, or a `test`, must copy one first.
export const GAME_SHORTCODES: readonly {
  pattern: RegExp;
  replace: string;
  kind: GameShortcodeKind;
}[] = [
  {
    pattern: /!game:mini\(([^)\n]+)\)/g,
    replace: '<game-card slug="$1" variant="mini"></game-card>',
    kind: "mini",
  },
  {
    pattern: /!game:grid-auto\(([^)\n]+)\)/g,
    replace: '<game-grid slugs="$1" auto="true"></game-grid>',
    kind: "grid-auto",
  },
  {
    pattern: /!game:grid\(([^)\n]+)\)/g,
    replace: '<game-grid slugs="$1"></game-grid>',
    kind: "grid",
  },
  {
    pattern: /!game\(([^)\n]+)\)/g,
    replace: '<game-card slug="$1"></game-card>',
    kind: "card",
  },
];

const OPENING: Record<GameShortcodeKind, string> = {
  card: "!game(",
  mini: "!game:mini(",
  grid: "!game:grid(",
  "grid-auto": "!game:grid-auto(",
};

/**
 * The shortcode of a kind around what stands between its parentheses (the
 * games' slugs, comma separated, a grid's favourites ending in `+`).
 */
export function gameShortcode(kind: GameShortcodeKind, slugsRaw: string) {
  return `${OPENING[kind]}${slugsRaw})`;
}
