import Link from "next/link";
import {
  CATALOG_YEAR_MAX,
  CATALOG_YEAR_MIN,
} from "@/features/catalog/catalog-policy";
import { primaryGameCompany } from "@/features/games/game-company";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type MetaGame = {
  releaseYear?: number | null;
  developers?: readonly string[] | null;
  publishers?: readonly string[] | null;
  primaryCompany?: { name: string; slug: string } | null;
};

/**
 * A line of a card's small print held to one line (`data-meta-line`), its
 * facts side by side. The fact that gives way when the card is narrow is cut
 * with an ellipsis inside its own words (`metaFactCutClass`), never the line
 * around it: a line that clipped would cut the focus ring of every link in
 * it at its edges, and the ellipsis would land on whichever fact came last.
 * The catalogue's results print two of these (`CatalogResultMeta`).
 *
 * Its links draw their focus ring on their own edge. The lines are 12px tall
 * and touch, and the site's ring, 3px out (`base.css`), ran through the words
 * of the line above or below (2026-10-22); on the edge it no more than
 * grazes their tops and tails. Nothing here clips, so it is drawn whole.
 */
export const metaLineClass =
  "flex min-w-0 items-center whitespace-nowrap [&_a:focus-visible]:outline-offset-0";

/**
 * A fact that is cut when its line runs out of room. It clips its own words
 * only, so its own focus ring, drawn outside it, is whole. The 2px under it,
 * given back by its margin, are for the underline of a link: at the card's
 * line height of 1.1 the underline sits about 1px below the line, and the
 * clip would take it.
 */
export const metaFactCutClass = "min-w-0 truncate pb-0.5 -mb-0.5";

/**
 * The dot between two facts of a line held to one line. Its spaces are kept
 * by hand: alone in a flex row, " · " lost both and touched its neighbours.
 */
export function MetaSeparator() {
  return <span className="flex-none whitespace-pre"> · </span>;
}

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
 * Words in the text by default, which the card's small print wraps over two
 * lines. `oneLine` holds it to one line of its own (`metaLineClass`): the
 * year whole, the company cut with an ellipsis when the card is too narrow
 * for it, as the catalogue's results print it above their platform and
 * score.
 *
 * Not for a line inside a link that already covers the whole thing (a
 * series' progress row, the header search's results, a dialog's kicker):
 * those keep their words as text, since a link within a link is neither.
 */
export function GameMetaLine({
  game,
  lang,
  oneLine = false,
}: {
  game: MetaGame;
  lang: UiLang;
  oneLine?: boolean;
}) {
  const year = game.releaseYear || null;
  const yearPath = yearSearchPath(lang, year);
  const name = primaryGameCompany(game);
  const company = game.primaryCompany;
  const yearClass = oneLine ? "flex-none" : undefined;
  const nameClass = oneLine ? metaFactCutClass : undefined;
  const yearPart =
    year &&
    (yearPath ? (
      <Link
        className={cn("game-meta-link", yearClass)}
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
    ) : oneLine ? (
      <span className={yearClass}>{year}</span>
    ) : (
      year
    ));
  const namePart =
    name &&
    // Only when the slug belongs to the name the line prints anyway, so
    // a card never credits one studio and links to another.
    (company && company.name === name ? (
      <Link
        className={cn("game-meta-company", nameClass)}
        href={`/${lang}/company/${company.slug}`}
        prefetch={false}
      >
        {company.name}
      </Link>
    ) : oneLine ? (
      <span className={nameClass}>{name}</span>
    ) : (
      name
    ));
  if (!oneLine)
    return (
      <>
        {yearPart}
        {year && name ? " · " : ""}
        {namePart}
      </>
    );
  if (!year && !name) return null;
  return (
    <span data-meta-line className={metaLineClass}>
      {yearPart}
      {year && name && <MetaSeparator />}
      {namePart}
    </span>
  );
}
