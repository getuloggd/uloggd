import { Fragment } from "react";
import Link from "next/link";
import {
  CATALOG_YEAR_MAX,
  CATALOG_YEAR_MIN,
} from "@/features/catalog/catalog-policy";
import {
  primaryGameCompany,
  shortPlatform,
} from "@/features/games/game-company";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarFormatter, type DateStyle } from "@/shared/utils/dates";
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

/** A year as a card's line links it, to the search for that year's games. */
function YearLink({
  year,
  path,
  lang,
  className,
  children = year,
}: {
  year: number;
  path: string;
  lang: UiLang;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <Link
      className={cn("game-meta-link", className)}
      href={path}
      prefetch={false}
      aria-label={tri(
        lang,
        `Jogos lançados em ${year}`,
        `Games released in ${year}`,
        `Juegos lanzados en ${year}`,
      )}
    >
      {children}
    </Link>
  );
}

/**
 * A release date on a card's line ("12 de mar. de 2027"), its year a link to
 * the search for that year's games, as the year alone is everywhere else
 * (2026-10-23; the owner, after the catalogue's results: every word of a card
 * leads somewhere, the year included). The day and the month stay words: the
 * year is the fact the catalogue searches by, and the whole date as one link
 * would have to be named for the year and lose the day. A date in a year the
 * filter does not take is only words.
 */
export function ReleaseDate({
  seconds,
  lang,
  style = "short",
}: {
  seconds: number;
  lang: UiLang;
  style?: DateStyle;
}) {
  const date = new Date(seconds * 1000);
  const year = date.getUTCFullYear();
  const path = yearSearchPath(lang, year);
  return calendarFormatter(lang, style)
    .formatToParts(date)
    .map((part, index) => (
      <Fragment key={index}>
        {part.type === "year" && path ? (
          <YearLink year={year} path={path} lang={lang}>
            {part.value}
          </YearLink>
        ) : (
          part.value
        )}
      </Fragment>
    ));
}

/** The search for the games of one platform, by the catalogue's id for it. */
export function platformSearchPath(
  lang: UiLang,
  id: number | null | undefined,
) {
  if (!id || !Number.isSafeInteger(id) || id < 1) return null;
  return `/${lang}/search?platforms=${id}`;
}

/**
 * A platform on a card's line, named the way people name it
 * (`shortPlatform`: "PC", not "PC (Microsoft Windows)"), and a link to the
 * search for its games when the card knows the catalogue's id for it;
 * otherwise only a word. The catalogue's results print theirs this way
 * (`CatalogResultMeta`), and so does every other card that names a platform.
 */
export function PlatformFact({
  name,
  id,
  lang,
  className,
}: {
  name: string;
  id: number | null | undefined;
  lang: UiLang;
  className?: string;
}) {
  const platform = shortPlatform(name);
  if (!platform) return null;
  const path = platformSearchPath(lang, id);
  if (!path)
    return className ? <span className={className}>{platform}</span> : platform;
  return (
    <Link
      className={cn("game-meta-link", className)}
      href={path}
      prefetch={false}
      aria-label={tri(
        lang,
        `Jogos para ${platform}`,
        `Games on ${platform}`,
        `Juegos para ${platform}`,
      )}
    >
      {platform}
    </Link>
  );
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
 * for it, as the catalogue's results print it above their platform.
 *
 * Not for a line inside a link that already covers the whole thing (the
 * header search's results, a dialog's kicker): those keep their words as
 * text, since a link within a link is neither. A card that was one link
 * from edge to edge (a series' progress row, a company's announced games)
 * keeps its line outside the link instead, or lays the line's links over
 * it, as the catalogue's card does.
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
      <YearLink year={year} path={yearPath} lang={lang} className={yearClass} />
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
