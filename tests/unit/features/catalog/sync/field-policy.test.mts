import test from "node:test";
import assert from "node:assert/strict";
import {
  IGDB_COMPANY_CATALOG_FIELDS,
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
