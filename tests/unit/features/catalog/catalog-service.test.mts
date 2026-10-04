import test from "node:test";
import assert from "node:assert/strict";
import { CatalogService } from "@/features/catalog/server/catalog-service";
import { createPublicCatalogCache } from "@/server/cache/public-catalog-cache";
test("cold Redis reads durable documents before making one batched IGDB request for the missing IDs", async () => {
  const stored = { id: 1, name: "Known", slug: "known" };
  const added = { id: 2, name: "New", slug: "new" };
  const writes: unknown[] = [];
  const requested: number[][] = [];
  const cache = createPublicCatalogCache({
    store: {
      read: async () => new Map(),
      write: async () => {},
      claim: async (keys) => keys.map((key) => ({ key, token: key })),
      fail: async () => {},
    },
    defer: () => {},
  });
  const service = new CatalogService(
    {
      byIds: async () => [stored],
      bySlugs: async () => [stored],
      upsert: async (rows) => {
        writes.push(rows);
      },
    },
    cache,
    {
      byIds: async (ids) => {
        requested.push(ids);
        return [added];
      },
      bySlugs: async () => {
        throw Error("wrong reader");
      },
    },
  );
  assert.deepEqual(await service.lookup([1, 2], "id"), [stored, added]);
  assert.deepEqual(requested, [[2]]);
  assert.deepEqual(writes, [[added]]);
  assert.deepEqual(await service.lookup([2, 1], "id"), [added, stored]);
  assert.equal(requested.length, 1, "warm memory performs no upstream request");
});
test("a valid 255-character slug remains cacheable and resolves to its original document", async () => {
  const slug = "long-game-" + "a".repeat(245);
  const row = { id: 1, name: "Long", slug };
  const cache = createPublicCatalogCache({
    store: {
      read: async (keys) => {
        assert(keys.every((key) => key.length <= 200));
        return new Map();
      },
      write: async () => {},
      claim: async (keys) => keys.map((key) => ({ key, token: key })),
      fail: async () => {},
    },
    defer: () => {},
  });
  const service = new CatalogService(
    {
      byIds: async () => [],
      bySlugs: async (slugs) => {
        assert.deepEqual(slugs, [slug]);
        return [row];
      },
      upsert: async () => {},
    },
    cache,
    {
      byIds: async () => [],
      bySlugs: async () => {
        throw Error("stored game must not call upstream");
      },
    },
  );
  assert.deepEqual(await service.lookup([slug], "slug", true), [row]);
});
