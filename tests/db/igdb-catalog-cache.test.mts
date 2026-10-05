import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { withRedisCatalog, hasRedis } from "../helpers/real-redis.mts";
import { createPublicCatalogCache } from "@/server/cache/public-catalog-cache.ts";

test("the browser cannot access the Redis catalog or fall back to SQL", async () => {
  const runtime = await readFile(
    "src/features/catalog/server/catalog-runtime.ts",
    "utf8",
  );
  assert.match(runtime, /createRedisCatalogStore/);
  assert.doesNotMatch(runtime, /apiPool|igdb_catalog_cache|createCatalogStore/);
  const client = await readFile(
    "src/integrations/redis/catalog-redis-client.ts",
    "utf8",
  );
  assert.match(client, /import "server-only"/);
  assert.doesNotMatch(client, /NEXT_PUBLIC_REDIS/);
});

test(
  "Redis leases deduplicate separate workers and survive process replacement",
  { skip: !hasRedis },
  async () =>
    withRedisCatalog(async (f) => {
      let upstream = 0;
      const load = async () => {
        upstream++;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return new Map([["game", [{ id: 42 }]]]);
      };
      const make = () =>
        createPublicCatalogCache({
          store: f.replacement(),
          defer: () => {
            throw Error("unexpected stale read");
          },
        });
      const [a, b] = await Promise.all([
        make().read(["game"], load, { ttlMs: 60000 }),
        make().read(["game"], load, { ttlMs: 60000 }),
      ]);
      assert.deepEqual(a, b);
      assert.equal(upstream, 1);
      const timestamp = (await f.store.read(["game"], 60000)).get(
        "game",
      )!.fetchedAt;
      await make().read(["game"], load, { ttlMs: 60000 });
      assert.equal(upstream, 1);
      assert.equal(
        (await f.replacement().read(["game"], 60000)).get("game")!.fetchedAt,
        timestamp,
      );
    }),
);

test(
  "expired Redis owners cannot overwrite a newer answer or its failure cooldown",
  { skip: !hasRedis },
  async () =>
    withRedisCatalog(async (f) => {
      const old = await f.store.claim(["game"], 1000);
      f.advance(121000);
      await f.store.write(
        await f.store.claim(["game"], 1000),
        new Map([["game", ["new"]]]),
      );
      await f.store.write(old, new Map([["game", ["old"]]]));
      await f.store.fail(old, Error("rate limited"));
      const entry = (await f.store.read(["game"], 60000)).get("game")!;
      assert.deepEqual(entry.value, ["new"]);
      assert.equal(entry.error, null);
      assert.deepEqual(await f.store.claim(["game"], 60000), []);
    }),
);

test(
  "failed refreshes preserve the complete answer and timestamp in Redis",
  { skip: !hasRedis },
  async () =>
    withRedisCatalog(async (f) => {
      await f.store.write(
        await f.store.claim(["game"], 0),
        new Map([["game", []]]),
      );
      const original = (await f.store.read(["game"], 0)).get("game")!;
      await f.store.fail(
        await f.store.claim(["game"], 0),
        Error("IGDB request failed (429)"),
      );
      const failed = (await f.store.read(["game"], 0)).get("game")!;
      assert.deepEqual(failed.value, []);
      assert.equal(failed.fetchedAt, original.fetchedAt);
      assert.equal(failed.error, "rate_limited");
      assert.ok(failed.retryAt > Date.now() + 25000);
      assert.deepEqual(await f.store.claim(["game"], 0), []);
    }),
);
