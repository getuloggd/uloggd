import nextEnv from "@next/env";
import { Client, Pool } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createClient } from "redis";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { catalogRedisOptions } from "../../src/integrations/redis/catalog-redis-client";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { igdbCatalogProvider } from "../../src/features/catalog/server/persistent-catalog";
import { IGDB_CATALOG_FIELDS } from "../../src/integrations/igdb/catalog-fields";
import { fetchMultiquery } from "../../src/integrations/igdb/transport";
import { closeSharedIgdbGate } from "../../src/integrations/igdb/shared-request-gate";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
nextEnv.loadEnvConfig(process.cwd(), true);
globalThis.uloggdCatalogueCli = true;
const database = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 2,
  connectionTimeoutMillis: 10000,
});
const repository = new PostgresCatalogRepository(database);
const redisOptions = catalogRedisOptions();
const redis = createClient({
  ...redisOptions,
  socket: { ...redisOptions.socket, connectTimeout: 10000 },
  commandOptions: { timeout: 10000 },
});
redis.on("error", () => {});
const key = "{uloggd:igdb:v1}:catalog-sync";
const token = randomUUID();
let timer: NodeJS.Timeout | undefined;
let owned = true;
let imported = 0,
  batches = 0;
let stage = "connect";
const started = performance.now();
async function save(rows: CatalogDocument[]) {
  stage = "persist";
  if (!owned) throw new Error("Catalog sync lease lost");
  await repository.upsert(rows, true);
  imported += rows.length;
  batches++;
}
try {
  await redis.connect();
  if (
    Number(
      (
        await database.query(
          "select pg_database_size(current_database()) as bytes",
        )
      ).rows[0].bytes,
    ) >=
    8 * 1024 ** 3
  )
    throw new Error("Catalog storage safety reserve reached");
  stage = "lease";
  if (!(await redis.set(key, token, { NX: true, PX: 120000 })))
    throw new Error("Another catalog sync is running");
  await database.query(
    "delete from catalog.query_answers where fetched_at<extract(epoch from now()-interval '2 days')*1000",
  );
  timer = setInterval(() => {
    void redis
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('PEXPIRE',KEYS[1],120000) else return 0 end",
        { keys: [key], arguments: [token] },
      )
      .then(
        (value) => {
          if (!Number(value)) owned = false;
        },
        () => {
          owned = false;
        },
      );
  }, 30000);
  timer.unref();
  if (process.argv.includes("--backfill-entities")) {
    let cursor = 0;
    for (;;) {
      const rows = (
        await database.query<{ payload: CatalogDocument }>(
          "select payload from catalog.games where id>$1 order by id limit 100",
          [cursor],
        )
      ).rows.map((row) => row.payload);
      if (!rows.length) break;
      await save(rows);
      cursor = rows.at(-1)!.id;
    }
  } else if (process.argv.includes("--incremental")) {
    const checkpoint = (
      await database.query(
        "select * from catalog.sync_checkpoints where name='incremental'",
      )
    ).rows[0];
    const highWater =
      checkpoint && !checkpoint.completed_at
        ? Number(checkpoint.high_water)
        : Math.floor(Date.now() / 1000) - 30;
    const lower =
      checkpoint && !checkpoint.completed_at
        ? Number(checkpoint.cursor)
        : Math.max(0, Number(checkpoint?.high_water ?? highWater - 86400) - 60);
    let cursor =
      checkpoint && !checkpoint.completed_at ? Number(checkpoint.cursor_id) : 0;
    await database.query(
      "insert into catalog.sync_checkpoints(name,cursor,high_water,cursor_id,completed_at) values('incremental',$1,$2,$3,null) on conflict(name) do update set cursor=$1,high_water=$2,cursor_id=$3,completed_at=null",
      [lower, highWater, cursor],
    );
    for (;;) {
      stage = "incremental fetch";
      const rows = (
        await fetchMultiquery<CatalogDocument>([
          {
            endpoint: "games",
            body: `${IGDB_CATALOG_FIELDS} where updated_at >= ${lower} & updated_at <= ${highWater} & id > ${cursor}; sort id asc; limit 20;`,
          },
        ])
      ).flat();
      if (!rows.length) break;
      await save(rows);
      cursor = rows.at(-1)!.id;
      await database.query(
        "update catalog.sync_checkpoints set cursor_id=$1,updated_at=now() where name='incremental'",
        [cursor],
      );
    }
    await database.query(
      "update catalog.sync_checkpoints set completed_at=now(),updated_at=now() where name='incremental'",
    );
  } else {
    const main = new Client({
      ...postgresConnection(
        process.env,
        process.env.SOURCE_DATABASE_URL ? "SOURCE_DATABASE_URL" : "DIRECT_URL",
      ),
      connectionTimeoutMillis: 10000,
    });
    let ids: number[];
    try {
      await main.connect();
      const tables = (
        await main.query(
          "select table_name from information_schema.columns where table_schema='public' and column_name='igdb_id' order by table_name",
        )
      ).rows;
      const parts = tables.map(
        (row) =>
          `select igdb_id from public."${String(row.table_name).replaceAll('"', '""')}"`,
      );
      ids = parts.length
        ? (
            await main.query(
              `select distinct igdb_id from (${parts.join(" union all ")}) games where igdb_id>0 order by igdb_id`,
            )
          ).rows.map((row) => Number(row.igdb_id))
        : [];
    } finally {
      await main.end();
    }
    for (let index = 0; index < ids.length; index += 100) {
      const batch = ids.slice(index, index + 100);
      const stored = await repository.byIds(batch, true);
      const known = new Set(stored.map((row) => row.id));
      const missing = batch.filter((id) => !known.has(id));
      stage = "fetch used games";
      if (missing.length) await save(await igdbCatalogProvider.byIds(missing));
      await database.query(
        "insert into catalog.sync_checkpoints(name,cursor) values('used-games',$1) on conflict(name) do update set cursor=excluded.cursor,updated_at=now()",
        [batch.at(-1)],
      );
    }
    const now = Math.floor(Date.now() / 1000);
    const seeds = [
      `cover!=null & total_rating_count>50; sort total_rating_count desc;`,
      `cover!=null & first_release_date>=${now - 365 * 86400} & first_release_date<=${now}; sort first_release_date desc;`,
      `cover!=null & first_release_date>${now} & first_release_date<${now + 550 * 86400}; sort hypes desc;`,
    ];
    for (const seed of seeds) {
      stage = "fetch discovery IDs";
      const ids = (
        await fetchMultiquery<{ id: number }>([
          { endpoint: "games", body: `fields id; where ${seed} limit 500;` },
        ])
      )
        .flat()
        .map((row) => row.id);
      for (let index = 0; index < ids.length; index += 100) {
        const batch = ids.slice(index, index + 100);
        const known = new Set(
          (await repository.byIds(batch, true)).map((row) => row.id),
        );
        const missing = batch.filter((id) => !known.has(id));
        stage = "fetch discovery documents";
        if (missing.length)
          await save(await igdbCatalogProvider.byIds(missing));
      }
    }
    stage = "filter entities";
    const kinds = [
      "genres",
      "platforms",
      "themes",
      "game_modes",
      "player_perspectives",
      "game_engines",
      "game_types",
    ];
    for (const kind of kinds) {
      const fields =
        kind === "game_types"
          ? "id,type"
          : kind === "platforms"
            ? "id,name,abbreviation,generation,platform_family.name,platform_type.name"
            : "id,name,slug";
      const rows = (
        await fetchMultiquery<{
          id: number;
          name?: string;
          type?: string;
          slug?: string;
        }>([{ endpoint: kind, body: `fields ${fields}; limit 500;` }])
      ).flat();
      if (rows.length)
        await database.query(
          "insert into catalog.entities(kind,id,name,slug,payload) select $1,id,coalesce(name,type),slug,payload from jsonb_to_recordset($2::jsonb) as e(id integer,name text,type text,slug text,payload jsonb) on conflict(kind,id) do update set name=excluded.name,slug=excluded.slug,payload=excluded.payload,updated_at=now()",
          [kind, JSON.stringify(rows.map((row) => ({ ...row, payload: row })))],
        );
    }
    await database.query(
      "update catalog.sync_checkpoints set completed_at=now() where name='used-games'",
    );
  }
  const report = {
    imported,
    batches,
    totalMs: Math.round(performance.now() - started),
    ...(
      await database.query(
        "select count(*)::int as games,pg_database_size(current_database()) as database_bytes,pg_indexes_size('catalog.games') as index_bytes from catalog.games",
      )
    ).rows[0],
  };
  await mkdir(".migration-artifacts/infrastructure-media", { recursive: true });
  await writeFile(
    ".migration-artifacts/infrastructure-media/catalog-sync.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
} catch (error) {
  await mkdir(".migration-artifacts/infrastructure-media", { recursive: true });
  await writeFile(
    ".migration-artifacts/infrastructure-media/catalog-sync.private.log",
    stage +
      "\n" +
      (error instanceof Error ? (error.stack ?? error.message) : String(error)),
    { mode: 0o600 },
  );
  console.error(
    "Catalog sync failed; checkpoint retained for resume; inspect private diagnostics",
  );
  process.exitCode = 1;
} finally {
  closeSharedIgdbGate();
  if (timer) clearInterval(timer);
  if (redis.isReady)
    await redis
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",
        { keys: [key], arguments: [token] },
      )
      .catch(() => {});
  if (redis.isOpen) redis.destroy();
  await database.end();
  await globalThis.uloggdCatalogPool?.end();
  globalThis.uloggdCatalogRedis?.close();
}
