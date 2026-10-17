import assert from "node:assert/strict";
import test from "node:test";
import {
  AGE_BOARD_BY_LANG,
  CATALOG_FILTERS,
  CATALOG_FILTER_GROUPS,
  CATALOG_IGDB_ESTIMATE_NOTE,
  CATALOG_PARTIAL_NOTE,
  CATALOG_SORT_LABELS,
  activeFilterCount,
  catalogFilterParameters,
  emptyCatalogFilters,
  keepsToChosenSet,
  usesViewerFilters,
  type CatalogSearchFilters,
} from "@/features/catalog/catalog-filter-definitions";
import {
  readCatalogFilters,
  writeCatalogFilters,
} from "@/features/catalog/catalog-filters";
import {
  CATALOG_LANGUAGE_LIMIT,
  CATALOG_SORTS,
} from "@/features/catalog/catalog-policy";
import {
  languageTag,
  languageTagsOf,
} from "@/features/catalog/catalog-languages";
import {
  AGE_RATING_SCALES,
  ageRatingCode,
  ageRatingCodesUpTo,
} from "@/features/age/age-ratings";

/** A value away from the default, for every kind of filter. */
function chosen(definition: (typeof CATALOG_FILTERS)[number]): unknown {
  switch (definition.kind) {
    case "ids":
      return [12, 31];
    case "names":
      return ["Unity", "Unreal Engine 4"];
    case "languages":
      return ["pt", "en-US"];
    case "tokens":
      return [definition.values[0].value];
    case "flag":
      return true;
    case "choice":
      return definition.values.find(
        (choice) => choice.value !== definition.fallback,
      )!.value;
    case "number":
      return definition.min + 1;
    case "age":
      return "CLASS_IND:12";
  }
}

const EM_DASH = String.fromCharCode(0x2014);
const texts = () => [
  ...CATALOG_FILTERS.flatMap((definition) => [
    definition.label,
    definition.api,
    ...("values" in definition
      ? definition.values.map((choice) => choice.label)
      : []),
  ]),
  ...CATALOG_FILTER_GROUPS.map((group) => group.label),
  ...Object.values(CATALOG_SORT_LABELS),
  CATALOG_PARTIAL_NOTE,
  CATALOG_IGDB_ESTIMATE_NOTE,
];

test("every filter has its own parameter, none of them the query, sort or page", () => {
  const params: string[] = CATALOG_FILTERS.map(
    (definition) => definition.param,
  );
  assert.equal(new Set(params).size, params.length);
  for (const reserved of ["q", "sort", "page", "scope", "lang"])
    assert(!params.includes(reserved), reserved);
  assert.equal(
    new Set(CATALOG_FILTERS.map((definition) => definition.key)).size,
    CATALOG_FILTERS.length,
  );
});

test("every label and API note says it in three languages, without an em dash", () => {
  for (const text of texts()) {
    assert.equal(text.length, 3);
    for (const line of text) {
      assert(line.trim().length > 0);
      assert(!line.includes(EM_DASH), line);
    }
  }
  for (const definition of CATALOG_FILTERS)
    assert(
      CATALOG_FILTER_GROUPS.some((group) => group.group === definition.group),
    );
  for (const sort of CATALOG_SORTS) assert(CATALOG_SORT_LABELS[sort]);
});

test("a link with every filter set reads back to the same search", () => {
  for (const sort of CATALOG_SORTS) {
    const filters = {
      ...emptyCatalogFilters(),
      query: "some game",
      sort,
      page: 3,
    } as Record<string, unknown>;
    for (const definition of CATALOG_FILTERS)
      filters[definition.key] = chosen(definition);
    const written = writeCatalogFilters(filters as CatalogSearchFilters);
    for (const definition of CATALOG_FILTERS)
      assert(written.has(definition.param), definition.param);
    assert.deepEqual(readCatalogFilters(written), filters);
  }
});

test("the empty search writes no parameter and reads back empty", () => {
  const empty = emptyCatalogFilters();
  assert.equal(writeCatalogFilters(empty).toString(), "");
  assert.deepEqual(readCatalogFilters(new URLSearchParams()), empty);
  assert.equal(activeFilterCount(empty), 0);
});

test("a companion filter means nothing alone and is dropped either way", () => {
  const filters = readCatalogFilters(
    new URLSearchParams({
      role: "publisher",
      genresMode: "all",
      themesMode: "all",
    }),
  );
  assert.equal(filters.publisherRole, "any");
  assert.equal(filters.genresMode, "any");
  assert.equal(filters.themesMode, "any");
  assert.equal(
    writeCatalogFilters({
      ...emptyCatalogFilters(),
      publisherRole: "developer",
    }).toString(),
    "",
  );
  const withCompany = readCatalogFilters(
    new URLSearchParams({ publishers: "42", role: "developer" }),
  );
  assert.equal(withCompany.publisherRole, "developer");
  assert.equal(activeFilterCount(withCompany), 2);
});

test("values a link cannot be trusted with are refused, not passed on", () => {
  const filters = readCatalogFilters(
    new URLSearchParams({
      language: "pt,PT-br,english,'; drop,zh_tw",
      interface: Array.from({ length: 20 }, (_, i) => `x${i}`).join(","),
      age: "class_ind-13",
      status: "early_access,launched,beta",
      period: "last-decade",
      hoursMax: "0",
      hoursMin: "501",
      libraries: "-1",
      franchises: "1,1,0,-4,2",
      played: "yes",
      demo: "1",
    }),
  );
  assert.deepEqual(filters.languages, ["pt", "pt-BR", "zh-TW"]);
  assert.equal(filters.interfaceLanguages.length, 0, "x1 is no language");
  assert.equal(filters.ageRating, null, "13 is not on ClassInd's scale");
  assert.deepEqual(filters.statuses, ["early_access", "beta"]);
  assert.equal(filters.releasePeriod, "any");
  assert.equal(filters.hoursMax, null);
  assert.equal(filters.hoursMin, null);
  assert.equal(filters.libraryCountMin, null);
  assert.deepEqual(filters.franchises, [1, 2]);
  assert.equal(filters.played, false);
  assert.equal(filters.demo, true);
  const many = readCatalogFilters(
    new URLSearchParams({
      language: "pt,en,es,fr,de,it,ja,ko,zh,ru,pl",
    }),
  );
  assert.equal(many.languages.length, CATALOG_LANGUAGE_LIMIT);
});

test("an age rating travels as board-step in the link and as the stored code inside", () => {
  const filters = readCatalogFilters(new URLSearchParams({ age: "ACB-MA_15" }));
  assert.equal(filters.ageRating, "ACB:MA_15");
  assert.equal(writeCatalogFilters(filters).get("age"), "acb-ma_15");
  assert.deepEqual(ageRatingCodesUpTo("class_ind", "12"), [
    "CLASS_IND:L",
    "CLASS_IND:10",
    "CLASS_IND:12",
  ]);
  assert.deepEqual(ageRatingCodesUpTo("acb", "m"), [
    "ACB:G",
    "ACB:PG",
    "ACB:M",
  ]);
  assert.deepEqual(ageRatingCodesUpTo("pegi", "13"), []);
  assert.deepEqual(ageRatingCodesUpTo("nobody", "l"), []);
  // Names every plain object inherits are no board: `__proto__` fits the
  // address pattern, and a shared link holding it once threw out of the
  // search page and the API alike.
  for (const inherited of [
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
  ]) {
    assert.equal(
      readCatalogFilters(new URLSearchParams({ age: `${inherited}-1` }))
        .ageRating,
      null,
      inherited,
    );
    assert.deepEqual(ageRatingCodesUpTo(inherited, "1"), [], inherited);
  }
  for (const [board, scale] of Object.entries(AGE_RATING_SCALES))
    for (const step of scale)
      assert.equal(
        readCatalogFilters(new URLSearchParams({ age: `${board}-${step}` }))
          .ageRating,
        `${board.toUpperCase()}:${step.toUpperCase()}`,
      );
});

test("the age filter starts from the reader's board, and every board has a scale", () => {
  assert.equal(AGE_BOARD_BY_LANG["pt-BR"], "class_ind");
  for (const board of Object.values(AGE_BOARD_BY_LANG))
    assert(AGE_RATING_SCALES[board].length > 0);
});

test("IGDB's age ratings normalise onto the boards' scales, and non-ratings do not", () => {
  assert.equal(ageRatingCode("CLASS_IND", "L"), "CLASS_IND:L");
  assert.equal(ageRatingCode("ACB", "MA 15+"), "ACB:MA_15");
  assert.equal(ageRatingCode("ACB", "R 18+"), "ACB:R_18");
  assert.equal(ageRatingCode("ESRB", "E10+"), "ESRB:E10");
  assert.equal(ageRatingCode("GRAC", "18+"), "GRAC:19");
  assert.equal(ageRatingCode("GRAC", "ALL"), "GRAC:ALL");
  for (const [board, rating] of [
    ["ESRB", "RP"],
    ["ACB", "RC"],
    ["GRAC", "TESTING"],
    ["Somebody", "12"],
  ])
    assert.equal(ageRatingCode(board, rating), null, `${board} ${rating}`);
});

test("a language is stored under its locale and the language alone", () => {
  assert.equal(languageTag(" pt_br "), "pt-BR");
  assert.equal(languageTag("ar"), "ar");
  assert.equal(languageTag("portuguese"), null);
  assert.deepEqual(languageTagsOf("pt-BR"), ["pt-BR", "pt"]);
  assert.deepEqual(languageTagsOf("ar"), ["ar"]);
  assert.deepEqual(languageTagsOf("??"), []);
});

test("the active count counts each chosen id and each filter away from its default", () => {
  const filters = readCatalogFilters(
    new URLSearchParams({
      genres: "12,31",
      genresMode: "all",
      demo: "1",
      played: "1",
      language: "pt",
      hoursMax: "5",
    }),
  );
  assert.equal(activeFilterCount(filters), 7);
  assert.equal(
    activeFilterCount(filters, { includeQuick: false }),
    5,
    "the toolbar's chips are counted where they are",
  );
  assert.equal(activeFilterCount(filters, { groups: ["genre"] }), 3);
});

test("viewer filters and chosen sets are recognised", () => {
  const empty = emptyCatalogFilters();
  assert.equal(usesViewerFilters(empty), false);
  assert.equal(keepsToChosenSet(empty), false);
  for (const key of ["played", "inLibrary", "wishlist"] as const) {
    assert.equal(usesViewerFilters({ ...empty, [key]: true }), true);
    assert.equal(keepsToChosenSet({ ...empty, [key]: true }), true);
  }
  for (const key of ["unplayed", "hideIgnored"] as const) {
    assert.equal(usesViewerFilters({ ...empty, [key]: true }), true);
    assert.equal(
      keepsToChosenSet({ ...empty, [key]: true }),
      false,
      "leaving games out is no chosen set",
    );
  }
  assert.equal(keepsToChosenSet({ ...empty, demo: true }), true);
  assert.equal(usesViewerFilters({ ...empty, demo: true }), false);
});

test("the API reference rows are the filters the reader accepts", () => {
  const rows = catalogFilterParameters();
  assert.deepEqual(
    rows.map((row) => row.name),
    CATALOG_FILTERS.map((definition) => definition.param),
  );
  for (const row of rows) {
    assert(["string", "integer"].includes(row.type));
    assert.equal(row.note.length, 3);
  }
  const viewer = rows.filter((row) =>
    ["played", "library", "unplayed", "wishlist", "hideIgnored"].includes(
      row.name,
    ),
  );
  assert.equal(viewer.length, 5);
  for (const row of viewer) assert.match(row.note[1], /library\.read/);
});
