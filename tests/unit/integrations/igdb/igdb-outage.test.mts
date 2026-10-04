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
  for (const what of [
    "popular games",
    "discovery shelves",
    "games by id",
    "games by slug",
    "catalogue filter options",
    "selected publishers",
  ])
    assert.match(igdb, new RegExp(`unavailable\\("${what}"`), what);
});

test("a failed lookup is never remembered as a missing game", async () => {
  const igdb = await read("src/integrations/igdb/igdb.ts");
  // A game IGDB does not have is cached as an empty answer. That answer may
  // only come from a response: the upstream call has to come first and must
  // not be caught inside the loader, so a failure throws past the cache,
  // which then stores nothing and asks again once IGDB is back.
  const loader = igdb.slice(
    igdb.indexOf("async function readGamesKeyed"),
    igdb.indexOf("export async function getGamesByIds"),
  );
  const fetched = loader.indexOf("await fetchMultiquery");
  const empty = loader.indexOf("row ? [normalize(row)] : []");
  assert.ok(fetched > 0 && empty > fetched);
  assert.doesNotMatch(loader, /catch/);
});

test("a list or library whose games did not load says so", async () => {
  const list = await read("src/app/[lang]/lists/[id]/page.tsx");
  assert.match(list, /if \(items\.length && !byId\.size\)/);
  const library = await read(
    "src/features/library/components/library-loader.tsx",
  );
  assert.match(library, /if \(records\.length && !games\.length\)/);
});
