import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * A demo is found by either id the two catalogues agree on.
 *
 * spawnd carries a Steam app id for every game it has and an IGDB id for
 * about two thirds, and this site only ever looked for the IGDB one. So a
 * quarter of the playable demos could never reach the page of the game they
 * are a demo of, with the id that would have matched them sitting in both
 * files.
 *
 * IGDB answers the Steam id under `external_game_source = 1`; the older
 * `category` field returns nothing on these rows any more, which is worth
 * writing down because the two look interchangeable in the documentation.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("the catalogue is indexed by both ids", async () => {
  const source = await read("src/integrations/spawnd/spawnd.ts");
  assert.match(source, /gamesBySteamAppId/);
  assert.match(source, /steamAppId \? \(gamesBySteamAppId\.get\(steamAppId\)/);
});

test("the Steam id is asked for and read the way IGDB answers it", async () => {
  // Every game document comes from the field policy now, so one query decides
  // whether a card and a page know the Steam id: they cannot disagree.
  const policy = await read("src/integrations/igdb/catalog-field-policy.ts");
  assert.match(policy, /"external_games\.uid"/);
  assert.match(policy, /"external_games\.external_game_source"/);
  const igdb = await read("src/integrations/igdb/igdb.ts");
  assert.match(igdb, /entry\.external_game_source === 1/);
});

test("both keys reach every caller that decides availability", async () => {
  // The catalogue search was the one left behind, so a search said "no demo"
  // about the twenty-five games that only have a Steam id. Listed by hand
  // rather than discovered, so adding a fourth caller fails here too.
  for (const file of [
    "src/app/[lang]/(platform)/game/[slug]/page.tsx",
    "src/app/api/v1/games/route.ts",
    "src/app/api/igdb/search/route.ts",
  ]) {
    const source = await read(file);
    // One game at a time passes the Steam id by name; a list passes whole
    // games (each carrying `steamAppId`) to `spawndAvailability`.
    assert.match(
      source,
      /steamAppId: game\.steamAppId|spawndAvailability\((results|result\.games)\)/,
      `${file} asks spawnd without the Steam id`,
    );
  }
  // And nowhere else asks, which is what makes the list above complete.
  const { execSync } = await import("node:child_process");
  const callers = execSync(
    'git grep -l --untracked -e "getSpawndGame(" -e "spawndAvailability(" -- src',
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  )
    .trim()
    .split(/\r?\n/)
    .filter(
      (line) => line && !line.endsWith("src/integrations/spawnd/spawnd.ts"),
    );
  assert.equal(callers.length, 3, `callers: ${callers.join(", ")}`);
});

test("the shipped catalogue still carries the ids this relies on", async () => {
  const catalogue = JSON.parse(
    await read("src/integrations/spawnd/data/spawnd-games.json"),
  ) as {
    games: { igdb_id: number | null; steam_app_id: number | null }[];
  };
  assert.ok(catalogue.games.length > 0);
  const withSteam = catalogue.games.filter((game) => game.steam_app_id).length;
  const withIgdb = catalogue.games.filter((game) => game.igdb_id).length;
  // The whole point: Steam covers more of the catalogue than IGDB does.
  assert.ok(
    withSteam > withIgdb,
    `${withSteam} have a Steam id, ${withIgdb} an IGDB one`,
  );
});
