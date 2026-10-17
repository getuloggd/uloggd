import {
  CATALOG_FILTERS,
  boundedNumber,
  defaultFilterValue,
  filterCompanionMissing,
  isDefaultFilterValue,
  readFilterValue,
  writeAgeFilter,
  type CatalogSearchFilters,
} from "./catalog-filter-definitions";
import { CATALOG_MAX_PAGE, CATALOG_SORTS } from "./catalog-policy";

/**
 * A catalogue search, read from a URL.
 *
 * One reader for both sides of the search. The page reads it to draw the
 * filters the visitor chose, and the API reads it to answer them. They used to
 * be one place because the page did the searching itself; now the browser asks
 * `/api/v1/games` for the results, and two copies of these rules would be two
 * readings of the same address that could quietly disagree about what was
 * asked.
 *
 * Every value is bounded rather than trusted: this is a public address, and
 * anything a link can carry, a link can carry badly. What each parameter
 * means, and its bounds, is in `catalog-filter-definitions.ts`; this file only
 * walks that list.
 */

type Source = { get(name: string): string | null };

const SORTS = new Set<string>(CATALOG_SORTS);

export function readCatalogFilters(source: Source): CatalogSearchFilters {
  const filters: Record<string, unknown> = {
    query: (source.get("q") ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
  };
  for (const definition of CATALOG_FILTERS)
    filters[definition.key] = readFilterValue(
      definition,
      source.get(definition.param),
    );
  // A company's role alone, or all-of with no genre, would filter nothing and
  // still look like an active filter.
  for (const definition of CATALOG_FILTERS)
    if (filterCompanionMissing(definition, filters))
      filters[definition.key] = defaultFilterValue(definition);
  const sort = source.get("sort");
  filters.sort = sort !== null && SORTS.has(sort) ? sort : "popular";
  filters.page = boundedNumber(source.get("page"), 1, CATALOG_MAX_PAGE) ?? 1;
  return filters as CatalogSearchFilters;
}

/**
 * The same search, written back as the query string `readCatalogFilters`
 * reads. Defaults are left out, so the address stays as short as the search.
 */
export function writeCatalogFilters(filters: CatalogSearchFilters) {
  const params = new URLSearchParams();
  const values = filters as unknown as Record<string, unknown>;
  if (filters.query) params.set("q", filters.query);
  for (const definition of CATALOG_FILTERS) {
    const value = values[definition.key];
    if (
      isDefaultFilterValue(definition, value) ||
      filterCompanionMissing(definition, values)
    )
      continue;
    if (Array.isArray(value)) params.set(definition.param, value.join(","));
    else if (definition.kind === "flag") params.set(definition.param, "1");
    else if (definition.kind === "age")
      params.set(definition.param, writeAgeFilter(String(value)));
    else params.set(definition.param, String(value));
  }
  if (filters.sort !== "popular") params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}
