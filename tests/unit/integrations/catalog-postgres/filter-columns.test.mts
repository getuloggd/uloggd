import assert from "node:assert/strict";
import test from "node:test";
import { filterColumnsOf } from "@/integrations/catalog-postgres/filter-columns";
import {
  SORTS,
  filterClauses,
} from "@/integrations/catalog-postgres/filter-clauses";
import {
  emptyCatalogFilters,
  type CatalogSearchFilters,
} from "@/features/catalog/catalog-filter-definitions";
import { CATALOG_SORTS } from "@/features/catalog/catalog-policy";

test("a stored document gives its Steam id, languages and age ratings", () => {
  const columns = filterColumnsOf({
    id: 1,
    external_games: [
      { uid: "123/456", external_game_source: 1 },
      { uid: "77", external_game_source: 14 },
      { uid: "220", external_game_source: 1 },
      { uid: "330", external_game_source: 1 },
    ],
    language_supports: [
      {
        language: { locale: "pt-BR", name: "Portuguese (Brazil)" },
        language_support_type: { name: "Interface" },
      },
      {
        language: { locale: "en-US" },
        language_support_type: { name: "Interface" },
      },
      {
        language: { locale: "en-US" },
        language_support_type: { name: "Audio" },
      },
      {
        language: { locale: "pt-PT" },
        language_support_type: { name: "Subtitles" },
      },
      {
        language: { locale: "ar" },
        language_support_type: { name: "Subtitles" },
      },
      {
        language: { locale: "nope!" },
        language_support_type: { name: "Audio" },
      },
      {
        language: { locale: "fr-FR" },
        language_support_type: { name: "Unknown" },
      },
    ],
    age_ratings: [
      {
        organization: { name: "CLASS_IND" },
        rating_category: { rating: "14" },
      },
      { organization: { name: "PEGI" }, rating_category: { rating: "12" } },
      { organization: { name: "ESRB" }, rating_category: { rating: "RP" } },
      { organization: { name: "ACB" }, rating_category: { rating: "MA 15+" } },
      { organization: { name: "PEGI" }, rating_category: { rating: "12" } },
    ],
  });
  assert.deepEqual(columns, {
    steam_app_id: 220,
    interface_locales: ["en", "en-US", "pt", "pt-BR"],
    audio_locales: ["en", "en-US"],
    subtitle_locales: ["ar", "pt", "pt-PT"],
    age_ratings: ["ACB:MA_15", "CLASS_IND:14", "PEGI:12"],
  });
});

test("a document that says nothing gives empty columns", () => {
  assert.deepEqual(filterColumnsOf({ id: 1, name: "Nothing" }), {
    steam_app_id: null,
    interface_locales: [],
    audio_locales: [],
    subtitle_locales: [],
    age_ratings: [],
  });
  assert.deepEqual(
    filterColumnsOf({
      external_games: "not a list",
      language_supports: [null, 3],
      age_ratings: [{ organization: 6 }],
    }).steam_app_id,
    null,
  );
});

/** The clauses and their parameters, as a query would receive them. */
function compile(change: Partial<CatalogSearchFilters>, hasQuery = false) {
  const values: unknown[] = [];
  const clauses = filterClauses(
    { ...emptyCatalogFilters(), ...change },
    (value) => {
      values.push(value);
      return `$${values.length}`;
    },
    hasQuery,
  );
  return { sql: clauses.join(" and "), clauses, values };
}

test("browsing keeps to the visible catalogue unless a set was chosen", () => {
  assert.match(compile({}).sql, /catalog_relevance_tier>=2/);
  assert.match(
    compile({ includeObscure: true }).sql,
    /catalog_relevance_tier>=1/,
  );
  for (const chosen of [
    { demo: true },
    { played: true },
    { inLibrary: true },
    { wishlist: true },
  ])
    assert.doesNotMatch(compile(chosen).sql, /catalog_relevance_tier>=/);
  assert.doesNotMatch(
    compile({}, true).sql,
    /catalog_relevance_tier>=/,
    "with a query, visibility is the ranking's",
  );
});

test("every value reaches the query as a parameter", () => {
  const hostile = "x'); drop table catalog.games; --";
  const { sql, values } = compile({
    engines: [hostile],
    languages: ["pt"],
    interfaceLanguages: ["pt-BR"],
    ageRating: "CLASS_IND:12",
    hoursMin: 2,
    hoursMax: 5,
    statuses: ["early_access", "beta"],
    franchises: [3],
    collections: [4],
    libraryCountMin: 10,
  });
  assert(!sql.includes(hostile));
  assert(
    values.some((value) => Array.isArray(value) && value.includes(hostile)),
  );
  assert.match(
    sql,
    /g\.engine_ids && array\(select e\.id from catalog\.entities/,
  );
  assert.match(
    sql,
    /\(g\.interface_locales && \$\d+::text\[\] or g\.audio_locales && \$\d+::text\[\] or g\.subtitle_locales && \$\d+::text\[\]\)/,
  );
  assert(
    values.some(
      (value) =>
        JSON.stringify(value) ===
        JSON.stringify(["CLASS_IND:L", "CLASS_IND:10", "CLASS_IND:12"]),
    ),
  );
  assert(values.includes(7200) && values.includes(18000), "hours in seconds");
  assert(
    values.some((value) => JSON.stringify(value) === "[4,3]"),
    "IGDB statuses",
  );
});

test("all-of genres contain every id; any-of overlaps", () => {
  assert.match(
    compile({ genres: [12, 31], genresMode: "all" }).sql,
    /g\.genre_ids @> \$\d+::integer\[\]/,
  );
  assert.match(compile({ genres: [12, 31] }).sql, /g\.genre_ids && \$\d+/);
});

test("the viewer's filters match nothing without the viewer's games", () => {
  for (const flag of [
    "played",
    "inLibrary",
    "wishlist",
    "unplayed",
    "hideIgnored",
  ] as const)
    assert(compile({ [flag]: true }).clauses.includes("false"), flag);
  const viewer = {
    played: [10, 11],
    library: [12],
    wishlist: [],
    ignored: [13],
  };
  const played = compile({ played: true, viewer });
  assert.match(played.sql, /g\.id = any\(\$\d+::bigint\[\]\)/);
  assert(
    compile({ wishlist: true, viewer }).clauses.includes("false"),
    "an empty set",
  );
  assert.match(
    compile({ unplayed: true, hideIgnored: true, viewer }).sql,
    /not \(g\.id = any\(\$\d+::bigint\[\]\)\) and not \(g\.id = any/,
  );
  assert(
    !compile({
      unplayed: true,
      viewer: { ...viewer, played: [] },
    }).clauses.includes("false"),
    "nothing played leaves nothing out",
  );
});

test("an age rating off the scale matches nothing rather than everything", () => {
  assert(compile({ ageRating: "PEGI:13" }).clauses.includes("false"));
});

test("every sort has an order, and none reads an IGDB number", () => {
  for (const sort of CATALOG_SORTS) {
    assert(SORTS[sort]);
    assert.doesNotMatch(SORTS[sort], /igdb_|rating_count_hint|hype_hint/);
  }
});
