import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createClient, RESP_TYPES } from "redis";
import type { RedisBytes } from "../../src/integrations/redis/redis-client.ts";
import { createRedisShareImageStore } from "../../src/integrations/redis/redis-share-image-store.ts";
import { createShareImageCache } from "../../src/server/cache/share-image-cache.ts";

/**
 * The share images' Lua budget against a real Redis. Production's instance
 * runs `noeviction`, so this script is what keeps the cards from filling it;
 * the unit tests hold the cache to the store's contract with a stand-in, and
 * these hold the script to that contract.
 *
 * Only `REDIS_TEST_URL`, never `REDIS_URL` and never `.env.local`: the cards
 * are written and evicted here, and the run must not be able to reach the
 * instance the site uses. Skipped when it is not set (`.env.test.local`
 * leaves it empty); a throwaway Redis on 127.0.0.1 is enough.
 */
const url = process.env.REDIS_TEST_URL;
const skip = !url && "REDIS_TEST_URL is not set";

/**
 * The shared client's byte commands (redis-client.ts), over a plain client:
 * that module is server-only, and its own byte handling has a unit test.
 * Every answer of the script is kept, to read -1 and -2 as they came.
 */
function bytesOver(client: ReturnType<typeof createClient>) {
  const answers: unknown[] = [];
  const redis: RedisBytes = {
    getBytes: (key) =>
      client
        .withTypeMapping({ [RESP_TYPES.BLOB_STRING]: Buffer })
        .get(key) as Promise<Buffer | null>,
    async setBytes(key, value, ttlSeconds) {
      await client.set(key, value, {
        expiration: { type: "EX", value: ttlSeconds },
      });
    },
    async setIfAbsent(key, value, ttlMs) {
      const reply = await client.set(key, value, {
        condition: "NX",
        expiration: { type: "PX", value: ttlMs },
      });
      return reply === "OK";
    },
    async eval(script, keys, args) {
      const answer = await client.eval(script, { keys, arguments: args });
      answers.push(answer);
      return answer;
    },
  };
  return { redis, answers };
}

async function withRedis(
  run: (fixture: {
    client: ReturnType<typeof createClient>;
    namespace: string;
    redis: RedisBytes;
    answers: unknown[];
  }) => Promise<void>,
) {
  const client = createClient({
    url,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
    commandOptions: { timeout: 2000 },
  });
  client.on("error", () => {});
  const namespace = `{uloggd:og:test:${randomUUID()}}`;
  try {
    await client.connect();
    await run({ client, namespace, ...bytesOver(client) });
  } finally {
    if (client.isReady)
      for await (const keys of client.scanIterator({
        MATCH: `${namespace}*`,
        COUNT: 100,
      }))
        if (keys.length) await client.del(keys);
    if (client.isOpen) await client.quit();
  }
}

const card = (length: number, fill: number) => Buffer.alloc(length, fill);

async function counted(client: ReturnType<typeof createClient>, ns: string) {
  return Number(await client.hGet(`${ns}:sizes`, "__bytes"));
}

test(
  "bytes round trip, and the soonest to expire makes room under the byte budget",
  { skip },
  () =>
    withRedis(async ({ client, namespace, redis, answers }) => {
      const charge = (member: string, length: number) =>
        length + `${namespace}:card:`.length + member.length + 512;
      const store = createRedisShareImageStore(redis, {
        namespace,
        maxBytes: 4 * 1024,
        maxServerBytes: 0,
        now: () => 1_790_000_000_000,
      });
      // Every byte value, invalid UTF-8 included, comes back as written.
      const every = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
      assert.equal(await store.write("bytes", every, 60_000), true);
      assert.deepEqual(await store.read("bytes"), every);
      assert.equal(await store.write("bytes", card(1000, 1), 60_000), true);

      // Two cards fill most of the 4 KiB; the third needs room, and the one
      // that would expire soonest goes, whatever order they were written in.
      assert.equal(await store.write("soon", card(1000, 2), 30_000), true);
      assert.equal(await store.write("late", card(1000, 3), 90_000), true);
      assert.equal(
        await store.read("soon"),
        null,
        "the soonest to expire went",
      );
      assert.deepEqual(await store.read("bytes"), card(1000, 1));
      assert.deepEqual(await store.read("late"), card(1000, 3));
      assert.equal(
        await counted(client, namespace),
        charge("bytes", 1000) + charge("late", 1000),
        "the counter is the sum of what remains",
      );
      assert.deepEqual(
        await client.zRange(`${namespace}:index`, 0, -1),
        ["bytes", "late"],
        "the index holds what remains, by expiry",
      );
      assert.equal(answers.at(-1), await counted(client, namespace));

      // Written again, a card gives its old charge back first.
      const before = await counted(client, namespace);
      assert.equal(await store.write("late", card(1000, 4), 90_000), true);
      assert.equal(await counted(client, namespace), before);
      assert.deepEqual(await store.read("late"), card(1000, 4));
      assert.equal(await store.write("late", card(200, 5), 90_000), true);
      assert.equal(
        await counted(client, namespace),
        charge("bytes", 1000) + charge("late", 200),
        "a smaller rewrite lowers the count",
      );
    }),
);

test(
  "a card larger than the whole budget is refused (-1) and evicts nothing",
  { skip },
  () =>
    withRedis(async ({ client, namespace, redis, answers }) => {
      const store = createRedisShareImageStore(redis, {
        namespace,
        maxBytes: 4 * 1024,
        maxServerBytes: 0,
      });
      assert.equal(await store.write("kept", card(1000, 1), 60_000), true);
      const before = await counted(client, namespace);
      assert.equal(await store.write("huge", card(5000, 9), 60_000), false);
      assert.equal(answers.at(-1), -1);
      assert.equal(await store.read("huge"), null);
      assert.deepEqual(await store.read("kept"), card(1000, 1));
      assert.equal(await counted(client, namespace), before);
    }),
);

test(
  "past the instance's memory line nothing is added (-2), and expired charges still go",
  { skip },
  () =>
    withRedis(async ({ client, namespace, redis, answers }) => {
      const open = createRedisShareImageStore(redis, {
        namespace,
        maxServerBytes: 0,
      });
      assert.equal(await open.write("brief", card(100, 1), 100), true);
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(await open.read("brief"), null, "Redis expired it");
      // Any Redis uses more than a kilobyte: the line is always crossed.
      const full = createRedisShareImageStore(redis, {
        namespace,
        maxServerBytes: 1024,
      });
      assert.equal(await full.write("refused", card(10, 2), 60_000), false);
      assert.equal(answers.at(-1), -2);
      assert.equal(await full.read("refused"), null);
      // The refusal still forgot the expired card's charge, and with nothing
      // left to count the bookkeeping is deleted, not left behind at zero.
      assert.equal(await client.exists(`${namespace}:index`), 0);
      assert.equal(await client.exists(`${namespace}:sizes`), 0);
    }),
);

test(
  "expired charges are forgotten, the entry cap holds, and the bookkeeping expires",
  { skip },
  () =>
    withRedis(async ({ client, namespace, redis }) => {
      const store = createRedisShareImageStore(redis, {
        namespace,
        maxEntries: 3,
        maxServerBytes: 0,
        retentionMs: 60_000,
      });
      const charge = (member: string, length: number) =>
        length + `${namespace}:card:`.length + member.length + 512;
      assert.equal(await store.write("gone", card(100, 1), 100), true);
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(await store.write("next", card(100, 2), 60_000), true);
      assert.equal(
        await counted(client, namespace),
        charge("next", 100),
        "the expired card's charge is forgotten on the next write",
      );
      for (const member of ["a", "b", "c", "d"])
        assert.equal(await store.write(member, card(10, 3), 120_000), true);
      assert.equal(await client.zCard(`${namespace}:index`), 3);
      assert.equal(
        await store.read("next"),
        null,
        "the soonest to expire made room",
      );
      for (const key of [`${namespace}:index`, `${namespace}:sizes`]) {
        const ttl = await client.pTTL(key);
        assert.ok(ttl > 0 && ttl <= 60_000, `${key} expires (${ttl} ms)`);
      }
      // A lone bookkeeping key is reset rather than trusted.
      await client.del(`${namespace}:sizes`);
      assert.equal(await store.write("e", card(10, 4), 120_000), true);
      assert.equal(await counted(client, namespace), charge("e", 10));
      assert.equal(await client.zCard(`${namespace}:index`), 1);
    }),
);

test("the lease is taken once and released only by its holder", { skip }, () =>
  withRedis(async ({ redis, namespace }) => {
    const store = createRedisShareImageStore(redis, { namespace });
    assert.equal(await store.claim("card", "one", 1000), true);
    assert.equal(await store.claim("card", "two", 1000), false);
    await store.release("card", "two");
    assert.equal(await store.claim("card", "three", 1000), false);
    await store.release("card", "one");
    assert.equal(await store.claim("card", "four", 200), true);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await store.claim("card", "five", 1000), true, "it lapses");
    await assert.rejects(store.read("not a member"));
  }),
);

test("two workers asking at once draw the card once", { skip }, () =>
  withRedis(async ({ redis, namespace }) => {
    let renders = 0;
    const render = async () => {
      renders++;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { bytes: Buffer.from("\xff\xd8\xffcard", "latin1"), brief: false };
    };
    // Two caches over two stores: what two workers or two replicas hold.
    const worker = () =>
      createShareImageCache({
        store: createRedisShareImageStore(redis, { namespace }),
        pollMs: 25,
      });
    const [a, b] = await Promise.all([
      worker().get("game:en:celeste", 3600, render),
      worker().get("game:en:celeste", 3600, render),
    ]);
    assert.equal(renders, 1);
    assert.deepEqual(a, b);
    assert.deepEqual(
      await worker().get("game:en:celeste", 3600, render),
      a,
      "a third finds it stored",
    );
    assert.equal(renders, 1);
  }),
);
