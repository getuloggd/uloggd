import assert from "node:assert/strict";
import test from "node:test";
import {
  createShareImageCache,
  packShareImage,
  unpackShareImage,
  type ShareImageStore,
} from "@/server/cache/share-image-cache.ts";

/**
 * The share images' cache: Redis first, one render across the fleet, and
 * nothing kept in the process but the renders still running.
 *
 * The store below has the Redis store's contract (redis-share-image-store.ts):
 * bytes with an expiry, a lease that only its holder releases, and a byte
 * budget that drops the soonest to expire to make room and refuses what can
 * never fit. The Lua that does this in Redis is held to it against a real
 * Redis in tests/db/redis-share-image-store.test.mts; these hold the cache to
 * how it uses that contract.
 */
function memoryStore({
  maxBytes = Infinity,
  clock = { now: 0 },
}: { maxBytes?: number; clock?: { now: number } } = {}) {
  const images = new Map<string, { value: Buffer; until: number }>();
  const leases = new Map<string, { token: string; until: number }>();
  const writes: { member: string; ttlMs: number; brief: boolean }[] = [];
  const live = () => {
    for (const [member, image] of images)
      if (image.until <= clock.now) images.delete(member);
  };
  const store: ShareImageStore & { fail?: boolean } = {
    async read(member) {
      if (store.fail) throw new Error("Redis unavailable");
      live();
      return images.get(member)?.value ?? null;
    },
    async write(member, value, ttlMs) {
      if (store.fail) throw new Error("Redis unavailable");
      live();
      writes.push({ member, ttlMs, brief: value[0] === 1 });
      if (value.length > maxBytes) return false;
      images.delete(member);
      let used = [...images.values()].reduce(
        (sum, i) => sum + i.value.length,
        0,
      );
      while (used + value.length > maxBytes) {
        const [soonest] = [...images.entries()].sort(
          (a, b) => a[1].until - b[1].until,
        )[0];
        used -= images.get(soonest)!.value.length;
        images.delete(soonest);
      }
      images.set(member, { value, until: clock.now + ttlMs });
      return true;
    },
    async claim(member, token, ttlMs) {
      if (store.fail) throw new Error("Redis unavailable");
      const held = leases.get(member);
      if (held && held.until > clock.now) return false;
      leases.set(member, { token, until: clock.now + ttlMs });
      return true;
    },
    async release(member, token) {
      if (leases.get(member)?.token === token) leases.delete(member);
    },
  };
  return { store, images, leases, writes, clock };
}

const jpeg = (text: string) => Buffer.from(`\xff\xd8\xff${text}`, "latin1");

function counting(bytes = jpeg("card"), brief = false) {
  const render = async () => {
    render.calls++;
    return { bytes, brief };
  };
  render.calls = 0;
  return render;
}

test("a stored card is served without rendering", async () => {
  const { store, images } = memoryStore();
  images.set("game:pt-BR:celeste", {
    value: packShareImage({ bytes: jpeg("stored"), brief: false }),
    until: Infinity,
  });
  const cache = createShareImageCache({ store });
  const render = counting();
  const image = await cache.get("game:pt-BR:celeste", 3600, render);
  assert.deepEqual(image, { bytes: jpeg("stored"), brief: false });
  assert.equal(render.calls, 0);
});

test("a miss renders once under the lease, stores for the kind's time and releases", async () => {
  const { store, writes, leases } = memoryStore();
  const cache = createShareImageCache({ store });
  const render = counting();
  const image = await cache.get("profile:en:ana", 3600, render);
  assert.deepEqual(image.bytes, jpeg("card"));
  assert.equal(render.calls, 1);
  assert.deepEqual(writes, [
    { member: "profile:en:ana", ttlMs: 3_600_000, brief: false },
  ]);
  assert.equal(leases.size, 0, "the lease was released");
  // The next request is a hit.
  await cache.get("profile:en:ana", 3600, render);
  assert.equal(render.calls, 1);
});

test("concurrent requests in one process share one render", async () => {
  const { store } = memoryStore();
  const cache = createShareImageCache({ store });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let calls = 0;
  const render = async () => {
    calls++;
    await gate;
    return { bytes: jpeg("once"), brief: false };
  };
  const all = Promise.all(
    Array.from({ length: 5 }, () => cache.get("site:es:home", 86400, render)),
  );
  release();
  const images = await all;
  assert.equal(calls, 1);
  for (const image of images) assert.deepEqual(image.bytes, jpeg("once"));
});

test("another worker's lease is waited on, and its card served", async () => {
  const { store, leases, images, clock } = memoryStore();
  leases.set("list:pt-BR:AbCdEfGhJk", { token: "elsewhere", until: 10_000 });
  let polls = 0;
  const cache = createShareImageCache({
    store,
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms;
      // The other worker finishes after the third look.
      if (++polls === 3)
        images.set("list:pt-BR:AbCdEfGhJk", {
          value: packShareImage({ bytes: jpeg("theirs"), brief: false }),
          until: Infinity,
        });
    },
  });
  const render = counting();
  const image = await cache.get("list:pt-BR:AbCdEfGhJk", 10800, render);
  assert.deepEqual(image.bytes, jpeg("theirs"));
  assert.equal(render.calls, 0, "nobody drew it twice");
  assert.equal(leases.get("list:pt-BR:AbCdEfGhJk")?.token, "elsewhere");
});

test("a lease whose card never comes is outwaited, and the card drawn here", async () => {
  const { store, leases, clock } = memoryStore();
  leases.set("game:en:hades", { token: "stuck", until: 60_000 });
  const cache = createShareImageCache({
    store,
    waitMs: 1_000,
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms;
    },
  });
  const render = counting();
  const image = await cache.get("game:en:hades", 43200, render);
  assert.deepEqual(image.bytes, jpeg("card"));
  assert.equal(render.calls, 1);
  assert.ok(clock.now >= 1_000, "it waited first");
  // The other holder's lease is not this worker's to release.
  assert.equal(leases.get("game:en:hades")?.token, "stuck");
});

test("a holder that vanished leaves its lease to the next worker", async () => {
  const { store, leases, clock } = memoryStore();
  leases.set("shot:en:Xy23456789", { token: "gone", until: 250 });
  const cache = createShareImageCache({
    store,
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms;
    },
  });
  const render = counting();
  await cache.get("shot:en:Xy23456789", 21600, render);
  assert.equal(render.calls, 1);
  assert.ok(clock.now < 1_000, "drawn as soon as the lease lapsed");
  assert.equal(leases.size, 0, "and its own lease released");
});

test("a failed render is not stored, and the next request tries again", async () => {
  const { store, writes, leases } = memoryStore();
  const cache = createShareImageCache({ store });
  await assert.rejects(
    cache.get("review:pt-BR:Ab23456789", 21600, async () => {
      throw new Error("IGDB request failed (429)");
    }),
  );
  assert.deepEqual(writes, []);
  assert.equal(leases.size, 0, "the lease does not outlive the failure");
  const render = counting();
  await cache.get("review:pt-BR:Ab23456789", 21600, render);
  assert.equal(render.calls, 1);
});

test("a fallback or a card missing a picture is kept a minute, not hours", async () => {
  const { store, writes, clock } = memoryStore();
  const cache = createShareImageCache({ store, now: () => clock.now });
  const render = counting(jpeg("plain"), true);
  await cache.get("profile:pt-BR:ghost", 3600, render);
  assert.deepEqual(writes, [
    { member: "profile:pt-BR:ghost", ttlMs: 60_000, brief: true },
  ]);
  clock.now = 61_000;
  await cache.get("profile:pt-BR:ghost", 3600, render);
  assert.equal(render.calls, 2, "drawn again once its minute is over");
});

test("a card that arrives late replaces the fallback that stood in for it", async () => {
  const { store, images } = memoryStore();
  const cache = createShareImageCache({ store });
  let finish!: (image: { bytes: Buffer; brief: boolean }) => void;
  const later = new Promise<{ bytes: Buffer; brief: boolean } | null>(
    (resolve) => (finish = resolve),
  );
  const first = await cache.get("list:en:Zz23456789", 10800, async () => ({
    bytes: jpeg("plain"),
    brief: true,
    later,
  }));
  assert.deepEqual(first, { bytes: jpeg("plain"), brief: true });
  finish({ bytes: jpeg("real"), brief: false });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(unpackShareImage(images.get("list:en:Zz23456789")!.value), {
    bytes: jpeg("real"),
    brief: false,
  });
});

test("the byte budget drops the soonest to expire, which is then drawn again", async () => {
  const card = jpeg("x".repeat(100));
  const { store, images, clock } = memoryStore({ maxBytes: 250 });
  const cache = createShareImageCache({ store, now: () => clock.now });
  await cache.get("profile:en:a", 3600, counting(card));
  await cache.get("game:en:b", 43200, counting(card));
  // A third card does not fit beside both: the profile (an hour) goes, the
  // game (twelve hours) stays.
  await cache.get("site:en:home", 86400, counting(card));
  assert.deepEqual([...images.keys()].sort(), ["game:en:b", "site:en:home"]);
  const again = counting(card);
  await cache.get("profile:en:a", 3600, again);
  assert.equal(again.calls, 1);
});

test("a card larger than the whole budget is served and not kept", async () => {
  const { store, images } = memoryStore({ maxBytes: 50 });
  const cache = createShareImageCache({ store });
  const render = counting(jpeg("y".repeat(200)));
  const image = await cache.get("year:en:ana:2026", 3600, render);
  assert.equal(image.bytes.length, 203);
  assert.equal(images.size, 0);
});

test("with Redis failing every request still gets its card", async () => {
  const { store } = memoryStore();
  store.fail = true;
  const warnings: string[] = [];
  const cache = createShareImageCache({
    store,
    warn: (line) => warnings.push(line),
  });
  const render = counting();
  const image = await cache.get("game:en:celeste", 43200, render);
  assert.deepEqual(image.bytes, jpeg("card"));
  await cache.get("game:en:celeste", 43200, render);
  assert.equal(render.calls, 2, "nothing kept in the process instead");
  assert.equal(warnings.length, 1, "one line a minute, not one per request");
});

test("without a store at all, renders still in flight are shared", async () => {
  const cache = createShareImageCache({ store: null });
  const render = counting();
  await Promise.all([
    cache.get("site:en:home", 86400, render),
    cache.get("site:en:home", 86400, render),
  ]);
  assert.equal(render.calls, 1);
  await cache.get("site:en:home", 86400, render);
  assert.equal(render.calls, 2, "and nothing is kept once they finish");
});

test("the stored value is one flags byte and the image", () => {
  const packed = packShareImage({ bytes: jpeg("a"), brief: true });
  assert.equal(packed[0], 1);
  assert.deepEqual(unpackShareImage(packed), { bytes: jpeg("a"), brief: true });
  assert.equal(unpackShareImage(Buffer.from([0])), null);
});
