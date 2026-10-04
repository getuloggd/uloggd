import test from "node:test";
import assert from "node:assert/strict";
import { CatalogService } from "@/features/catalog/server/catalog-service";
import { createPublicCatalogCache } from "@/server/cache/public-catalog-cache";

const memoryCache = (onRead?: (keys: string[]) => void) =>
  createPublicCatalogCache({
    store: {
      read: async (keys) => {
        onRead?.(keys);
        return new Map();
      },
      write: async () => {},
      claim: async (keys) => keys.map((key) => ({ key, token: key })),
      fail: async () => {},
    },
    defer: () => {},
  });

test("a miss is queued for repair and answered as not found, never fetched from IGDB in the request", async () => {
  const stored = { id: 1, name: "Known", slug: "known" };
  const queued: number[][] = [];
  const service = new CatalogService(
    {
      byIds: async (ids) => (ids.includes(1) ? [stored] : []),
      bySlugs: async () => [],
      upsert: async () => {
        throw Error("a request never writes the catalogue");
      },
    },
    memoryCache(),
    async (ids) => {
      queued.push(ids);
    },
  );
  assert.deepEqual(await service.lookup([1, 2], "id"), [stored]);
  assert.deepEqual(queued, [[2]]);
  // The empty answer is cached like any other, so a missing id does not
  // reach PostgreSQL on every render while the repair is pending.
  assert.deepEqual(await service.lookup([2, 1], "id"), [stored]);
  assert.equal(queued.length, 1);
});

test("a failing repair queue never fails the read", async () => {
  const service = new CatalogService(
    {
      byIds: async () => [],
      bySlugs: async () => [],
      upsert: async () => ({ written: 0, skipped: 0 }),
    },
    memoryCache(),
    async () => {
      throw Error("inbox unavailable");
    },
  );
  assert.deepEqual(await service.lookup([7], "id"), []);
});

test("a valid 255-character slug remains cacheable and resolves to its original document", async () => {
  const slug = "long-game-" + "a".repeat(245);
  const row = { id: 1, name: "Long", slug };
  const service = new CatalogService(
    {
      byIds: async () => [],
      bySlugs: async (slugs) => {
        assert.deepEqual(slugs, [slug]);
        return [row];
      },
      upsert: async () => ({ written: 0, skipped: 0 }),
    },
    memoryCache((keys) => assert(keys.every((key) => key.length <= 200))),
  );
  assert.deepEqual(await service.lookup([slug], "slug", true), [row]);
});
