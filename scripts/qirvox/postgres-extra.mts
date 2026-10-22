/**
 * npm run qirvox:bench:postgres -- postgresql://user@127.0.0.1:5549/qirvox_bench
 *
 * What `catalog:benchmark` does not measure for today's PostgreSQL search,
 * so it can stand beside Qirvox's numbers: throughput with 16 searches in
 * flight, the cost of updating one game (its aliases, which every search
 * index covers), and the time to rebuild the search indexes. Local
 * benchmark database only (refuses any other host); every row it changes is
 * restored.
 */
import { Pool } from "pg";
import { loopbackPostgres } from "../../src/server/db/postgres-tls.js";
import { readFile, writeFile } from "node:fs/promises";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";

const url = process.argv[2] ?? process.env.QIRVOX_BENCH_DATABASE_URL;
if (!url) throw new Error("pass the local benchmark database URL");
// Every host pg could take from the URL, a `host` parameter included.
if (!loopbackPostgres(new URL(url)))
  throw new Error("the benchmark database must be on this machine");

const pool = new Pool({ connectionString: url, max: 16 });
const search = new PostgresSearchProvider(pool);
const queries: string[] = JSON.parse(
  await readFile(".migration-artifacts/qirvox/queries.json", "utf8"),
);
const pct = (sorted: number[], p: number) =>
  +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(
    3,
  );

// Throughput: 16 in flight, every corpus query several times.
for (const q of queries) await search.search(q, 12);
const total = queries.length * 6;
let next = 0;
let started = performance.now();
await Promise.all(
  Array.from({ length: 16 }, async () => {
    while (next < total)
      await search.search(queries[next++ % queries.length], 12);
  }),
);
const throughput = +(total / ((performance.now() - started) / 1000)).toFixed(1);

// Updates: a game's aliases changed and committed, then restored.
const { rows: sample } = await pool.query<{ id: string; aliases: string[] }>(
  "select id::text, aliases from catalog.games where deleted_at is null order by id limit 200 offset 1000",
);
const times: number[] = [];
for (const row of sample) {
  started = performance.now();
  await pool.query(
    "update catalog.games set aliases = aliases || $2::text, aliases_folded = aliases_folded || catalog.fold($2::text), search_text = search_text || ' ' || catalog.fold($2::text) where id = $1",
    [row.id, "qirvox update check"],
  );
  times.push(performance.now() - started);
}
for (const row of sample)
  await pool.query(
    "update catalog.games set aliases = $2, aliases_folded = array(select catalog.fold(a) from unnest($2::text[]) a), search_text = replace(search_text, ' qirvox update check', '') where id = $1",
    [row.id, row.aliases],
  );
times.sort((a, b) => a - b);

// Rebuilding the indexes search reads (what a full Qirvox build stands for).
const searchIndexes = [
  "games_search_trgm",
  "games_search_fts",
  "games_name_prefix",
  "games_name_compact",
  "games_name_sequence",
  "games_aliases",
  "games_alias_keys",
];
started = performance.now();
for (const name of searchIndexes)
  await pool.query(`reindex index catalog.${name}`);
const reindexMs = +(performance.now() - started).toFixed(0);
const { rows: sizes } = await pool.query<{ bytes: string }>(
  "select sum(pg_relation_size(('catalog.' || n)::regclass))::text as bytes from unnest($1::text[]) n",
  [searchIndexes],
);

const report = {
  at: new Date().toISOString(),
  throughput_qps_16_in_flight: throughput,
  update_one_game_p50_ms: pct(times, 0.5),
  update_one_game_p99_ms: pct(times, 0.99),
  search_indexes: searchIndexes,
  search_indexes_mb: +(Number(sizes[0].bytes) / 1048576).toFixed(1),
  reindex_search_indexes_ms: reindexMs,
};
console.log(JSON.stringify(report, null, 2));
await writeFile(
  `.migration-artifacts/qirvox/postgres-extra-${report.at.replace(/[:.]/g, "-")}.json`,
  JSON.stringify(report, null, 2),
);
await pool.end();
