import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path: string) =>
  readFile(new URL(`../../../../${path}`, import.meta.url), "utf8");

// The year route lists every library row the year moved and marks the ones it
// played (`played`). Wishlisting, adding to the backlog or rating again moves
// a row without playing anything, and counting those made a wishlisted game
// the game of the year. The page and the share card count the same games.
test("the year page and its share card count only the library rows the year played", async () => {
  const page = await read(
    "src/app/[lang]/(platform)/u/[username]/year/[year]/page.tsx",
  );
  // The games and the finishes are counted in recap-figures.ts, which the
  // home page's invitation to the recap counts with too.
  const figures = await read("src/features/profile/recap-figures.ts");
  assert.match(page, /yearFigures\(\{ sessions, library \}, year\)/);
  assert.match(
    figures,
    /const playedIds = \[[\s\S]*?library\.filter\(\(row\) => row\.played\)/,
  );
  for (const source of [page, figures])
    assert.doesNotMatch(
      source,
      /\.\.\.library\.map\(\(row\) => row\.igdb_id\)/,
    );
  // A finish or a start from another year is not something this year did,
  // nor is its month.
  assert.match(
    figures,
    /library\.filter\(\(row\) => inYear\(row\.completed_at\)\)/,
  );
  assert.match(page, /library\.filter\(\(row\) => inYear\(row\.started_at\)\)/);
  assert.match(page, /for \(const row of finishedRows\) bump\(/);

  // The card reads the year itself since the editorial cards (2026-10-25):
  // a library row counts only when the year played it.
  const card = await read(
    "src/app/[lang]/(platform)/u/[username]/year/[year]/opengraph-image.tsx",
  );
  assert.match(
    card,
    /for \(const row of library\)\s*if \(row\.played && !minutesBy\.has\(row\.igdb_id\)\)/,
  );
  assert.doesNotMatch(card, /\.\.\.library\.map\(\(row\) => row\.igdb_id\)/);
});
