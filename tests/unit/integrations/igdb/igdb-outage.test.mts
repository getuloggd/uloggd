import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * When IGDB does not answer, the pages built mostly from our own data stay up.
 *
 * Simulated with credentials Twitch refuses: the home page, every profile,
 * every list and the search all turned into "something went wrong", because a
 * shelf of covers threw and the error climbed to the route's boundary. The
 * readers that only decorate a page answer with less now, and the sections
 * that would draw that as "empty" say the games could not be loaded instead.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("the readers that decorate a page degrade instead of throwing", async () => {
  const igdb = await read("src/integrations/igdb/igdb.ts");
  // The discovery shelves are labelled per shelf (`discovery ${kind}`).
  assert.match(
    igdb,
    /unavailable\(`discovery \$\{kind\}`/,
    "discovery shelves",
  );
  for (const what of [
    "popular games",
    "games by id",
    "games by slug",
    "catalogue filter options",
    "selected publishers",
  ])
    assert.match(igdb, new RegExp(`unavailable\\("${what}"`), what);
});

test("a failed lookup is never remembered as a missing game", async () => {
  // A game the catalog does not have is cached as an empty answer. That answer
  // may only come from a read that succeeded: a failing database throws past
  // the cache, which then stores nothing and asks again on the next request.
  const { CatalogService } =
    await import("@/features/catalog/server/catalog-service");
  const { createPublicCatalogCache } =
    await import("@/server/cache/public-catalog-cache");
  const written: string[] = [];
  const cache = createPublicCatalogCache({
    store: {
      read: async () => new Map(),
      write: async (_claims, values) => {
        written.push(...values.keys());
      },
      claim: async (keys) => keys.map((key) => ({ key, token: key })),
      fail: async () => {},
    },
    defer: () => {},
  });
  let healthy = false;
  const service = new CatalogService(
    {
      byIds: async () => {
        if (!healthy) throw new Error("catalog database unreachable");
        return [{ id: 5, name: "Back", slug: "back" }];
      },
      bySlugs: async () => [],
      upsert: async () => ({ written: 0, skipped: 0 }),
    },
    cache,
  );
  await assert.rejects(service.lookup([5], "id"));
  assert.deepEqual(written, [], "nothing remembered from a failure");
  healthy = true;
  assert.equal((await service.lookup([5], "id"))[0]?.name, "Back");
});

test("a list or library whose games did not load says so", async () => {
  const list = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  assert.match(list, /if \(items\.length && !byId\.size\)/);
  const library = await read(
    "src/features/library/components/library-loader.tsx",
  );
  assert.match(library, /if \(records\.length && !games\.length\)/);
});
