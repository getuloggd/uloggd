import assert from "node:assert/strict";
import test from "node:test";
import {
  QirvoxSearchProvider,
  QirvoxUnavailable,
} from "@/integrations/qirvox/search-provider";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import type { CatalogSearchFilters } from "@/integrations/igdb/igdb";

const filters = (query: string, page = 1) =>
  ({ query, page, sort: "popular" }) as unknown as CatalogSearchFilters;

function setup(hits: number[], ready = true) {
  const searches: { query: string; limit: number }[] = [];
  const engine = {
    search: (query: string, input: { limit: number }) => {
      searches.push({ query, limit: input.limit });
      return {
        hits: hits
          .slice(0, input.limit)
          .map((id) => ({ id: String(id), score: 0.9 })),
        total: hits.length,
        candidates: 0,
      };
    },
  };
  const calls: unknown[] = [];
  const rows = {
    hydrate: async (ids: number[]) => {
      calls.push(["hydrate", ids]);
      // The database dropped one (deleted since the index saw it).
      return ids
        .filter((id) => id !== 2)
        .map((id) => ({ id }) as unknown as CatalogDocument);
    },
    browseCandidates: async (ids: number[], f: CatalogSearchFilters) => {
      calls.push(["browseCandidates", ids.length, f.query, f.page]);
      return { rows: [], total: ids.length };
    },
    browse: async () => {
      calls.push(["browse"]);
      return { rows: [], total: 0 };
    },
    count: async () => {
      calls.push(["count"]);
      return 7;
    },
  };
  const index = {
    ready: () => (ready ? (engine as never) : null),
    unavailableReason: () => "warming",
  };
  return { provider: new QirvoxSearchProvider(index, rows), searches, calls };
}

test("search hydrates the ids in Qirvox's order, with spares for removed games", async () => {
  const { provider, searches, calls } = setup(
    Array.from({ length: 30 }, (_, i) => i + 1),
  );
  const rows = await provider.search("  megaman   x5 ", 12);
  assert.deepEqual(searches, [{ query: "megaman x5", limit: 20 }]);
  assert.deepEqual(calls[0], [
    "hydrate",
    Array.from({ length: 20 }, (_, i) => i + 1),
  ]);
  assert.deepEqual(
    rows.map((r) => r.id),
    [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  );
});

test("a filtered page filters every reachable candidate, the same for every page", async () => {
  const { provider, searches, calls } = setup(
    Array.from({ length: 5000 }, (_, i) => i + 1),
  );
  await provider.browse(filters("mega man", 1));
  await provider.browse(filters("mega man", 7));
  assert.deepEqual(
    searches.map((s) => s.limit),
    [2400, 2400],
  );
  assert.deepEqual(calls, [
    ["browseCandidates", 2400, "mega man", 1],
    ["browseCandidates", 2400, "mega man", 7],
  ]);
});

test("without a query, browsing and counting are the catalogue's own", async () => {
  const { provider, searches, calls } = setup([1]);
  await provider.browse(filters(" "));
  assert.equal(await provider.count("", 100), 7);
  assert.deepEqual(searches, []);
  assert.deepEqual(calls, [["browse"], ["count"]]);
});

test("count is Qirvox's total, capped", async () => {
  const { provider } = setup(Array.from({ length: 50 }, (_, i) => i + 1));
  assert.equal(await provider.count("mega", 1000), 50);
  assert.equal(await provider.count("mega", 10), 10);
});

test("an index that is not ready says so, for the fallback", async () => {
  const { provider } = setup([1], false);
  await assert.rejects(
    provider.search("mega man"),
    (error: unknown) =>
      error instanceof QirvoxUnavailable && error.reason === "warming",
  );
  assert.deepEqual(
    await provider.search("m"),
    [],
    "a one-letter query is no search at all",
  );
});

test("a query inside a set chosen game by game is searched by the catalogue, not cut to 2,400", async () => {
  for (const chosen of [
    { demo: true },
    { played: true },
    { inLibrary: true },
    { wishlist: true },
  ]) {
    const { provider, searches, calls } = setup(
      Array.from({ length: 5000 }, (_, i) => i + 1),
    );
    await provider.browse({
      ...filters("  the  "),
      ...chosen,
    } as CatalogSearchFilters);
    assert.deepEqual(searches, [], JSON.stringify(chosen));
    assert.deepEqual(calls, [["browse"]]);
  }
  // Leaving games out is no chosen set: Qirvox still ranks.
  const { provider, calls } = setup([1, 2, 3]);
  await provider.browse({
    ...filters("the"),
    unplayed: true,
  } as CatalogSearchFilters);
  assert.deepEqual(calls, [["browseCandidates", 3, "the", 1]]);
});
