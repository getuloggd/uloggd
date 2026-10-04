import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { createRedisCatalogCache } from "@/integrations/redis/redis-catalog-cache.ts";
test("large complete IGDB batches round-trip through compressed Redis entries", async () => {
  const stored = new Map<string, string>();
  const redis = createRedisCatalogCache({
    hmGet: async (_key, fields) => fields.map((k) => stored.get(k) ?? null),
    eval: async (_script, { arguments: args }) => {
      for (let i = 5; i < args.length; i += 2) stored.set(args[i], args[i + 1]);
      return 0;
    },
  });
  const value = Array.from({ length: 500 }, (_, id) => ({
    id,
    name: `Game ${id}`,
    summary: "Public catalogue description. ".repeat(50),
    screenshots: Array.from({ length: 5 }, (_, i) => ({
      image_id: `game-${id}-${i}`,
    })),
  }));
  const entry = { value, fetchedAt: Date.now(), retryAt: 0, error: null };
  assert.ok(Buffer.byteLength(JSON.stringify(entry)) > 256 * 1024);
  await redis.put(new Map([["query:large", entry]]));
  assert.ok(Buffer.byteLength(stored.get("query:large")!) < 256 * 1024);
  assert.deepEqual(
    (await redis.read(["query:large"])).get("query:large"),
    entry,
  );
});
test("poorly compressible catalogue answers are retained above the old 256 KiB limit", async () => {
  const stored = new Map<string, string>();
  const redis = createRedisCatalogCache({
    hmGet: async (_key, fields) => fields.map((k) => stored.get(k) ?? null),
    eval: async (_script, { arguments: args }) => {
      for (let i = 5; i < args.length; i += 2) stored.set(args[i], args[i + 1]);
      return 0;
    },
  });
  const entry = {
    value: [{ summary: randomBytes(384 * 1024).toString("base64") }],
    fetchedAt: Date.now(),
    retryAt: 0,
    error: null,
  };
  await redis.put(new Map([["query:large", entry]]));
  assert.ok(Buffer.byteLength(stored.get("query:large")!) > 256 * 1024);
  assert.deepEqual(
    (await redis.read(["query:large"])).get("query:large"),
    entry,
  );
});

test("a lookup writes nothing and runs no script", async () => {
  const calls: string[] = [];
  const stored = new Map<string, string>([
    [
      "q",
      JSON.stringify({
        value: [1],
        fetchedAt: Date.now(),
        retryAt: 0,
        error: null,
      }),
    ],
  ]);
  const redis = createRedisCatalogCache({
    hmGet: async (_key, fields) => {
      calls.push("hmGet");
      return fields.map((k) => stored.get(k) ?? null);
    },
    eval: async () => {
      calls.push("eval");
      return 0;
    },
  });
  assert.deepEqual((await redis.read(["q", "missing"])).get("q")?.value, [1]);
  assert.deepEqual(calls, ["hmGet"]);
});

test("an answer past retention is a miss, not a served stale copy", async () => {
  const old = Date.now() - 8 * 24 * 60 * 60 * 1000;
  const redis = createRedisCatalogCache({
    hmGet: async (_key, fields) =>
      fields.map(() =>
        JSON.stringify({ value: [1], fetchedAt: old, retryAt: 0, error: null }),
      ),
    eval: async () => 0,
  });
  assert.equal((await redis.read(["q"])).size, 0);
});

test("population is cut into short scripts and checks memory on a timer", async () => {
  const scripts: string[][] = [];
  let clock = 1_000_000;
  const redis = createRedisCatalogCache(
    {
      hmGet: async (_key, fields) => fields.map(() => null),
      eval: async (_script, { arguments: args }) => {
        scripts.push(args);
        return 0;
      },
    },
    { now: () => clock },
  );
  const many = new Map(
    Array.from({ length: 150 }, (_, index) => [
      "k" + index,
      { value: [index], fetchedAt: clock, retryAt: 0, error: null },
    ]),
  );
  await redis.put(many);
  // Three scripts of at most 64 entries rather than one of 150.
  assert.equal(scripts.length, 3);
  assert.ok(scripts.every((args) => (args.length - 5) / 2 <= 64));
  // Every script carries the ceiling. Redis shares and times the INFO sample.
  assert.notEqual(scripts[0][4], "0");
  assert.equal(scripts[1][4], scripts[0][4]);
  assert.equal(scripts[2][4], scripts[0][4]);
  clock += 31_000;
  await redis.put(
    new Map([
      ["late", { value: [1], fetchedAt: clock, retryAt: 0, error: null }],
    ]),
  );
  assert.notEqual(scripts[3][4], "0");
});
