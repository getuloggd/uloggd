import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { createClient } from "redis";
import { createRedisCatalogStore } from "../../src/integrations/redis/redis-catalog-store.ts";
import { createPublicCatalogCache } from "../../src/server/cache/public-catalog-cache.ts";

config({ path: ".env.local", quiet: true });

test(
  "Redis alone coordinates catalogue refreshes, late writers, retry cooldown and worker replacement",
  { skip: !process.env.REDIS_URL && !process.env.REDIS_TEST_URL },
  async () => {
    const url = process.env.REDIS_TEST_URL || process.env.REDIS_URL;
    const client = createClient({
      url,
      socket: {
        connectTimeout: 2000,
        reconnectStrategy: false,
        ...(url?.startsWith("rediss:")
          ? {
              tls: true as const,
              ca: process.env.REDIS_CA_CERT?.replace(/\\n/g, "\n"),
            }
          : {}),
      },
      commandOptions: { timeout: 2000 },
    });
    client.on("error", () => {});
    const namespace = `{uloggd:igdb:store-test:${randomUUID()}}`;
    let time = Date.now();
    const options = {
      namespace,
      now: () => time,
      cacheOptions: { maxBytes: 64 * 1024, maxEntries: 20, maxServerBytes: 0 },
    };
    const first = createRedisCatalogStore(client, options),
      second = createRedisCatalogStore(client, options);
    try {
      await client.connect();
      let loads = 0;
      const load = async (keys: string[]) => {
        loads++;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return new Map(keys.map((key) => [key, [{ id: 42 }]]));
      };
      const make = (store: typeof first) =>
        createPublicCatalogCache({
          store,
          defer: (task) => {
            void task();
          },
        });
      const answers = await Promise.all([
        make(first).read(["shared"], load, { ttlMs: 60000 }),
        make(second).read(["shared"], load, { ttlMs: 60000 }),
      ]);
      assert.equal(loads, 1);
      assert.deepEqual(answers[0], answers[1]);
      const replacement = createRedisCatalogStore(client, options);
      assert.deepEqual(
        (await replacement.read(["shared"], 60000)).get("shared")?.value,
        [{ id: 42 }],
      );
      assert.equal((await replacement.claim(["shared"], 60000)).length, 0);

      const oldClaim = await first.claim(["late"], 60000);
      assert.equal(oldClaim.length, 1);
      time += 121000;
      const newClaim = await second.claim(["late"], 60000);
      assert.equal(newClaim.length, 1);
      await second.write(newClaim, new Map([["late", [2]]]));
      await first.write(oldClaim, new Map([["late", [1]]]));
      await first.fail(oldClaim, new Error("rate limited"));
      assert.deepEqual(
        (await replacement.read(["late"], 60000)).get("late")?.value,
        [2],
      );
      assert.equal(
        (await first.read(["late"], 60000)).get("late")?.error,
        null,
      );
      await assert.rejects(
        first.write(await first.claim(["incomplete"], 60000), new Map()),
        /Incomplete/,
      );

      const failed = await first.claim(["retry"], 60000);
      await first.fail(failed, new Error("IGDB is rate limited right now"));
      const retry = (await second.read(["retry"], 60000)).get("retry")!;
      assert.equal(retry.error, "rate_limited");
      assert.equal(retry.retryAt, time + 30000);
      assert.equal((await second.claim(["retry"], 60000)).length, 0);
      time += 30001;
      assert.equal((await second.claim(["retry"], 60000)).length, 1);
      assert.ok(
        Number(await client.hGet(namespace + ":data", "__bytes")) <= 64 * 1024,
      );
      const corrupt = await first.claim(["corrupt"], 60000);
      await first.write(corrupt, new Map([["corrupt", [42]]]));
      await client.hSet(
        namespace + ":data",
        "corrupt",
        '{"fetchedAt":' +
          time +
          ',"retryAt":0,"compressed":"not-a-gzip","rawBytes":100}',
      );
      assert.equal(
        (await replacement.read(["corrupt"], 60000)).has("corrupt"),
        false,
      );
      assert.equal((await replacement.claim(["corrupt"], 60000)).length, 1);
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
  },
);

test(
  "real Redis shares allocation pressure across workers and releases rejected claims",
  { skip: !process.env.REDIS_URL && !process.env.REDIS_TEST_URL },
  async () => {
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
    const namespace = `{uloggd:igdb:pressure-test:${randomUUID()}}`;
    const now = Date.now();
    const make = () =>
      createRedisCatalogStore(client, {
        namespace,
        now: () => now,
        cacheOptions: {
          maxBytes: 64 * 1024,
          maxEntries: 20,
          maxServerBytes: 432 * 1024 * 1024,
        },
      });
    try {
      await client.connect();
      const first = make(),
        second = make();
      await first.write(
        await first.claim(["initial"], 60000),
        new Map([["initial", [42]]]),
      );
      const guard = JSON.parse(
        (await client.hGet(namespace + ":data", "__memory"))!,
      );
      assert.ok(guard.used > 0);
      assert.ok(guard.growth > 0);
      assert.equal(guard.limit, 432 * 1024 * 1024);
      const claim = await second.claim(["rejected"], 60000);
      await client.hSet(
        namespace + ":data",
        "__memory",
        JSON.stringify({
          used: guard.limit - 1,
          growth: 0,
          limit: guard.limit,
          checkedAt: now,
        }),
      );
      await second.write(claim, new Map([["rejected", [43]]]));
      assert.equal(
        (await first.read(["rejected"], 60000)).has("rejected"),
        false,
      );
      assert.equal(await client.hGet(namespace + ":leases", "rejected"), null);
      assert.deepEqual(
        (await first.read(["initial"], 60000)).get("initial")?.value,
        [42],
      );
      await client.hSet(
        namespace + ":data",
        "__memory",
        JSON.stringify({
          used: guard.limit,
          growth: 0,
          limit: guard.limit,
          checkedAt: now,
        }),
      );
      await first.write(
        await first.claim(["over-limit"], 60000),
        new Map([["over-limit", [44]]]),
      );
      assert.equal(
        (await second.read(["initial", "over-limit"], 60000)).size,
        0,
      );
      assert.equal(
        await client.hGet(namespace + ":leases", "over-limit"),
        null,
      );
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
  },
);
