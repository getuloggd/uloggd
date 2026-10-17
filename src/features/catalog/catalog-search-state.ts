import {
  CATALOG_FILTERS,
  defaultFilterValue,
  emptyCatalogFilters,
  type CatalogFilterKey,
  type CatalogSearchFilters,
} from "./catalog-filter-definitions";
import { writeCatalogFilters } from "./catalog-filters";

/**
 * What the search page does to a search, apart from drawing it: the address
 * a changed search goes to, the toolbar's quick filters, and taking one value
 * back out. Pure, so the unit tests read the same rules the page runs.
 */

/** The parameters a catalogue search owns in the address. */
const OWN_PARAMS = new Set<string>([
  "q",
  "sort",
  "page",
  ...CATALOG_FILTERS.map((definition) => definition.param),
]);

/**
 * The address of a search, from the address it is changing.
 *
 * The search's own parameters are written by the one writer the API reads
 * back (`writeCatalogFilters`), so the page and `/api/v1/games` cannot
 * disagree about what a link means. Anything else in the address is kept: the
 * page picking a game for a new review or capture (`create=`) stays in that
 * mode while its search changes.
 */
export function catalogSearchHref(
  pathname: string,
  current: string,
  filters: CatalogSearchFilters,
) {
  const params = new URLSearchParams(current);
  for (const name of [...new Set(params.keys())])
    if (OWN_PARAMS.has(name)) params.delete(name);
  for (const [name, value] of writeCatalogFilters(filters))
    params.set(name, value);
  return `${pathname}${params.size ? `?${params}` : ""}`;
}

/** Whether two searches ask the same thing, however they were built. */
export function sameSearch(a: CatalogSearchFilters, b: CatalogSearchFilters) {
  return (
    writeCatalogFilters(a).toString() === writeCatalogFilters(b).toString()
  );
}

/** The toggles on the toolbar, outside the drawer. */
export type QuickFilter =
  "demo" | "released" | "upcoming" | "played" | "inLibrary" | "unplayed";

export function quickFilterOn(
  filters: CatalogSearchFilters,
  quick: QuickFilter,
) {
  switch (quick) {
    case "released":
    case "upcoming":
      return filters.releaseStatus === quick;
    default:
      return filters[quick];
  }
}

/**
 * A quick filter switched, back on the first page. Released and upcoming are
 * one choice, and so are played and not played: turning one on turns its
 * opposite off, since both at once could only ever find nothing.
 */
export function toggleQuickFilter(
  filters: CatalogSearchFilters,
  quick: QuickFilter,
): CatalogSearchFilters {
  const on = quickFilterOn(filters, quick);
  const next = { ...filters, page: 1 };
  switch (quick) {
    case "released":
    case "upcoming":
      return { ...next, releaseStatus: on ? "all" : quick };
    case "played":
      return { ...next, played: !on, unplayed: on && filters.unplayed };
    case "unplayed":
      return { ...next, unplayed: !on, played: on && filters.played };
    default:
      return { ...next, [quick]: !on };
  }
}

/**
 * The search without one of its values: one id, name or language out of a
 * list, or a single filter back to its default. Back on the first page.
 */
export function withoutFilterValue(
  filters: CatalogSearchFilters,
  key: CatalogFilterKey,
  value?: string | number,
): CatalogSearchFilters {
  const definition = CATALOG_FILTERS.find((one) => one.key === key)!;
  const current = (filters as unknown as Record<string, unknown>)[key];
  const next = Array.isArray(current)
    ? current.filter((item) => item !== value)
    : defaultFilterValue(definition);
  return { ...filters, [key]: next, page: 1 };
}

/** Every filter off, keeping what was typed and how it is ordered. */
export function withoutFilters(
  filters: CatalogSearchFilters,
): CatalogSearchFilters {
  return {
    ...emptyCatalogFilters(),
    query: filters.query,
    sort: filters.sort,
  };
}

/**
 * The same search narrowed to spawnd's playable demos, first page: its total
 * is the count the Demos chip shows.
 */
export function demoCountSearch(
  filters: CatalogSearchFilters,
): CatalogSearchFilters {
  return { ...filters, demo: true, page: 1 };
}

/** Ranges whose ends the drawer edits separately. */
export const CATALOG_RANGES = [
  ["yearFrom", "yearTo"],
  ["hoursMin", "hoursMax"],
] as const satisfies readonly (readonly [CatalogFilterKey, CatalogFilterKey])[];

/** A range that ends before it starts finds nothing, so it is not applied. */
export function reversedRanges(filters: CatalogSearchFilters) {
  return CATALOG_RANGES.filter(([from, to]) => {
    const start = filters[from];
    const end = filters[to];
    return start !== null && end !== null && start > end;
  }).map(([from]) => from);
}
