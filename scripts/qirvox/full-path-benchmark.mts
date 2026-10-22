/**
 * npm run qirvox:benchmark:path -- <local catalogue URL> <snapshot.qvx> [runs=10]
 *
 * What a catalogue search costs layer by layer, on the corpus queries and a
 * local copy of the catalogue (never production):
 *
 *   napi                Qirvox through Node-API: ids and scores only
 *   qirvox+hydrate      the app's Qirvox path for the global search: ids,
 *                       then the rows from PostgreSQL in that order
 *   qirvox browse       the app's Qirvox path for a catalogue page: up to
 *                       2,400 candidates, filtered and paginated by PostgreSQL
 *   postgres search     today's PostgreSQL search, the fallback
 *   postgres browse     today's PostgreSQL catalogue page
 *
 * PostgreSQL runs a third as many times as Qirvox: on this machine its
 * slowest queries take seconds (see benchmarks.md on its plan).
 */
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { loopbackPostgres } from "../../src/server/db/postgres-tls.js";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import { QirvoxSearchProvider } from "../../src/integrations/qirvox/search-provider";
import { readCatalogFilters } from "../../src/features/catalog/catalog-filters";
import type { QirvoxNative } from "../../src/integrations/qirvox/native";

const [url, snapshot, runsArg] = process.argv.slice(2);
if (!url || !snapshot)
  throw new Error("usage: <local catalogue URL> <snapshot.qvx> [runs]");
// Every host pg could take from the URL, a `host` parameter included.
if (!loopbackPostgres(new URL(url)))
  throw new Error("benchmark a local copy of the catalogue, never production");
const runs = Number(runsArg ?? 10);

const loadNative = createRequire(import.meta.url);
const native = loadNative("../../qirvox/node") as QirvoxNative;
const engine = await native.Engine.openAsync(snapshot);
const pool = new Pool({ connectionString: url, max: 4 });
const postgres = new PostgresSearchProvider(pool);
const qirvox = new QirvoxSearchProvider(
  { ready: () => engine, unavailableReason: () => "" },
  postgres,
);
const queries: string[] = JSON.parse(
  await readFile(".migration-artifacts/qirvox/queries.json", "utf8"),
);

const summary = (times: number[]) => {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (p: number) =>
    +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(
      3,
    );
  return {
    samples: sorted.length,
    p50_ms: at(0.5),
    p95_ms: at(0.95),
    p99_ms: at(0.99),
  };
};

async function measure(
  label: string,
  rounds: number,
  call: (q: string) => unknown,
) {
  for (const q of queries) await call(q);
  const times: number[] = [];
  for (let round = 0; round < rounds; round++)
    for (const q of queries) {
      const started = performance.now();
      await call(q);
      times.push(performance.now() - started);
    }
  const result = { label, ...summary(times) };
  console.log(JSON.stringify(result));
  return result;
}

const filters = (q: string) => readCatalogFilters(new URLSearchParams({ q }));
const results = [
  await measure("napi", runs, (q) => engine.search(q, { limit: 12 })),
  await measure("qirvox+hydrate (search)", runs, (q) => qirvox.search(q, 12)),
  await measure("qirvox browse (page 1)", runs, (q) =>
    qirvox.browse(filters(q)),
  ),
  await measure("postgres search", Math.max(1, Math.round(runs / 3)), (q) =>
    postgres.search(q, 12),
  ),
  await measure(
    "postgres browse (page 1)",
    Math.max(1, Math.round(runs / 3)),
    (q) => postgres.browse(filters(q)),
  ),
];
await writeFile(
  `.migration-artifacts/qirvox/full-path-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  JSON.stringify({ runs, queries: queries.length, results }, null, 2),
);
await pool.end();
engine.close();
