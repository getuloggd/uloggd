import { loadTestEnvironment } from "../../scripts/testing/load-test-environment";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { createClient } from "redis";
import { createRedisCatalogStore } from "../../src/integrations/redis/redis-catalog-store";
// Normally already done by the test:db preload; repeated so a file run on
// its own cannot reach production either.
loadTestEnvironment({ requireFlag: true });
config({ path: ".env.local", quiet: true });
export const hasRedis = Boolean(
  process.env.REDIS_TEST_URL || process.env.REDIS_URL,
);
export async function withRedisCatalog<T>(
  run: (fixture: {
    store: ReturnType<typeof createRedisCatalogStore>;
    replacement: () => ReturnType<typeof createRedisCatalogStore>;
    advance: (ms: number) => void;
  }) => Promise<T>,
) {
  const url = process.env.REDIS_TEST_URL || process.env.REDIS_URL;
  const client = createClient({
    url,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: false,
      ...(url?.startsWith("rediss:")
        ? {
            tls: true as const,
            ca: process.env.REDIS_CA_CERT?.replace(/\\n/g, "\n"),
          }
        : {}),
    },
    commandOptions: { timeout: 5000 },
  });
  client.on("error", () => {});
  const namespace = `{uloggd:igdb:regression:${randomUUID()}}`;
  let time = Date.now();
  const make = () =>
    createRedisCatalogStore(client, {
      namespace,
      now: () => time,
      cacheOptions: { maxBytes: 64 * 1024, maxEntries: 20, maxServerBytes: 0 },
    });
  try {
    await client.connect();
    return await run({
      store: make(),
      replacement: make,
      advance: (ms) => {
        time += ms;
      },
    });
  } finally {
    if (client.isReady)
      await client.del([
        namespace + ":data",
        namespace + ":lru",
        namespace + ":leases",
        namespace + ":lease-expiry",
      ]);
    if (client.isOpen) await client.quit();
  }
}
