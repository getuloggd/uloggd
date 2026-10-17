import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { shotGameLabel } from "@/features/screenshots/screenshot-classes";

/**
 * The gallery asks for its games from the browser, so during a rolling
 * deploy the answer can come from a replica still on the build before
 * named games: `[{ igdb_id, game_slug }]`, no name and no count. The filter
 * names such a game from its slug and leaves the count out; reading the
 * missing count threw while rendering and took the whole gallery down.
 */

test("a game in the filter carries its name and how many captures it has", () => {
  assert.equal(
    shotGameLabel(
      {
        game_slug: "final-fantasy-vii",
        name: "Final Fantasy VII",
        count: 1204,
      },
      "pt-BR",
    ),
    "Final Fantasy VII (1.204)",
  );
  assert.equal(
    shotGameLabel(
      {
        game_slug: "final-fantasy-vii",
        name: "Final Fantasy VII",
        count: 1204,
      },
      "en",
    ),
    "Final Fantasy VII (1,204)",
  );
  // A game the catalogue no longer knows is named from its slug.
  assert.equal(
    shotGameLabel({ game_slug: "hollow-knight", name: null, count: 3 }, "en"),
    "Hollow Knight (3)",
  );
});

test("an answer from an older replica, with no name or count, still draws", () => {
  const older = { igdb_id: 14593, game_slug: "hollow-knight" };
  assert.doesNotThrow(() => shotGameLabel(older, "pt-BR"));
  assert.equal(shotGameLabel(older, "pt-BR"), "Hollow Knight");
});

test("the gallery labels its games through the tolerant helper", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/screenshots/components/shots-gallery.tsx",
    ),
    "utf8",
  );
  assert.match(source, /label: shotGameLabel\(game, lang\)/);
  assert.doesNotMatch(source, /game\.count\./);
  // Read as it may arrive, so the compiler refuses a count drawn unchecked.
  assert.match(source, /useApi<ScreenshotGalleryAnswer\b/);
  const types = await readFile(
    path.join(process.cwd(), "src/features/screenshots/screenshot-types.ts"),
    "utf8",
  );
  assert.match(
    types,
    /export type ScreenshotGalleryAnswer = [\s\S]*?Partial<Pick<ScreenshotGalleryGame, "name" \| "count">>/,
  );
});
