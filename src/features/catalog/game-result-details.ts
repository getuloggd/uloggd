import { gameTypeLabel } from "@/features/games/components/game-lineage";
import { shortPlatform } from "@/features/games/game-company";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What tells one catalogue result from another with the same name and the
 * same cover, read off a row of `/api/igdb/search`: "The Lion King" on the
 * SNES in 1994 and its Game Boy port, or a game and its deluxe edition. Every
 * game picker and the header search draw these through `GameResult`
 * (`components/game-result.tsx`), so a result says the same things wherever
 * it is picked.
 *
 * Every field may be missing: a replica on the build before them answers
 * without.
 */
export type GameResultDetails = {
  year: number | null;
  /** Short names (SNES, GB), oldest console generation first. */
  platforms: string[];
  /** The full names, for the hint over the ones a row leaves out. */
  platformNames: string[];
  /** IGDB's `game_type` id; 0 is a main game. */
  type: number | null;
  /** The game a DLC belongs to, or an edition or port is a version of. */
  parent: string | null;
  developer: string | null;
};

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const texts = (value: unknown) =>
  Array.isArray(value)
    ? value.filter(
        (one): one is string => typeof one === "string" && one.length > 0,
      )
    : [];

export function readGameResultDetails(
  row: Record<string, unknown>,
): GameResultDetails {
  const year =
    typeof row.releaseYear === "number" && Number.isFinite(row.releaseYear)
      ? row.releaseYear
      : typeof row.releaseTimestamp === "number" &&
          Number.isFinite(row.releaseTimestamp)
        ? new Date(row.releaseTimestamp * 1000).getUTCFullYear()
        : null;
  const short = texts(row.platformShort);
  const label = text(row.platformLabel);
  return {
    year,
    platforms: short.length ? short : label ? [label] : [],
    platformNames: texts(row.platforms),
    type:
      typeof row.type === "number" && Number.isInteger(row.type)
        ? row.type
        : null,
    parent: text(row.parent),
    developer: text(row.developer),
  };
}

/**
 * The platforms a result line names, oldest console generation first, so the
 * first is usually where the game came out (NES for Mega Man, not the 3DS
 * re-release IGDB happens to list first), each as IGDB abbreviates it, or its
 * name without the parenthetical. Two results with the same name and cover
 * (a game and its port) are told apart by these. The search route and the
 * library pool both send them, from `platformAbbreviations`.
 */
export function platformsByAge(
  names: string[],
  known: Map<string, { short: string | null; generation: number | null }>,
) {
  const ordered = names
    .map((name, index) => ({ name, index, info: known.get(name) }))
    .toSorted(
      (a, b) =>
        (a.info?.generation ?? 99) - (b.info?.generation ?? 99) ||
        a.index - b.index,
    )
    .map((one) => one.info?.short ?? shortPlatform(one.name) ?? "")
    .filter(Boolean);
  return [...new Set(ordered)];
}

/** Types added to a game (a DLC, a season) rather than versions of it. */
const ADD_ONS = new Set([1, 2, 4, 5, 6, 7, 13, 14]);

/** How many short platform names a row prints before "+N". */
export const ROW_PLATFORMS = 3;

/**
 * What a result row prints, worked out once so every picker and the header
 * agree, and so a unit test can read it without React.
 *
 *   meta     the year and the first platforms, "1994 · SNES, GEN +3"
 *   kind     the badge: the game type (`gameTypeLabel`), or "Edição" for an
 *            entry that is a version of another while IGDB calls it a main
 *            game; nothing for a main game
 *   parent   what follows the badge, "de The Lion King" ("of", or "for" an
 *            add-on, in English)
 *   credit   the developer
 */
export function gameResultFacts(details: GameResultDetails, lang: UiLang) {
  const kind =
    gameTypeLabel(details.type, lang) ??
    (details.parent ? tri(lang, "Edição", "Edition", "Edición") : null);
  const platforms = details.platforms.slice(0, ROW_PLATFORMS);
  const more = details.platforms.length - platforms.length;
  const addOn = details.type != null && ADD_ONS.has(details.type);
  return {
    year: details.year,
    platforms,
    more,
    meta: [details.year, platforms.join(", ") + (more ? ` +${more}` : "")]
      .filter(Boolean)
      .join(" · "),
    kind,
    parent: details.parent
      ? tri(
          lang,
          `de ${details.parent}`,
          `${addOn ? "for" : "of"} ${details.parent}`,
          `de ${details.parent}`,
        )
      : null,
    credit: details.developer,
  };
}
