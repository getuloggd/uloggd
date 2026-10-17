import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { shotGameOption } from "@/features/screenshots/screenshot-classes";

/**
 * The gallery asks for its games from the browser, so during a rolling
 * deploy the answer can come from a replica still on the build before
 * named games: `[{ igdb_id, game_slug }]`, no name and no count. The filter
 * names such a game from its slug and leaves the count out; reading the
 * missing count threw while rendering and took the whole gallery down.
 */

test("a game in the filter carries its name and how many captures it has", () => {
  assert.deepEqual(
    shotGameOption(
      {
        game_slug: "final-fantasy-vii",
        name: "Final Fantasy VII",
        count: 1204,
      },
      "pt-BR",
    ),
    { label: "Final Fantasy VII", count: "1.204" },
  );
  assert.deepEqual(
    shotGameOption(
      {
        game_slug: "final-fantasy-vii",
        name: "Final Fantasy VII",
        count: 1204,
      },
      "en",
    ),
    { label: "Final Fantasy VII", count: "1,204" },
  );
  // A game the catalogue no longer knows is named from its slug.
  assert.deepEqual(
    shotGameOption({ game_slug: "hollow-knight", name: null, count: 3 }, "en"),
    { label: "Hollow Knight", count: "3" },
  );
});

test("an answer from an older replica, with no name or count, still draws", () => {
  const older = { igdb_id: 14593, game_slug: "hollow-knight" };
  assert.doesNotThrow(() => shotGameOption(older, "pt-BR"));
  assert.deepEqual(shotGameOption(older, "pt-BR"), { label: "Hollow Knight" });
});

test("the gallery labels its games through the tolerant helper", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/screenshots/components/shots-gallery.tsx",
    ),
    "utf8",
  );
  // The name and the count from the helper, the count as its own field: it
  // was written into the name as "E2E Game 04 (10)", where tabs and search
  // chips draw a count badge.
  assert.match(source, /\.\.\.shotGameOption\(game, lang\)/);
  assert.doesNotMatch(source, /label: `[^`]*\(\$\{/);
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

test("on a phone the game takes a row of its own and the order is never cut", async () => {
  // At 390px the game and the order shared a row at a fixed basis and the
  // order's choice read "Mais rec...". The game's select fills a phone's row;
  // the order wraps under it at its whole width.
  const controls = await readFile(
    path.join(
      process.cwd(),
      "src/features/screenshots/components/shots-workspace-controls.tsx",
    ),
    "utf8",
  );
  assert.match(
    controls,
    /<FilterSelect\s+className="max-sm:basis-full"\s+icon=\{<Gamepad2/,
  );
  // The placeholder waits in the same rows: the game's bar fills a phone's.
  const skeleton = await readFile(
    path.join(
      process.cwd(),
      "src/components/shared/workspace-body-skeletons.tsx",
    ),
    "utf8",
  );
  const shots = skeleton.slice(skeleton.indexOf("function ShotsBodySkeleton"));
  assert.match(
    shots,
    /skeleton-block h-10 flex-auto rounded-8 max-sm:basis-full md:w-40 md:flex-none/,
  );
  assert.doesNotMatch(shots, /flex-\[1_1_10rem\]/);
});
