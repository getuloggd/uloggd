import assert from "node:assert/strict";
import test from "node:test";
import { createRedisCatalogStore } from "../../../../src/integrations/redis/redis-catalog-store.ts";
import { createPublicCatalogCache } from "../../../../src/server/cache/public-catalog-cache.ts";
import { catalogRedisFixture } from "../../../helpers/catalog-redis.mts";

test("cold batches publish every answer and replacement workers preserve freshness", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  const claims = await store.claim(["one", "two"], 1000);
  await store.write(
    claims,
    new Map([
      ["one", [1]],
      ["two", [2]],
    ]),
  );
  f.advance(500);
  const replacement = createRedisCatalogStore(f.redis, { now: f.now });
  assert.deepEqual(
    (await replacement.read(["one"], 1000)).get("one")?.value,
    [1],
  );
  assert.equal(
    (await replacement.read(["one"], 1000)).get("one")?.fetchedAt,
    100000,
  );
  assert.deepEqual(await replacement.claim(["one"], 1000), []);
});

test("fresh Redis reads run only one lookup and never open SQL", async () => {
  const f = catalogRedisFixture();
  f.data.set(
    "warm",
    JSON.stringify({ value: [1], fetchedAt: 99500, retryAt: 0, error: null }),
  );
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  assert.deepEqual((await store.read(["warm"], 1000)).get("warm")?.value, [1]);
  assert.equal(f.reads, 1);
});

test("incomplete batches publish no successful prefix", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  await assert.rejects(
    store.write(
      await store.claim(["one", "two"], 1000),
      new Map([["one", [1]]]),
    ),
    /Incomplete/,
  );
  assert.equal(f.data.size, 0);
});

test("failure cooldown preserves a complete empty answer and its timestamp", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  await store.write(await store.claim(["one"], 0), new Map([["one", []]]));
  f.advance(1000);
  await store.fail(await store.claim(["one"], 0), Error("IGDB rate limited"));
  const entry = (await store.read(["one"], 0)).get("one")!;
  assert.deepEqual(entry.value, []);
  assert.equal(entry.fetchedAt, 100000);
  assert.equal(entry.error, "rate_limited");
  assert.deepEqual(await store.claim(["one"], 0), []);
});

test("old writers and old failures cannot replace a newer complete answer", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  const old = await store.claim(["one"], 1000);
  f.advance(121000);
  await store.write(await store.claim(["one"], 1000), new Map([["one", [2]]]));
  await store.write(old, new Map([["one", [1]]]));
  await store.fail(old, Error("429"));
  const entry = (await store.read(["one"], 1000)).get("one")!;
  assert.deepEqual(entry.value, [2]);
  assert.equal(entry.error, null);
});

test("fresh publication uses answers in hand without reading storage again", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  const claims = await store.claim(["one"], 1000),
    before = f.reads;
  await store.write(claims, new Map([["one", [1]]]));
  assert.equal(f.reads, before);
});

test("background population remains bounded when scheduling is slow", async () => {
  const f = catalogRedisFixture();
  const tasks: (() => Promise<void>)[] = [];
  const store = createRedisCatalogStore(f.redis, {
    now: f.now,
    defer: (task) => {
      tasks.push(task);
    },
  });
  for (let i = 0; i < 10; i++)
    await store.write(
      await store.claim([String(i)], 1000),
      new Map([[String(i), [i]]]),
    );
  assert.equal(tasks.length, 4);
  assert.equal(f.data.size, 6);
  await Promise.all(tasks.map((task) => task()));
  assert.equal(f.data.size, 10);
});

test("rejected background scheduling still publishes the complete answer", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, {
    now: f.now,
    defer: () => {
      throw Error("no response context");
    },
  });
  await store.write(await store.claim(["one"], 1000), new Map([["one", [1]]]));
  assert.deepEqual((await store.read(["one"], 1000)).get("one")?.value, [1]);
});

test("oversized entries release only their own lease and keep older complete data", async () => {
  const f = catalogRedisFixture();
  const store = createRedisCatalogStore(f.redis, { now: f.now });
  await store.write(await store.claim(["one"], 0), new Map([["one", [1]]]));
  const claims = await store.claim(["one"], 0);
  await store.write(claims, new Map([["one", ["x".repeat(5 * 1024 * 1024)]]]));
  assert.equal(f.leases.has("one"), false);
  assert.deepEqual((await store.read(["one"], 0)).get("one")?.value, [1]);
});

test("a Redis outage preserves bounded local singleflight without a database fallback", async () => {
  let reads = 0,
    loads = 0;
  const store = createRedisCatalogStore({
    async hmGet() {
      reads++;
      throw new Error("offline");
    },
    async eval() {
      throw new Error("offline");
    },
  });
  const cache = createPublicCatalogCache({
    store,
    defer: (task) => {
      void task();
    },
  });
  const load = async (keys: string[]) => {
    loads++;
    return new Map(keys.map((key) => [key, [42]]));
  };
  const [first, second] = await Promise.all([
    cache.read(["outage"], load, { ttlMs: 60000 }),
    cache.read(["outage"], load, { ttlMs: 60000 }),
  ]);
  assert.deepEqual(first, second);
  assert.equal(loads, 1);
  const before = reads;
  await cache.read(["outage"], load, { ttlMs: 60000 });
  assert.equal(reads, before);
});

test("outage coordination and failure cooldown remain bounded", async () => {
  let time = 100000;
  const store = createRedisCatalogStore(
    {
      async hmGet() {
        throw new Error("offline");
      },
      async eval() {
        throw new Error("offline");
      },
    },
    { now: () => time },
  );
  const keys = Array.from({ length: 500 }, (_, index) => "key:" + index);
  const claims = await store.claim(keys, 60000);
  assert.equal(claims.length, 256);
  assert.equal((await store.claim(keys, 60000)).length, 0);
  await store.fail(claims, new Error("rate limit"));
  assert.equal(
    (await store.read([keys[0]])).get(keys[0])?.error,
    "rate_limited",
  );
  time += 30001;
  assert.equal((await store.claim([keys[0]], 60000)).length, 1);
  await assert.rejects(store.claim(["__bytes"], 60000), /Invalid/);
});

test("a complete upstream answer survives a Redis write outage", async () => {
  const store = createRedisCatalogStore({
    async hmGet(_key, fields) {
      return fields.map(() => null);
    },
    async eval(script, args) {
      if (script.includes("local result = {}"))
        return [args.arguments[2], args.arguments[3]];
      throw new Error("write offline");
    },
  });
  const cache = createPublicCatalogCache({
    store,
    defer: (task) => {
      void task();
    },
  });
  const answer = await cache.read(
    ["complete"],
    async () => new Map([["complete", [42]]]),
    { ttlMs: 60000 },
  );
  assert.deepEqual(answer.get("complete"), [42]);
  await assert.rejects(
    store.write([{ key: "missing", token: "token" }], new Map()),
    /Incomplete/,
  );
});

test("deferred publication does not delay complete answers and captures the original timestamp", async () => {
  let time = 100000;
  const tasks: (() => Promise<void>)[] = [];
  const writes: { arguments: string[] }[] = [];
  const store = createRedisCatalogStore(
    {
      async hmGet(_key, fields) {
        return fields.map(() => null);
      },
      async eval(script, args) {
        if (script.includes("local result = {}"))
          return [args.arguments[2], args.arguments[3]];
        writes.push(args);
        return 1;
      },
    },
    {
      now: () => time,
      defer: (task) => {
        tasks.push(task);
      },
    },
  );
  const claims = await store.claim(["deferred"], 60000);
  await store.write(claims, new Map([["deferred", [42]]]));
  assert.equal(writes.length, 0);
  assert.equal(tasks.length, 1);
  time += 10000;
  await tasks[0]();
  assert.equal(JSON.parse(writes[0].arguments[6]).fetchedAt, 100000);
});
