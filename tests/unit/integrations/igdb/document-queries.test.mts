import test from "node:test";
import assert from "node:assert/strict";
import { documentQueries } from "@/integrations/igdb/document-queries";
import { IGDB_CATALOG_FIELDS } from "@/integrations/igdb/catalog-fields";
test("full documents with long slugs stay within IGDB's body limit without dropping values", () => {
  const values = Array.from(
    { length: 30 },
    (_, index) => String(index) + "x".repeat(250),
  );
  const queries = documentQueries(values, false, IGDB_CATALOG_FIELDS);
  assert(queries.length > 2);
  for (const query of queries) assert(Buffer.byteLength(query) + 60 <= 4096);
  for (const slug of values)
    assert.equal(
      queries.filter((query) => query.includes(`"${slug}"`)).length,
      1,
    );
  assert.equal(
    documentQueries(
      Array.from({ length: 41 }, (_, index) => index + 1),
      true,
      IGDB_CATALOG_FIELDS,
    ).length,
    3,
  );
});
