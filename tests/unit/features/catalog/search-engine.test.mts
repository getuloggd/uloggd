import assert from "node:assert/strict";
import test from "node:test";
import {
  FallbackSearch,
  MeasuredSearch,
  SearchMetrics,
  searchEngineName,
  type CatalogSearch,
} from "@/features/catalog/server/search-engine";
import { QirvoxUnavailable } from "@/integrations/qirvox/search-provider";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import type { CatalogSearchFilters } from "@/integrations/igdb/igdb";

const game = (id: number) =>
  ({ id, name: `Game ${id}` }) as unknown as CatalogDocument;
const filters = {
  query: "mega man",
  page: 1,
} as unknown as CatalogSearchFilters;

type Behaviour = "ok" | "unavailable" | "throw" | "slow";

function engine(answer: number[], behaviour: Behaviour = "ok") {
  const calls: string[] = [];
  const respond = async <T,>(value: T) => {
    if (behaviour === "unavailable") throw new QirvoxUnavailable("warming");
    if (behaviour === "throw") throw new Error("qirvox: something broke");
    if (behaviour === "slow")
      await new Promise((resolve) => setTimeout(resolve, 200));
    return value;
  };
  const search: CatalogSearch = {
    search: (query) => {
      calls.push(`search ${query}`);
      return respond(answer.map(game));
    },
    browse: () => {
      calls.push("browse");
      return respond({ rows: answer.map(game), total: answer.length });
    },
    count: () => {
      calls.push("count");
      return respond(answer.length);
    },
  };
  return { search, calls };
}

const silent = () => new SearchMetrics(() => {});

test("SEARCH_ENGINE picks the engine, Qirvox by default", () => {
  assert.equal(searchEngineName({}), "qirvox");
  assert.equal(searchEngineName({ SEARCH_ENGINE: "qirvox" }), "qirvox");
  assert.equal(searchEngineName({ SEARCH_ENGINE: " Postgres " }), "postgres");
  assert.equal(searchEngineName({ SEARCH_ENGINE: "anything" }), "qirvox");
});

test("Qirvox answers when it can, and PostgreSQL search is not asked", async () => {
  const qirvox = engine([1745, 1741]);
  const postgres = engine([9]);
  const metrics = silent();
  const search = new FallbackSearch(qirvox.search, postgres.search, metrics);
  assert.deepEqual(
    (await search.search("megaman x5")).map((g) => g.id),
    [1745, 1741],
  );
  assert.equal((await search.browse(filters)).total, 2);
  assert.equal(await search.count("mega", 1000), 2);
  assert.deepEqual(postgres.calls, []);
  const snapshot = metrics.snapshot();
  assert.equal(snapshot.counts["qirvox.search"], 1);
  assert.deepEqual(snapshot.fallbacks, {});
});

for (const [behaviour, reason] of [
  ["unavailable", "warming"],
  ["throw", "error"],
  ["slow", "timeout"],
] as const) {
  test(`PostgreSQL answers when Qirvox is ${behaviour}, and the reason is counted`, async () => {
    const qirvox = engine([1], behaviour);
    const postgres = engine([1745, 1741]);
    const metrics = silent();
    const search = new FallbackSearch(qirvox.search, postgres.search, metrics, {
      timeoutMs: 50,
    });
    assert.deepEqual(
      (await search.search("megaman x5")).map((g) => g.id),
      [1745, 1741],
    );
    assert.deepEqual(await search.browse(filters), {
      rows: [game(1745), game(1741)],
      total: 2,
    });
    assert.equal(await search.count("mega", 1000), 2);
    const snapshot = metrics.snapshot();
    assert.equal(snapshot.fallbacks[`search:${reason}`], 1);
    assert.equal(snapshot.fallbacks[`browse:${reason}`], 1);
    assert.equal(snapshot.counts["fallback.search"], 1);
  });
}

test("a failing fallback is the caller's error, not a silent empty answer", async () => {
  const qirvox = engine([], "throw");
  const postgres = engine([], "throw");
  const search = new FallbackSearch(qirvox.search, postgres.search, silent());
  await assert.rejects(search.search("x"), /something broke/);
});

test("the shadow comparison runs after answering and is recorded", async () => {
  const qirvox = engine([1745, 1741, 1718]);
  const postgres = engine([1745, 1718]);
  const metrics = silent();
  const search = new FallbackSearch(qirvox.search, postgres.search, metrics, {
    shadowSample: 1,
  });
  const rows = await search.search("megaman x5");
  assert.equal(rows.length, 3);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const shadow = metrics.snapshot().shadow;
  assert.equal(shadow.compared, 1);
  assert.equal(shadow.sameFirstRate, 1);
  assert.equal(shadow.meanOverlap, 0.667);
});

test("SEARCH_ENGINE=postgres is measured like Qirvox", async () => {
  const postgres = engine([3]);
  const metrics = silent();
  const search = new MeasuredSearch(postgres.search, metrics);
  assert.deepEqual(
    (await search.search("x")).map((g) => g.id),
    [3],
  );
  assert.equal(metrics.snapshot().counts["postgres.search"], 1);
});

test("a summary is logged per period, without queries, and the period restarts", () => {
  const lines: Record<string, unknown>[] = [];
  const metrics = new SearchMetrics((line) => lines.push(line));
  metrics.served("qirvox", "search", 1.5, 3);
  metrics.flush({ engine: "qirvox" });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].event, "summary");
  metrics.flush({ engine: "qirvox" });
  assert.equal(lines.length, 1, "an idle period logs nothing");
});
