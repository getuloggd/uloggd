import assert from "node:assert/strict";
import test from "node:test";
import {
  CATALOG_FILTERS,
  emptyCatalogFilters,
  type CatalogSearchFilters,
} from "@/features/catalog/catalog-filter-definitions";
import { readCatalogFilters } from "@/features/catalog/catalog-filters";
import {
  catalogSearchHref,
  demoCountSearch,
  quickFilterOn,
  reversedRanges,
  sameSearch,
  toggleQuickFilter,
  withoutFilterValue,
  withoutFilters,
} from "@/features/catalog/catalog-search-state";

const read = (href: string) =>
  readCatalogFilters(new URL(href, "https://uloggd.test").searchParams);

function search(changes: Partial<CatalogSearchFilters>): CatalogSearchFilters {
  return { ...emptyCatalogFilters(), ...changes };
}

test("the page's address for a search reads back as the same search, and keeps the create mode", () => {
  const filters = search({
    query: "zelda",
    genres: [12, 31],
    genresMode: "all",
    platforms: [6],
    franchises: [3],
    collections: [90_001],
    releaseStatus: "released",
    releasePeriod: "this-year",
    statuses: ["early_access"],
    demo: true,
    onSteam: true,
    interfaceLanguages: ["pt"],
    languages: ["ja"],
    ageRating: "CLASS_IND:12",
    hoursMax: 5,
    libraryCountMin: 10,
    played: true,
    sort: "votes",
    page: 3,
  });
  const href = catalogSearchHref(
    "/pt-BR/search",
    "?create=review&genres=5&q=old&page=9",
    filters,
  );
  assert.ok(href.startsWith("/pt-BR/search?"), href);
  const params = new URL(href, "https://uloggd.test").searchParams;
  // Picking a game for a new review stays in that mode while the search moves.
  assert.equal(params.get("create"), "review");
  // The search's own parameters are the new ones, once each.
  assert.deepEqual(params.getAll("genres"), ["12,31"]);
  assert.deepEqual(params.getAll("q"), ["zelda"]);
  assert.deepEqual(read(href), filters);
});

test("an empty search leaves the bare path, and foreign parameters alone", () => {
  assert.equal(
    catalogSearchHref(
      "/en/search",
      "?genres=1&sort=name",
      emptyCatalogFilters(),
    ),
    "/en/search",
  );
  assert.equal(
    catalogSearchHref(
      "/en/search",
      "?create=screenshot",
      emptyCatalogFilters(),
    ),
    "/en/search?create=screenshot",
  );
});

test("released and upcoming are one choice on the toolbar, and so are played and not played", () => {
  let filters = emptyCatalogFilters();
  filters = toggleQuickFilter(filters, "released");
  assert.equal(filters.releaseStatus, "released");
  assert.ok(quickFilterOn(filters, "released"));
  filters = toggleQuickFilter(filters, "upcoming");
  assert.equal(filters.releaseStatus, "upcoming");
  assert.ok(!quickFilterOn(filters, "released"));
  filters = toggleQuickFilter(filters, "upcoming");
  assert.equal(filters.releaseStatus, "all");

  filters = toggleQuickFilter(filters, "played");
  assert.ok(filters.played && !filters.unplayed);
  filters = toggleQuickFilter(filters, "unplayed");
  assert.ok(filters.unplayed && !filters.played);
  filters = toggleQuickFilter(filters, "inLibrary");
  assert.ok(filters.inLibrary && filters.unplayed);
  filters = toggleQuickFilter(filters, "unplayed");
  assert.ok(!filters.unplayed && !filters.played && filters.inLibrary);

  // A toggle starts the results again from their first page.
  assert.equal(toggleQuickFilter(search({ page: 4 }), "demo").page, 1);
});

test("a chip takes out its own value and nothing else", () => {
  const filters = search({
    genres: [12, 31],
    genresMode: "all",
    onSteam: true,
    ageRating: "PEGI:12",
    page: 2,
  });
  const fewer = withoutFilterValue(filters, "genres", 31);
  assert.deepEqual(fewer.genres, [12]);
  assert.equal(fewer.genresMode, "all");
  assert.equal(fewer.page, 1);
  assert.equal(withoutFilterValue(filters, "onSteam").onSteam, false);
  assert.equal(withoutFilterValue(filters, "ageRating").ageRating, null);
  // The last genre gone, all-of means nothing and is not written either.
  const none = withoutFilterValue(fewer, "genres", 12);
  assert.ok(
    !catalogSearchHref("/pt-BR/search", "", none).includes("genresMode"),
  );
});

test("clearing keeps what was typed and how it is ordered", () => {
  const cleared = withoutFilters(
    search({ query: "mario", sort: "name", genres: [1], demo: true, page: 5 }),
  );
  assert.deepEqual(cleared, search({ query: "mario", sort: "name" }));
  for (const definition of CATALOG_FILTERS)
    assert.deepEqual(
      (cleared as unknown as Record<string, unknown>)[definition.key],
      (emptyCatalogFilters() as unknown as Record<string, unknown>)[
        definition.key
      ],
      definition.key,
    );
});

test("the Demos count asks the same search for its playable demos", () => {
  const filters = search({ query: "the", platforms: [6], page: 3 });
  const demos = demoCountSearch(filters);
  assert.equal(demos.demo, true);
  assert.equal(demos.page, 1);
  assert.deepEqual(demos.platforms, [6]);
  assert.equal(demos.query, "the");
});

test("a range that ends before it starts is caught before it is applied", () => {
  assert.deepEqual(reversedRanges(search({ yearFrom: 2020, yearTo: 2010 })), [
    "yearFrom",
  ]);
  assert.deepEqual(reversedRanges(search({ hoursMin: 40, hoursMax: 5 })), [
    "hoursMin",
  ]);
  assert.deepEqual(
    reversedRanges(search({ yearFrom: 2010, yearTo: 2010 })),
    [],
  );
  assert.deepEqual(reversedRanges(search({ hoursMin: 5 })), []);
});

test("two searches are the same when their addresses are", () => {
  assert.ok(sameSearch(search({}), emptyCatalogFilters()));
  // A role with no company is dropped from the address, so it changes nothing.
  assert.ok(sameSearch(search({ publisherRole: "developer" }), search({})));
  assert.ok(!sameSearch(search({ demo: true }), search({})));
});
