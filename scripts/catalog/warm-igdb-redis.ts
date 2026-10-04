import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { config } from "dotenv";
import { Pool } from "pg";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { mapCatalogQueries } from "@/server/cache/catalog-concurrency";
import type { CatalogEntry } from "@/server/cache/public-catalog-cache";
import { createRedisCatalogCache } from "@/integrations/redis/redis-catalog-cache";
config({ path: ".env.local", quiet: true });

/** Copy complete public answers only, preserving timestamps and never calling IGDB. */
async function main() {
  if (!process.env.REDIS_URL) throw new Error("Redis is not configured");
  const { createCatalogRedisClient, catalogRedisOptions } =
    await import("@/integrations/redis/catalog-redis-client");
  const redis = createCatalogRedisClient(
    { ...catalogRedisOptions(), commandOptions: { timeout: 10000 } },
    { readDeadlineMs: 5000, writeDeadlineMs: 10000, cooldownMs: 1000 },
  );
  const pool = new Pool({
    ...postgresConnection(process.env, "DIRECT_URL"),
    max: 1,
    connectionTimeoutMillis: 10000,
    statement_timeout: 20000,
  });
  try {
    const start = performance.now();
    const cache = createRedisCatalogCache(redis);
    const digest = (value: unknown[]) =>
      createHash("sha256")
        .update(
          JSON.stringify(value, (_key, item) =>
            item && typeof item === "object" && !Array.isArray(item)
              ? Object.fromEntries(
                  Object.entries(item).sort(([left], [right]) =>
                    left.localeCompare(right),
                  ),
                )
              : item,
          ),
        )
        .digest("hex");
    let cursor = "",
      completeAnswers = 0,
      verifiedAnswers = 0,
      batches = 0;
    for (;;) {
      const { rows } = await pool.query<{
        cache_key: string;
        data: unknown[];
        fetched_at: Date;
      }>(
        `select cache_key,data,fetched_at from private.igdb_catalog_cache
          where data is not null and fetched_at > now()-interval '7 days' and cache_key>$1
          order by cache_key limit 64`,
        [cursor],
      );
      if (!rows.length) break;
      const saved = new Map<string, CatalogEntry>(
        rows.map((row) => [
          row.cache_key,
          {
            value: row.data,
            fetchedAt: row.fetched_at.getTime(),
            retryAt: 0,
            error: null,
          },
        ]),
      );
      await cache.put(saved);
      const verified = await cache.read(rows.map((row) => row.cache_key));
      await mapCatalogQueries(rows, async (row) => {
        const entry =
          verified.get(row.cache_key) ??
          (await cache.read([row.cache_key])).get(row.cache_key);
        if (!entry?.value || entry.fetchedAt < row.fetched_at.getTime())
          throw new Error("Redis catalogue hydration verification failed");
        // A concurrent refresh may have a newer complete answer. Exact timestamps must match content.
        if (
          entry.fetchedAt === row.fetched_at.getTime() &&
          digest(entry.value) !== digest(row.data)
        )
          throw new Error("Redis catalogue content verification failed");
        verifiedAnswers++;
      });
      completeAnswers += rows.length;
      batches++;
      if (batches % 32 === 0)
        console.log(
          JSON.stringify({
            completeAnswers,
            verifiedAnswers,
            batches,
            upstreamRequests: 0,
          }),
        );
      cursor = rows[rows.length - 1].cache_key;
    }
    const manifest = {
      capturedAt: new Date().toISOString(),
      completeAnswers,
      verifiedAnswers,
      batches,
      upstreamRequests: 0,
      preservedFreshness: true,
      elapsedMs: Math.round(performance.now() - start),
    };
    await mkdir(".migration-artifacts", { recursive: true });
    await writeFile(
      ".migration-artifacts/redis-hydration.manifest.json",
      JSON.stringify(manifest, null, 2),
    );
    console.log(JSON.stringify(manifest));
  } finally {
    redis.close();
    await pool.end();
  }
}
main().catch((error: unknown) => {
  const safeReason =
    error instanceof Error && error.message.startsWith("Redis catalogue")
      ? error.message
      : "connection_or_command_failed";
  console.error(safeReason);
  console.error(
    "Redis catalogue hydration failed. Check database, Redis and trusted certificate settings.",
  );
  process.exitCode = 1;
});
