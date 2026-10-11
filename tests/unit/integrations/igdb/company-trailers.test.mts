import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

/**
 * A company page's trailers: one per recent game, and the game's newest.
 *
 * IGDB lists a game's videos in the order they were added, which is why the
 * game page keeps the last six and its viewer opens on the last one. The
 * company page took each game's first video, its oldest: for a game out for
 * a while, the announcement trailer rather than the launch or the latest.
 */
test("a company's trailer for a game is the game's most recently added video", async () => {
  const igdb = await readFile("src/integrations/igdb/igdb.ts", "utf8");
  const start = igdb.indexOf("export const getCompanyTrailers");
  const reader = igdb.slice(start, igdb.indexOf("});", start));
  assert.ok(start > 0, "getCompanyTrailers moved");
  assert.match(
    reader,
    /game\.videos\?\.findLast\(\(item\) => item\.video_id\)/,
  );
  assert.doesNotMatch(reader, /videos\?\.\[0\]/);
  // The game page reads the same order the same way.
  assert.match(
    igdb,
    /videos: \(raw\.videos \?\? \[\]\)[\s\S]{0,200}\.slice\(-6\)/,
  );
});
