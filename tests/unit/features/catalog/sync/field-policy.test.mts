import test from "node:test";
import assert from "node:assert/strict";
import {
  CATALOG_FIELD_POLICY_VERSION,
  IGDB_COMPANY_CATALOG_FIELDS,
  IGDB_ENTITY_FIELDS,
  IGDB_EXCLUDED_COMMUNITY_FIELDS,
  IGDB_GAME_CATALOG_FIELDS,
  IGDB_GAME_TOP_LEVEL_FIELDS,
} from "@/integrations/igdb/catalog-field-policy";

const fieldsOf = (query: string) =>
  query
    .replace(/^fields\s+/, "")
    .replace(/;\s*$/, "")
    .split(",")
    .map((field) => field.trim());

test("the game field policy is explicit and fits one request", () => {
  assert(!/\*/.test(IGDB_GAME_CATALOG_FIELDS), "never fields *");
  assert(Buffer.byteLength(IGDB_GAME_CATALOG_FIELDS) < 4096);
  const fields = fieldsOf(IGDB_GAME_CATALOG_FIELDS);
  assert.equal(new Set(fields).size, fields.length, "no duplicate field");
});

test("policy 4 asks for each website's type and trust, never the old category", () => {
  // Stored rows carry the version; a new list must come with a new number,
  // or documents IGDB has not touched would never be refetched under it.
  assert(CATALOG_FIELD_POLICY_VERSION >= 4);
  const fields = fieldsOf(IGDB_GAME_CATALOG_FIELDS);
  for (const field of ["websites.url", "websites.type", "websites.trusted"])
    assert(fields.includes(field), field);
  assert(
    !fields.some((field) => /^websites\.(category|\*)/.test(field)),
    "websites.category is deprecated upstream and websites.* would take all",
  );
  assert(!fields.includes("websites"), "websites are expanded, not bare ids");
});

test("policy 5 asks for each age rating's descriptors and synopsis", () => {
  assert.equal(CATALOG_FIELD_POLICY_VERSION, 5);
  const fields = fieldsOf(IGDB_GAME_CATALOG_FIELDS);
  for (const field of [
    "age_ratings.organization.name",
    "age_ratings.rating_category.rating",
    "age_ratings.rating_content_descriptions.description",
    "age_ratings.synopsis",
  ])
    assert(fields.includes(field), field);
  // The deprecated enums and descriptions IGDB replaced, and the badge URL:
  // the badges are uloggd's own files, and an image is never a stored URL.
  for (const field of [
    "age_ratings.category",
    "age_ratings.rating",
    "age_ratings.content_descriptions",
    "age_ratings.rating_cover_url",
  ])
    assert(
      !fields.some((asked) => asked === field || asked.startsWith(field + ".")),
      field,
    );
});

test("website types are a lookup table the bootstrap copies", () => {
  // bootstrap-catalog derives one phase per key (`bootstrap:website_types`)
  // and stores each row's `type` as the entity name.
  assert.equal(
    IGDB_ENTITY_FIELDS.website_types,
    "fields type,checksum,updated_at;",
  );
  for (const [kind, query] of Object.entries(IGDB_ENTITY_FIELDS)) {
    assert(!/\*/.test(query), `${kind} never fields *`);
    assert(Buffer.byteLength(query) < 4096, kind);
  }
});

test("IGDB community scores are never fetched; only the two named hints are", () => {
  const top = new Set(
    fieldsOf(IGDB_GAME_CATALOG_FIELDS).map((field) => field.split(".")[0]),
  );
  for (const excluded of IGDB_EXCLUDED_COMMUNITY_FIELDS)
    assert(!top.has(excluded), `${excluded} is excluded`);
  for (const score of [
    "rating",
    "rating_count",
    "total_rating",
    "aggregated_rating",
    "follows",
  ])
    assert(!top.has(score), score);
  assert(top.has("total_rating_count"), "relevance hint");
  assert(top.has("hypes"), "relevance hint");
});

test("relations are ids, and the top-level set matches the query", () => {
  const fields = fieldsOf(IGDB_GAME_CATALOG_FIELDS);
  for (const relation of [
    "dlcs",
    "remakes",
    "remasters",
    "ports",
    "bundles",
    "similar_games",
    "parent_game",
    "version_parent",
  ]) {
    assert(fields.includes(relation), relation);
    assert(
      !fields.some((field) => field.startsWith(relation + ".")),
      `${relation} stays an id`,
    );
  }
  for (const field of fields)
    assert(IGDB_GAME_TOP_LEVEL_FIELDS.has(field.split(".")[0]), field);
});

test("the company policy carries identity and both game lists", () => {
  const fields = fieldsOf(IGDB_COMPANY_CATALOG_FIELDS);
  for (const field of [
    "name",
    "slug",
    "updated_at",
    "developed",
    "published",
    "checksum",
  ])
    assert(fields.includes(field), field);
  assert(!/\*/.test(IGDB_COMPANY_CATALOG_FIELDS));
});
