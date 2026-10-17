/** Shared by URL parsing, the API, the catalogue query and the test catalogue. */
export const CATALOG_PAGE_SIZE = 24;
export const CATALOG_MAX_PAGE = 100;
export const CATALOG_FILTER_LIMIT = 24;
/** Languages per language filter: a reader picks a few, never a catalogue. */
export const CATALOG_LANGUAGE_LIMIT = 8;
export const CATALOG_YEAR_MIN = 1950;
export const CATALOG_YEAR_MAX = 2100;
/** IGDB's time to beat, in whole hours. */
export const CATALOG_HOURS_MAX = 500;
/** People with a game in their library, for "in N libraries". */
export const CATALOG_LIBRARIES_MAX = 1_000_000;
export const CATALOG_SORTS = [
  "popular",
  "trending",
  "rating",
  "votes",
  "newest",
  "oldest",
  "hype",
  "name",
] as const;

export type CatalogSort = (typeof CATALOG_SORTS)[number];
