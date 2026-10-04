import nextEnv from "@next/env";
import { Pool } from "pg";
import { mkdir, writeFile } from "node:fs/promises";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
nextEnv.loadEnvConfig(process.cwd(), true);
const pool = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 1,
  connectionTimeoutMillis: 10000,
});
const percentile = (values: number[], percent: number) =>
  values.toSorted((a, b) => a - b)[
    Math.min(values.length - 1, Math.floor(values.length * percent))
  ];
try {
  const search = new PostgresSearchProvider(pool);
  const samples = [];
  for (const query of [
    "pokemon",
    "pokémon",
    "witchr",
    "final fantasi",
    "zelda breath",
  ]) {
    const times: number[] = [];
    let count = 0;
    for (let index = 0; index < 12; index++) {
      const start = performance.now();
      const rows = await search.search(query);
      times.push(performance.now() - start);
      count = rows.length;
    }
    const execution: number[] = [];
    const measured = new PostgresSearchProvider(pool, async (sql, values) => {
      const plan = (
        await pool.query("explain (analyze,buffers,format json) " + sql, values)
      ).rows[0]["QUERY PLAN"][0];
      execution.push(plan["Execution Time"]);
    });
    for (let index = 0; index < 5; index++) await measured.search(query);
    samples.push({
      query,
      count,
      p50Ms: Math.round(percentile(times, 0.5)),
      p95Ms: Math.round(percentile(times, 0.95)),
      serverSqlP50Ms: +percentile(execution, 0.5).toFixed(2),
      serverSqlP95Ms: +percentile(execution, 0.95).toFixed(2),
    });
  }
  const sizes = (
    await pool.query(
      "select pg_database_size(current_database()) as database_bytes,pg_indexes_size('catalog.games') as index_bytes,count(*)::int as games from catalog.games",
    )
  ).rows[0];
  const report = {
    executionPlatform: process.platform,
    includesClientNetworkLatency: true,
    ...sizes,
    samples,
  };
  await mkdir(".migration-artifacts/infrastructure-media", { recursive: true });
  await writeFile(
    ".migration-artifacts/infrastructure-media/catalog-benchmark.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
} finally {
  await pool.end();
}
