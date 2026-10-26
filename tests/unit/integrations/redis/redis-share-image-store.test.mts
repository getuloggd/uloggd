import assert from "node:assert/strict";
import test from "node:test";
import { createRedisShareImageStore } from "@/integrations/redis/redis-share-image-store.ts";
import { CARD_DESIGN } from "@/server/seo/card-design.ts";

/**
 * The share images' Redis store: what it asks Redis for. The script's
 * behaviour (the budget, soonest-to-expire eviction, the memory guard, the
 * lease release) was run against a real Redis 8.0.5 when it was written; the
 * cache's own tests hold the cache to that contract. These hold the store's
 * side: every key in the namespace's slot, the budget passed on every write,
 * and a refusal reported as one.
 */
function fakeRedis(answer: unknown = 1234) {
  const calls: {
    op: string;
    keys?: string[];
    args?: (string | Buffer)[];
    key?: string;
    ttl?: number;
  }[] = [];
  return {
    calls,
    redis: {
      async getBytes(key: string) {
        calls.push({ op: "get", key });
        return null;
      },
      async setBytes() {
        throw new Error("the store writes through its script only");
      },
      async setIfAbsent(key: string, _value: string, ttl: number) {
        calls.push({ op: "lease", key, ttl });
        return true;
      },
      async eval(_script: string, keys: string[], args: (string | Buffer)[]) {
        calls.push({ op: "eval", keys, args });
        return answer;
      },
    },
  };
}

test("every key shares the namespace's hash slot", async () => {
  const { redis, calls } = fakeRedis();
  const store = createRedisShareImageStore(redis, { now: () => 1000 });
  await store.read("game:pt-BR:celeste");
  await store.write("game:pt-BR:celeste", Buffer.from([1, 2]), 43_200_000);
  await store.claim("game:pt-BR:celeste", "token", 10_000);
  await store.release("game:pt-BR:celeste", "token");
  const keys = calls.flatMap(
    (call) => call.keys ?? (call.key ? [call.key] : []),
  );
  // The namespace is the design's version (card-design.ts), a bare `v<n>`
  // inside the braces that make it one hash slot: a brace or a colon in it
  // would split the slot or the key's parts.
  assert.match(CARD_DESIGN, /^v\d+$/);
  const namespace = `{uloggd:og:${CARD_DESIGN}}`;
  for (const key of keys) assert.ok(key.startsWith(`${namespace}:`), key);
  assert.deepEqual(keys, [
    `${namespace}:card:game:pt-BR:celeste`,
    `${namespace}:index`,
    `${namespace}:sizes`,
    `${namespace}:lease:game:pt-BR:celeste`,
    `${namespace}:lease:game:pt-BR:celeste`,
  ]);
});

test("every write carries the budget: 32 MiB, 4096 cards, Redis's 432 MiB line", async () => {
  const { redis, calls } = fakeRedis();
  const store = createRedisShareImageStore(redis, { now: () => 5_000 });
  const image = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x80]);
  assert.equal(await store.write("site:en:home", image, 86_400_000.4), true);
  const [, , value, now, ttl, maxBytes, maxEntries, maxServer, retention] =
    calls[0].args!;
  assert.deepEqual(calls[0].args![0], `{uloggd:og:${CARD_DESIGN}}:card:`);
  assert.deepEqual(calls[0].args![1], "site:en:home");
  assert.deepEqual(value, image, "the bytes, not a string of them");
  assert.equal(now, "5000");
  assert.equal(ttl, "86400001");
  assert.equal(maxBytes, String(32 * 1024 * 1024));
  assert.equal(maxEntries, "4096");
  assert.equal(maxServer, String(432 * 1024 * 1024));
  assert.ok(Number(retention) > 24 * 3600 * 1000, "outlives the longest card");
});

test("a write the script refused is reported as refused", async () => {
  for (const [answer, stored] of [
    [-1, false],
    [-2, false],
    [0, true],
    [99, true],
  ] as const) {
    const { redis } = fakeRedis(answer);
    const store = createRedisShareImageStore(redis);
    assert.equal(
      await store.write("site:en:home", Buffer.from([1]), 1000),
      stored,
    );
  }
});

test("a key is plain ASCII of bounded length, or refused", async () => {
  const { redis } = fakeRedis();
  const store = createRedisShareImageStore(redis);
  for (const member of ["", "bad key", "x".repeat(161), "a\nb", "名前"])
    await assert.rejects(store.read(member), /Invalid share image key/);
});
