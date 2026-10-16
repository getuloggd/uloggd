/**
 * npm run catalog:bootstrap [-- --only=games,companies] [--batch=500] [--rows=N]
 *
 * Copies every row of the IGDB endpoints uloggd uses into the catalog
 * database, under the field policy (src/integrations/igdb/catalog-field-policy).
 * Resumable: each endpoint keeps its own checkpoint ("bootstrap:games"), which
 * moves only after a batch is committed. Idempotent: a second run rewrites
 * nothing that did not change. Stops before the 8 GiB operational ceiling.
 *
 * Writes a JSON-lines metrics file under .migration-artifacts/catalog and
 * prints the final report. Never prints a credential, token or row.
 */
import nextEnv from "@next/env";
import { Pool } from "pg";
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { createClient } from "redis";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { catalogRedisOptions } from "../../src/integrations/redis/catalog-redis-client";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { PostgresCheckpoints } from "../../src/features/catalog/sync/postgres-checkpoints";
import { runKeysetSync } from "../../src/features/catalog/sync/keyset-sync";
import {
  IGDB_COMPANY_CATALOG_FIELDS,
  IGDB_ENTITY_FIELDS,
  IGDB_EVENT_FIELDS,
  IGDB_GAME_CATALOG_FIELDS,
  IGDB_TIME_TO_BEAT_FIELDS,
} from "../../src/integrations/igdb/catalog-field-policy";
import {
  igdbCount,
  igdbFetch,
  igdbRequestStats,
} from "../../src/integrations/igdb/transport";
import { closeSharedIgdbGate } from "../../src/integrations/igdb/shared-request-gate";

nextEnv.loadEnvConfig(process.cwd(), true);
globalThis.uloggdCatalogueCli = true;

const MAX_BYTES = 8 * 1024 ** 3;
const argument = (name: string) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];
const only = argument("only")?.split(",") ?? null;
const batchSize = Math.max(25, Math.min(500, Number(argument("batch")) || 500));
const stopAfterRows = Number(argument("rows")) || undefined;
const want = (phase: string) => !only || only.includes(phase);

const database = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 2,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
  keepAlive: true,
});
// A remote server may drop an idle connection. The pool replaces it; without
// a listener Node would end the process and print the client, TLS key
// included. Only a short line, never the error object.
database.on("error", () => console.warn("[catalog] idle connection lost"));
const repository = new PostgresCatalogRepository(database);
const checkpoints = new PostgresCheckpoints(database);
const started = Date.now();
const runId = new Date().toISOString().replace(/[:.]/g, "-");
const metricsFile = `.migration-artifacts/catalog/bootstrap-${runId}.jsonl`;
await mkdir(".migration-artifacts/catalog", { recursive: true });

const databaseBytes = async () =>
  Number(
    (
      await database.query<{ bytes: string }>(
        "select pg_database_size(current_database()) as bytes",
      )
    ).rows[0].bytes,
  );

async function sizes() {
  const { rows } = await database.query(
    `select pg_database_size(current_database())::bigint as database_bytes,
      sum(pg_relation_size(c.oid)) filter (where c.relkind='r')::bigint as table_bytes,
      sum(pg_indexes_size(c.oid)) filter (where c.relkind='r')::bigint as index_bytes,
      sum(coalesce(pg_total_relation_size(nullif(c.reltoastrelid,0)),0)) filter (where c.relkind='r')::bigint as toast_bytes,
      pg_total_relation_size('catalog.games')::bigint as games_bytes,
      pg_total_relation_size('catalog.companies')::bigint as companies_bytes,
      pg_total_relation_size('catalog.entities')::bigint as entities_bytes,
      pg_total_relation_size('catalog.objects')::bigint as objects_bytes,
      (select count(*) from catalog.games)::int as games,
      (select count(*) from catalog.companies)::int as companies,
      (select count(*) from catalog.objects)::int as objects,
      (select count(*) from catalog.entities)::int as entities
     from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog'`,
  );
  return Object.fromEntries(
    Object.entries(rows[0]).map(([key, value]) => [key, Number(value)]),
  );
}

async function record(event: Record<string, unknown>) {
  const line = {
    at: new Date().toISOString(),
    ...event,
    igdbRequests: igdbRequestStats.requests,
    igdb429: igdbRequestStats.refused,
    igdbRetries: igdbRequestStats.retries,
  };
  await appendFile(metricsFile, JSON.stringify(line) + "\n");
  console.log(JSON.stringify(line));
}

// One bootstrap per catalog database at a time, across machines. The lease is
// keyed by the database, so a local rehearsal does not block production.
const target = (() => {
  const url = new URL(
    postgresConnection(process.env, "CATALOG_DATABASE_URL").connectionString,
  );
  return createHash("sha256")
    .update(url.host + url.pathname)
    .digest("hex")
    .slice(0, 16);
})();
const redisOptions = catalogRedisOptions();
const redis = createClient({
  ...redisOptions,
  socket: { ...redisOptions.socket, connectTimeout: 10000 },
  commandOptions: { timeout: 10000 },
});
redis.on("error", () => {});
const lease = `{uloggd:igdb:v1}:catalog-bootstrap:${target}`;
const token = randomUUID();
let renew: NodeJS.Timeout | undefined;

type Phase = {
  name: string;
  endpoint: string;
  fields: string;
  startAfter?: number;
  write: (rows: Record<string, unknown>[]) => Promise<unknown>;
};

const phases: Phase[] = [
  ...Object.entries(IGDB_ENTITY_FIELDS).map(([kind, fields]) => ({
    name: `bootstrap:${kind}`,
    endpoint: kind,
    fields,
    startAfter: kind === "game_types" ? -1 : 0,
    write: (rows: Record<string, unknown>[]) =>
      repository.upsertEntities(kind, rows),
  })),
  {
    name: "bootstrap:companies",
    endpoint: "companies",
    fields: IGDB_COMPANY_CATALOG_FIELDS,
    write: (rows) => repository.upsertCompanies(rows),
  },
  {
    name: "bootstrap:games",
    endpoint: "games",
    fields: IGDB_GAME_CATALOG_FIELDS,
    write: (rows) =>
      repository.upsert(
        rows as unknown as Parameters<typeof repository.upsert>[0],
      ),
  },
  {
    name: "bootstrap:events",
    endpoint: "events",
    fields: IGDB_EVENT_FIELDS,
    write: (rows) => repository.upsertEvents(rows),
  },
  {
    name: "bootstrap:game_time_to_beats",
    endpoint: "game_time_to_beats",
    fields: IGDB_TIME_TO_BEAT_FIELDS,
    write: (rows) => repository.upsertDurations(rows),
  },
];

const local: Record<string, string> = {
  companies: "select count(*)::int as n from catalog.companies",
  games:
    "select count(*)::int as n from catalog.games where field_policy_version>0",
  events: "select count(*)::int as n from catalog.objects where kind='events'",
  game_time_to_beats:
    "select count(*)::int as n from catalog.external_game_durations where source='igdb'",
};
const localCount = async (endpoint: string) =>
  Number(
    (
      await database.query<{ n: number }>(
        local[endpoint] ??
          "select count(*)::int as n from catalog.entities where kind=$1",
        local[endpoint] ? [] : [endpoint],
      )
    ).rows[0].n,
  );

const report: Record<string, unknown> = { runId, phases: [] as unknown[] };
try {
  await redis.connect();
  if (!(await redis.set(lease, token, { NX: true, PX: 120000 })))
    throw new Error("Another catalog bootstrap is running for this database");
  renew = setInterval(() => {
    void redis
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('PEXPIRE',KEYS[1],120000) else return 0 end",
        { keys: [lease], arguments: [token] },
      )
      .catch(() => {});
  }, 30000);
  renew.unref();
  await record({ event: "start", ...(await sizes()) });
  for (const phase of phases.filter((one) =>
    want(one.name.replace("bootstrap:", "")),
  )) {
    const remote = await igdbCount(phase.endpoint);
    const phaseStarted = Date.now();
    const result = await runKeysetSync({
      name: phase.name,
      fetch: (after, limit) =>
        igdbFetch<{ id: number }>(
          phase.endpoint,
          `${phase.fields} where id > ${after}; sort id asc; limit ${limit};`,
        ),
      write: (rows) => phase.write(rows as Record<string, unknown>[]),
      checkpoints,
      databaseBytes,
      maxBytes: MAX_BYTES,
      remaining: async () =>
        Math.max(0, remote - (await localCount(phase.endpoint))),
      batchSize,
      stopAfterRows,
      startAfter: phase.startAfter,
      snapshotEvery: [
        25_000, 50_000, 100_000, 150_000, 200_000, 250_000, 300_000, 350_000,
        400_000,
      ],
      onSnapshot: async (snapshot) =>
        record({ event: "snapshot", ...snapshot, ...(await sizes()) }),
    });
    const stored = await localCount(phase.endpoint);
    const p50 = (values: number[]) =>
      values.length
        ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
        : 0;
    const p95 = (values: number[]) =>
      values.length
        ? [...values].sort((a, b) => a - b)[
            Math.min(values.length - 1, Math.floor(values.length * 0.95))
          ]
        : 0;
    const summary = {
      phase: phase.name,
      status: result.status,
      remote,
      local: stored,
      difference: remote - stored,
      fetched: result.recordsProcessed,
      batches: result.batches,
      durationMs: Date.now() - phaseStarted,
      fetchP50Ms: p50(result.fetchMs),
      fetchP95Ms: p95(result.fetchMs),
      writeP50Ms: p50(result.writeMs),
      writeP95Ms: p95(result.writeMs),
    };
    (report.phases as unknown[]).push(summary);
    await record({ event: "phase", ...summary });
    if (result.status !== "completed") break;
  }
  await database.query(
    "analyze catalog.games; analyze catalog.companies; analyze catalog.entities; analyze catalog.objects; analyze catalog.external_game_durations",
  );
  // Field policy 4 writes each game's links in the same walk (catalog
  // 0007); without fresh statistics the host lookups plan badly until
  // autovacuum gets to the table.
  if (
    (
      await database.query(
        "select to_regclass('catalog.game_websites') is not null as present",
      )
    ).rows[0].present
  )
    await database.query("analyze catalog.game_websites");
  const finalSizes = await sizes();
  const tiers = (
    await database.query(
      "select catalog_relevance_tier as tier,count(*)::int as games from catalog.games group by 1 order by 1",
    )
  ).rows;
  Object.assign(report, {
    durationMs: Date.now() - started,
    igdbRequests: igdbRequestStats.requests,
    igdb429: igdbRequestStats.refused,
    igdbRetries: igdbRequestStats.retries,
    sizes: finalSizes,
    remainingBytesUntilCutoff: MAX_BYTES - finalSizes.database_bytes,
    tiers,
  });
  await record({ event: "final", ...report });
  await writeFile(
    `.migration-artifacts/catalog/bootstrap-${runId}.report.json`,
    JSON.stringify(report, null, 2),
  );
} catch (error) {
  await record({
    event: "error",
    // Only the message: driver errors can carry a query, never a secret, but
    // a row could carry user-facing text that does not belong in a log.
    message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
  }).catch(() => {});
  console.error("Catalog bootstrap stopped; checkpoints are kept for resume");
  process.exitCode = 1;
} finally {
  if (renew) clearInterval(renew);
  if (redis.isReady)
    await redis
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",
        { keys: [lease], arguments: [token] },
      )
      .catch(() => {});
  if (redis.isOpen) redis.destroy();
  closeSharedIgdbGate();
  await database.end();
}
