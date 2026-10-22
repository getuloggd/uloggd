import Link from "next/link";
import {
  CATALOG_YEAR_MAX,
  CATALOG_YEAR_MIN,
} from "@/features/catalog/catalog-policy";
import { primaryGameCompany } from "@/features/games/game-company";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

type MetaGame = {
  releaseYear?: number | null;
  developers?: readonly string[] | null;
  publishers?: readonly string[] | null;
  primaryCompany?: { name: string; slug: string } | null;
};

/**
 * The search for the games of one year, the catalogue's own filter
 * (`yearFrom` and `yearTo`), as the company page's release plot links a
 * year. Null for a year the filter does not take.
 */
export function yearSearchPath(lang: UiLang, year: number | null | undefined) {
  if (
    !year ||
    !Number.isInteger(year) ||
    year < CATALOG_YEAR_MIN ||
    year > CATALOG_YEAR_MAX
  )
    return null;
  return `/${lang}/search?yearFrom=${year}&yearTo=${year}`;
}

/**
 * The line under a game's name: the year, and who made it, each a link.
 *
 * The company was the one piece of a game card that led nowhere. It is the
 * credit the studio is owed and the most useful thing on the card for finding
 * more of the same, and it sat there as text on every shelf, every search
 * result and every embed, next to a cover that was a link and a title that
 * was a link. The year leads to the search for that year's games
 * (2026-10-22; the owner: "tem que se atentar a essas coisas"): a card whose
 * every word but one is a link reads as the one being broken.
 *
 * The company falls back to plain text whenever the catalogue did not hand
 * over a slug, which is the honest answer: a link that guesses an address is
 * worse than a word that admits it is only a word. Both links wear the quiet
 * underline of a link inside a line (`.game-meta-company`,
 * `.game-meta-link`), above a card's overlay link.
 *
 * Not for a line inside a link that already covers the whole thing (a
 * series' progress row, the header search's results, a dialog's kicker):
 * those keep their words as text, since a link within a link is neither.
 */
export function GameMetaLine({ game, lang }: { game: MetaGame; lang: UiLang }) {
  const year = game.releaseYear || null;
  const yearPath = yearSearchPath(lang, year);
  const name = primaryGameCompany(game);
  const company = game.primaryCompany;
  return (
    <>
      {year &&
        (yearPath ? (
          <Link
            className="game-meta-link"
            href={yearPath}
            prefetch={false}
            aria-label={tri(
              lang,
              `Jogos lançados em ${year}`,
              `Games released in ${year}`,
              `Juegos lanzados en ${year}`,
            )}
          >
            {year}
          </Link>
        ) : (
          year
        ))}
      {year && name ? " · " : ""}
      {name &&
        // Only when the slug belongs to the name the line prints anyway, so
        // a card never credits one studio and links to another.
        (company && company.name === name ? (
          <Link
            className="game-meta-company"
            href={`/${lang}/company/${company.slug}`}
            prefetch={false}
          >
            {company.name}
          </Link>
        ) : (
          name
        ))}
    </>
  );
}
