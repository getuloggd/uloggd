import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { publicGame } from "@/server/api/shapes";
import type { Game, GameDetail } from "@/integrations/igdb/igdb";

/**
 * What the game page and the public shape make of a catalogue document.
 *
 * A DLC, an expansion or an edition used to have a page that read exactly
 * like the game it belongs to: nothing said what it was or led back to the
 * base game, and a search card could not tell them apart either. The catalogue
 * holds both facts (`game_type`, `parent_game`, `version_parent`); these check
 * that they reach the page and the public shape.
 */

type Probe = {
  types: Record<string, number | null>;
  parents: Record<string, { name: string; slug: string } | null>;
  fixture: {
    expansion: { type: number | null; parent: unknown } | null;
    main: { type: number | null; parent: unknown } | null;
    ageRatings: {
      main: GameDetail["ageRatings"] | undefined;
      rated: GameDetail["ageRatings"] | undefined;
    };
    expansionsFound: string[];
    counted: { everything: number; sixties: number; capped: number };
    found: { everything: number; sixties: number };
  };
};

let probe: Probe | undefined;
function runProbe(): Probe {
  if (probe) return probe;
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    // The readers only answer with a catalogue configured; the probe replaces
    // the lookup, so this address is never dialled.
    CATALOG_DATABASE_URL: "postgres://catalog.invalid/none",
  };
  delete environment.ULOGGD_E2E;
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/unit/fixtures/igdb-lineage-probe.mts",
    ],
    { encoding: "utf8", timeout: 30_000, env: environment },
  );
  assert.equal(result.status, 0, result.stderr);
  probe = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as Probe;
  return probe;
}

test("a game's type comes from the catalogue document, id or expanded", () => {
  assert.deepEqual(runProbe().types, {
    main: 0,
    "add-on": 1,
    expanded: 10,
    untyped: null,
  });
});

test("the base game is parent_game first, then version_parent, never a guess", () => {
  const { parents } = runProbe();
  assert.deepEqual(parents.dlc, { name: "Base", slug: "base" });
  assert.deepEqual(parents.edition, { name: "Original", slug: "original" });
  // A DLC's own edition: the game it belongs to wins over the entry it is a
  // version of.
  assert.deepEqual(parents.both, { name: "Base", slug: "base" });
  // The base game is not in the catalogue: no row, rather than the other
  // relation passed off as the base game.
  assert.equal(parents.missingParent, null);
  assert.equal(parents.main, null);
});

test("the browser fixtures carry one expansion with its base game", () => {
  const { fixture } = runProbe();
  assert.deepEqual(fixture.expansion, {
    type: 2,
    parent: { name: "E2E Game 01", slug: "e2e-game-1" },
  });
  assert.deepEqual(fixture.main, { type: 0, parent: null });
  // The category row links to the catalogue filtered by type; under the
  // harness that filter finds the expansion alone.
  assert.deepEqual(fixture.expansionsFound, ["e2e-game-45"]);
});

/**
 * The ratings dialog needs a page under the harness with every case: a
 * rating with descriptors and a synopsis, one with descriptors only, ratings
 * with neither, and more boards than the rail's three. The page gates on
 * the Brazilian rating, so that one stays L.
 */
test("the browser fixtures give game 4 age ratings with descriptors and a synopsis", () => {
  const { ageRatings } = runProbe().fixture;
  assert.deepEqual(ageRatings.main, []);
  const rated = ageRatings.rated ?? [];
  assert.deepEqual(
    rated.map((rating) => [
      rating.region,
      rating.rating,
      rating.descriptors.length,
      rating.synopsis !== null,
    ]),
    [
      ["US/CA", "E10", 2, true],
      ["EU", "3", 0, false],
      ["BR", "L", 1, false],
      ["DE", "6", 0, false],
    ],
  );
  assert.equal(rated.find((rating) => rating.region === "BR")?.minimumAge, 0);
  assert.deepEqual(rated[0].descriptors, ["Fantasy Violence", "Mild Blood"]);
});

test("the game page maps a document's age ratings through the shared reader", async () => {
  const igdb = await readFile("src/integrations/igdb/igdb.ts", "utf8");
  assert.match(igdb, /ageRatings: ageRatingsOf\(raw\.age_ratings\)/);
});

/**
 * Under the harness the "Jogos" tab counted a list of sixty ids while the
 * fixture catalogue holds sixty-one games, so it said 60 over "61
 * encontrados" in every screenshot of the search.
 */
test("the browser fixtures count the games their search finds", async () => {
  const igdb = await readFile("src/integrations/igdb/igdb.ts", "utf8");
  assert.match(
    igdb,
    /export async function countGames[\s\S]*?if \(E2E_ENABLED\) \{[\s\S]*?return e2eCountGames\(query, cap\);/,
  );
  const { counted, found } = runProbe().fixture;
  assert.equal(found.everything, 61);
  assert.equal(counted.everything, found.everything);
  // E2E Game 60 and 61: the last one counts too.
  assert.equal(found.sixties, 2);
  assert.equal(counted.sixties, found.sixties);
  assert.equal(counted.capped, 10);
});

test("the game page reads the base game's card and draws the lineage rows first", async () => {
  const igdb = await readFile("src/integrations/igdb/igdb.ts", "utf8");
  assert.match(
    igdb,
    /\.\.\.\(raw\.parent_game \? \[raw\.parent_game\] : \[\]\)/,
  );
  assert.match(igdb, /parent: baseGameOf\(raw, byId\)/);
  const page = await readFile(
    "src/app/[lang]/(platform)/game/[slug]/page.tsx",
    "utf8",
  );
  assert.match(
    page,
    /<dl className="game-details">\s*<GameLineageRows\s+type=\{game\.type\}\s+parent=\{game\.parent\}/,
  );
});

/**
 * IGDB lists a game's videos in the order they were added, and the viewer
 * shows the last one received first. The page kept the first six, so a game
 * with more (953 in the catalogue snapshot of October 2026) lost its newest:
 * Hades II's console and accolades trailers, Cyberpunk 2077's launch and
 * next-gen update trailers.
 */
test("the game page keeps a game's six most recently added videos", async () => {
  const igdb = await readFile("src/integrations/igdb/igdb.ts", "utf8");
  const videos = igdb.slice(igdb.indexOf("videos: (raw.videos ?? [])"));
  assert.match(videos.slice(0, 200), /\.slice\(-6\)/);
});

const game: Game = {
  id: 7,
  name: "Expansion",
  slug: "expansion",
  summary: "",
  releaseYear: 2024,
  releaseTimestamp: null,
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/x.jpg",
  heroUrl: null,
  genres: [],
  platforms: [],
  platformList: [],
  developers: [],
  publishers: [],
  companySlugs: [],
  companies: [],
  primaryCompany: null,
  steamAppId: null,
  type: 2,
};

test("the public game shape says what the entry is", () => {
  assert.equal(publicGame(game).type, 2);
  assert.equal(publicGame({ ...game, type: 0 }).type, 0);
  assert.equal(publicGame({ ...game, type: null }).type, null);
  // A game assembled without it still answers the field, as null.
  const untyped: Partial<Game> = { ...game };
  delete untyped.type;
  assert.equal(publicGame(untyped as Game).type, null);
  assert.ok("type" in publicGame(untyped as Game));
});

test("the public game shape credits the company a card prints, with its page", () => {
  const studio = {
    name: "Studio",
    slug: "studio",
    developer: true,
    publisher: false,
  };
  const house = {
    name: "House",
    slug: "house",
    developer: false,
    publisher: true,
  };
  const credited = { ...game, developers: ["Studio"], publishers: ["House"] };
  // The developer, never the publisher, whatever order IGDB lists them in.
  assert.deepEqual(
    publicGame({ ...credited, companies: [house, studio] }).primary_company,
    { name: "Studio", slug: "studio" },
  );
  // The publisher when nobody is credited as developing it.
  assert.deepEqual(
    publicGame({ ...game, publishers: ["House"], companies: [house] })
      .primary_company,
    { name: "House", slug: "house" },
  );
  // The developer the card prints has no page: no link at all, rather than
  // the publisher's, which the catalogue's own pick would have given.
  assert.equal(
    publicGame({
      ...credited,
      companies: [{ ...studio, slug: null }, house],
      primaryCompany: { name: "House", slug: "house" },
    }).primary_company,
    null,
  );
  // Nobody credited, and the field is still there.
  assert.equal(publicGame(game).primary_company, null);
  assert.ok("primary_company" in publicGame(game));
});
