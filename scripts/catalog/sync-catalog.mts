/**
 * The catalog job runner. Bundled for production as catalog-sync.mjs and
 * started by the launcher (src/server/runtime/catalog-worker.js).
 *
 *   --worker              what the launcher runs every few minutes: drain the
 *                         webhook inbox, then whatever periodic job is due
 *   --reconcile           games and companies changed upstream since last pass
 *   --inbox               drain the IGDB webhook inbox
 *   --community           rebuild uloggd community stats and project them
 *   --relevance-rebuild   recompute every game's relevance tier and score from its row
 *   --backfill-local      bring stored documents to the current field policy,
 *                         locally, without asking IGDB
 *   --embeds-sync         load the provider catalogue into the embed registry
 *   --embeds-verify       check each embed still answers
 *   --layout-media        release layout images nobody placed in a week
 *                         (main database; the worker runs it once a day)
 *
 * One runner per catalog database at a time (a Redis lease). Writes only
 * counts to stdout; failures write the stack to a private file.
 */
import nextEnv from "@next/env";
import { Client, Pool } from "pg";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createClient } from "redis";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { catalogRedisOptions } from "../../src/integrations/redis/catalog-redis-client";
import { createRedisCatalogCache } from "../../src/integrations/redis/redis-catalog-cache";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import {
  IGDB_COMPANY_CATALOG_FIELDS,
  IGDB_GAME_CATALOG_FIELDS,
} from "../../src/integrations/igdb/catalog-field-policy";
import {
  igdbFetch,
  igdbRequestStats,
} from "../../src/integrations/igdb/transport";
import { closeSharedIgdbGate } from "../../src/integrations/igdb/shared-request-gate";
import { documentCacheKeys } from "../../src/features/catalog/server/catalog-service";
import { drainInbox } from "../../src/features/catalog/sync/webhook-inbox";
import { reconcile } from "../../src/features/catalog/sync/reconcile";
import { rebuildCommunitySignals } from "../../src/features/catalog/sync/community-signals";
import {
  syncEmbeds,
  verifyEmbeds,
  type ProviderEmbed,
} from "../../src/features/catalog/sync/embeds";
import {
  fetchCompaniesByIds,
  fetchGamesByIds,
} from "../../src/features/catalog/sync/igdb-documents";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
import { releaseStaleLayoutMedia } from "../../src/server/media/layout-media-release";

nextEnv.loadEnvConfig(process.cwd(), true);
globalThis.uloggdCatalogueCli = true;
const flag = (name: string) => process.argv.includes(`--${name}`);
const option = (name: string) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];
const worker = flag("worker") || flag("incremental");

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
const redisOptions = catalogRedisOptions();
const redis = createClient({
  ...redisOptions,
  socket: { ...redisOptions.socket, connectTimeout: 10000 },
  commandOptions: { timeout: 10000 },
});
redis.on("error", () => {});
const cache = createRedisCatalogCache({
  hmGet: (key, fields) => redis.hmGet(key, fields),
  eval: (script, options) => redis.eval(script, options),
});
const invalidate = async (keys: string[]) => {
  if (!keys.length || !redis.isReady) return;
  // Targeted: exactly the documents that changed. Never a flush.
  for (let index = 0; index < keys.length; index += 200)
    await cache.remove(keys.slice(index, index + 200)).catch(() => {});
};
const target = (() => {
  const url = new URL(
    postgresConnection(process.env, "CATALOG_DATABASE_URL").connectionString,
  );
  return createHash("sha256")
    .update(url.host + url.pathname)
    .digest("hex")
    .slice(0, 16);
})();
const lease = `{uloggd:igdb:v1}:catalog-jobs:${target}`;
const token = randomUUID();
let renew: NodeJS.Timeout | undefined;
const report: Record<string, unknown> = {};
let stage = "connect";

async function due(name: string, everyMs: number) {
  const { rows } = await database.query<{ completed_at: Date | null }>(
    "select completed_at from catalog.sync_checkpoints where name=$1",
    [name],
  );
  const last = rows[0]?.completed_at?.getTime() ?? 0;
  return Date.now() - last >= everyMs;
}

async function markJob(name: string, detail: Record<string, unknown>) {
  await database.query(
    `insert into catalog.sync_checkpoints(name,status,completed_at,detail,updated_at)
     values($1,'completed',now(),$2::jsonb,now())
     on conflict(name) do update set status='completed',completed_at=now(),detail=$2::jsonb,updated_at=now()`,
    [name, JSON.stringify(detail)],
  );
}

async function runInbox() {
  stage = "inbox";
  const totals = {
    claimed: 0,
    processed: 0,
    failed: 0,
    fetched: 0,
    tombstoned: 0,
  };
  for (let round = 0; round < 50; round++) {
    const result = await drainInbox({
      db: database,
      repository,
      fetchGames: fetchGamesByIds,
      fetchCompanies: fetchCompaniesByIds,
      invalidate,
      gameKeys: documentCacheKeys,
    });
    for (const key of Object.keys(totals) as (keyof typeof totals)[])
      totals[key] += result[key];
    if (!result.claimed) break;
  }
  report.inbox = totals;
}

async function runReconcile() {
  stage = "reconcile";
  const games = await reconcile({
    db: database,
    name: "reconcile:games",
    initialLookbackSeconds: 2 * 86400,
    fetch: (lower, upper, after, limit) =>
      igdbFetch<CatalogDocument>(
        "games",
        `${IGDB_GAME_CATALOG_FIELDS} where updated_at >= ${lower} & updated_at <= ${upper} & id > ${after}; sort id asc; limit ${limit};`,
      ),
    write: (rows) => repository.upsert(rows as CatalogDocument[], true),
    afterWrite: (rows) =>
      invalidate(
        (rows as CatalogDocument[]).flatMap((row) => documentCacheKeys(row)),
      ),
  });
  const companies = await reconcile({
    db: database,
    name: "reconcile:companies",
    initialLookbackSeconds: 2 * 86400,
    fetch: (lower, upper, after, limit) =>
      igdbFetch<{ id: number }>(
        "companies",
        `${IGDB_COMPANY_CATALOG_FIELDS} where updated_at >= ${lower} & updated_at <= ${upper} & id > ${after}; sort id asc; limit ${limit};`,
      ),
    write: (rows) =>
      repository.upsertCompanies(rows as Record<string, unknown>[]),
  });
  report.reconcile = { games, companies };
}

async function runCommunity() {
  stage = "community";
  const main = new Client({
    // The live main database. SOURCE_DATABASE_URL is the offline migration
    // source and must never be read as the community.
    ...postgresConnection(
      process.env,
      process.env.DIRECT_URL ? "DIRECT_URL" : "DATABASE_URL",
    ),
    connectionTimeoutMillis: 10000,
  });
  main.on("error", () => console.warn("[community] connection lost"));
  await main.connect();
  try {
    report.community = await rebuildCommunitySignals(main, database);
    await markJob("job:community", report.community as Record<string, unknown>);
  } finally {
    await main.end();
  }
}

async function runRelevanceRebuild() {
  stage = "relevance";
  let cursor = 0;
  let changed = 0;
  for (;;) {
    const { rows } = await database.query<{ last: string | null; n: number }>(
      `with batch as (select id from catalog.games where id > $1 order by id limit 5000),
       updated as (
         update catalog.games g set catalog_relevance_tier = catalog.game_relevance_tier(g),
           catalog_relevance_score = catalog.game_relevance_score(g), updated_at = now()
         from batch b
         where g.id = b.id and (g.catalog_relevance_tier is distinct from catalog.game_relevance_tier(g)
           or g.catalog_relevance_score is distinct from catalog.game_relevance_score(g))
         returning 1
       )
       select (select max(id) from batch)::text as last, (select count(*) from updated)::int as n`,
      [cursor],
    );
    if (!rows[0]?.last) break;
    cursor = Number(rows[0].last);
    changed += rows[0].n;
  }
  await database.query("analyze catalog.games");
  report.relevance = { changed };
}

async function runBackfillLocal() {
  stage = "backfill";
  let cursor = 0;
  let written = 0;
  let read = 0;
  for (;;) {
    const { rows } = await database.query<{ payload: CatalogDocument }>(
      "select payload from catalog.games where id > $1 and field_policy_version < 3 order by id limit 1000",
      [cursor],
    );
    if (!rows.length) break;
    read += rows.length;
    const result = await repository.upsert(
      rows.map((row) => row.payload),
      true,
    );
    written += result.written;
    cursor = rows.at(-1)!.payload.id;
  }
  report.backfill = { read, written };
}

async function runEmbedsSync() {
  stage = "embeds-sync";
  const file =
    option("file") ?? "src/integrations/spawnd/data/spawnd-games.json";
  const parsed = JSON.parse(await readFile(file, "utf8")) as {
    games: ProviderEmbed[];
  };
  report.embedsSync = await syncEmbeds(database, parsed.games);
  await markJob(
    "job:embeds-sync",
    report.embedsSync as Record<string, unknown>,
  );
}

async function runEmbedsVerify() {
  stage = "embeds-verify";
  report.embedsVerify = await verifyEmbeds(database);
  await markJob(
    "job:embeds-verify",
    report.embedsVerify as Record<string, unknown>,
  );
}

async function runLayoutMediaRelease() {
  stage = "layout-media";
  // The main database, as the community rebuild opens it, but as the backend
  // role: the release function is granted to uloggd_backend only. Once-only
  // across replicas by the lease taken below; safe to repeat anyway, a second
  // run finds nothing older than a week left to release.
  const main = new Client({
    ...postgresConnection(
      process.env,
      process.env.DIRECT_URL ? "DIRECT_URL" : "DATABASE_URL",
    ),
    connectionTimeoutMillis: 10000,
  });
  main.on("error", () => console.warn("[layout-media] connection lost"));
  await main.connect();
  try {
    await main.query(
      "set role uloggd_backend; set time zone 'UTC'; set statement_timeout='60s'; set lock_timeout='8s'",
    );
    const released = await releaseStaleLayoutMedia(main);
    report.layoutMedia = { released };
    await markJob("job:layout-media", { released });
  } finally {
    await main.end();
  }
}

try {
  await redis.connect().catch(() => {});
  // Every replica's launcher starts this worker. Without the lease there is
  // no telling who else is running, so a worker skips its turn rather than
  // run reconcile and the community rebuild beside N copies of itself; the
  // next turn, five minutes on, tries again. A hand-run job (--flags, no
  // --worker) keeps running without Redis, as before.
  if (worker && !redis.isReady) {
    console.log(
      JSON.stringify({ skipped: "no lease: the catalog Redis is unavailable" }),
    );
    process.exit(0);
  }
  if (redis.isReady) {
    if (!(await redis.set(lease, token, { NX: true, PX: 15 * 60_000 }))) {
      console.log(
        JSON.stringify({ skipped: "another catalog job is running" }),
      );
      process.exit(0);
    }
    renew = setInterval(() => {
      void redis
        .eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('PEXPIRE',KEYS[1],900000) else return 0 end",
          { keys: [lease], arguments: [token] },
        )
        .catch(() => {});
    }, 60_000);
    renew.unref();
  }
  // First and on its own: it reads only the main database, so a catalogue
  // job that fails below (IGDB down, a reconcile error) must not keep stale
  // layout images from ever being released, and a failure here must not
  // stop the catalogue jobs either.
  if (
    flag("layout-media") ||
    (worker && (await due("job:layout-media", 24 * 3600_000)))
  )
    await runLayoutMediaRelease().catch((error: unknown) => {
      report.layoutMedia = { failed: true };
      console.warn(
        `[layout-media] release failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  if (worker || flag("inbox")) await runInbox();
  if (
    flag("reconcile") ||
    (worker && (await due("reconcile:games", 15 * 60_000)))
  )
    await runReconcile();
  if (
    flag("community") ||
    (worker && (await due("job:community", 15 * 60_000)))
  )
    await runCommunity();
  if (flag("relevance-rebuild")) await runRelevanceRebuild();
  if (flag("backfill-local")) await runBackfillLocal();
  if (
    flag("embeds-sync") ||
    (worker && (await due("job:embeds-sync", 6 * 3600_000)))
  )
    await runEmbedsSync();
  if (
    flag("embeds-verify") ||
    (worker && (await due("job:embeds-verify", 6 * 3600_000)))
  )
    await runEmbedsVerify();
  report.igdb = { ...igdbRequestStats };
  console.log(JSON.stringify(report));
} catch (error) {
  await mkdir(".migration-artifacts/catalog", { recursive: true }).catch(
    () => {},
  );
  await writeFile(
    ".migration-artifacts/catalog/catalog-jobs.private.log",
    stage +
      "\n" +
      (error instanceof Error ? (error.stack ?? error.message) : String(error)),
    { mode: 0o600 },
  ).catch(() => {});
  console.error(
    `Catalog job failed at ${stage}; checkpoints are kept for resume`,
  );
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
  await globalThis.uloggdCatalogPool?.end();
  globalThis.uloggdCatalogRedis?.close();
}
