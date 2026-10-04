import nextEnv from "@next/env";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { CatalogService } from "../../src/features/catalog/server/catalog-service";
import { createPublicCatalogCache } from "../../src/server/cache/public-catalog-cache";
import { createRedisCatalogStore } from "../../src/integrations/redis/redis-catalog-store";
import {
  catalogRedisOptions,
  createCatalogRedisClient,
} from "../../src/integrations/redis/catalog-redis-client";

nextEnv.loadEnvConfig(process.cwd(), true);
const pool = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 1,
});
const redis = createCatalogRedisClient(catalogRedisOptions());
const namespace = "{uloggd:igdb:benchmark:" + randomUUID() + "}";
const events: { source: string; latencyMs: number; keys: number }[] = [];
const store = createRedisCatalogStore(redis, {
  namespace,
  cacheOptions: { maxBytes: 1024 * 1024, retentionMs: 60000 },
  onError: () => {
    throw Error("Benchmark Redis unavailable");
  },
});
const provider = {
  byIds: async () => {
    throw Error("Benchmark must never call IGDB");
  },
  bySlugs: async () => {
    throw Error("Benchmark must never call IGDB");
  },
};
const service = () =>
  new CatalogService(
    new PostgresCatalogRepository(pool),
    createPublicCatalogCache({
      store,
      defer: () => {},
      onRead: (event) => events.push(event),
    }),
    provider,
    (event) => events.push(event),
  );
const stats = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  return {
    samples: sorted.length,
    p50Ms: +sorted[Math.floor(sorted.length * 0.5)].toFixed(2),
    p95Ms:
      +sorted[
        Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
      ].toFixed(2),
  };
};
try {
  const ids = (
    await pool.query(
      "select id from catalog.games where detail_complete order by id limit 5",
    )
  ).rows.map((row) => Number(row.id));
  if (ids.length !== 5) throw Error("Five durable documents required");
  const cold: number[] = [],
    shared: number[] = [],
    memory: number[] = [];
  for (const id of ids) {
    const first = service();
    let start = performance.now();
    if ((await first.lookup([id], "id", true)).length !== 1)
      throw Error("Missing document");
    cold.push(performance.now() - start);
    for (let index = 0; index < 12; index++) {
      const worker = service();
      start = performance.now();
      await worker.lookup([id], "id", true);
      shared.push(performance.now() - start);
      start = performance.now();
      await worker.lookup([id], "id", true);
      memory.push(performance.now() - start);
    }
  }
  if (!events.some((event) => event.source === "redis"))
    throw Error("No shared cache hit observed");
  const info = String(
    await redis.eval("return redis.call('INFO','memory')", {
      keys: [],
      arguments: [],
    }),
  );
  const read = (key: string) =>
    Number(info.match(new RegExp("(?:^|\\n)" + key + ":(\\d+)"))?.[1] ?? 0);
  const report = {
    platform: process.platform,
    includesClientNetworkLatency: true,
    igdbRequests: 0,
    postgresCold: stats(cold),
    redisOtherWorker: stats(shared),
    memory: stats(memory),
    redisUsedBytes: read("used_memory"),
    redisPeakBytes: read("used_memory_peak"),
    redisMaxBytes: read("maxmemory"),
    observedSources: [...new Set(events.map((event) => event.source))],
  };
  await mkdir(".migration-artifacts/infrastructure-media", { recursive: true });
  await writeFile(
    ".migration-artifacts/infrastructure-media/catalog-lookups.json",
    JSON.stringify(report, null, 2),
  );
  console.info(JSON.stringify(report));
} finally {
  try {
    await redis.eval("return redis.call('DEL',unpack(KEYS))", {
      keys: [":data", ":lru", ":leases", ":lease-expiry"].map(
        (suffix) => namespace + suffix,
      ),
      arguments: [],
    });
  } finally {
    redis.close();
    await pool.end();
  }
}
