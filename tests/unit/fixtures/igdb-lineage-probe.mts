/**
 * Run by tests/unit/integrations/igdb/game-detail.test.mts under the
 * react-server condition, which the catalogue modules' `server-only` import
 * needs. The catalogue's lookup is replaced by fixed documents, so nothing
 * here reaches a database, Redis or IGDB; it prints what the readers made of
 * those documents.
 */
import { persistentCatalogue } from "@/features/catalog/server/persistent-catalog";
import { baseGameOf, getGamesByIds } from "@/integrations/igdb/igdb";
import {
  e2eCountGames,
  e2eGameBySlug,
  searchE2eCatalog,
} from "@/integrations/igdb/igdb-e2e";
import { readCatalogFilters } from "@/features/catalog/catalog-filters";

// Stored documents keep `game_type` as an id (catalog-repository.ts); an
// older document may still carry IGDB's expanded object.
const documents = [
  { id: 1, name: "Main", slug: "main", game_type: 0 },
  { id: 2, name: "Add-on", slug: "add-on", game_type: 1, parent_game: 1 },
  {
    id: 3,
    name: "Expanded",
    slug: "expanded",
    game_type: { id: 10, type: "Expanded Game" },
  },
  { id: 4, name: "Untyped", slug: "untyped" },
];
persistentCatalogue.lookup = (async (keys: Array<number | string>) =>
  documents.filter((row) =>
    keys.includes(row.id),
  )) as typeof persistentCatalogue.lookup;

const cards = new Map([
  [1, { name: "Base", slug: "base" }],
  [7, { name: "Original", slug: "original" }],
]);

const games = await getGamesByIds([1, 2, 3, 4]);
const expansion = e2eGameBySlug("e2e-game-45");
const main = e2eGameBySlug("e2e-game-1");
const rated = e2eGameBySlug("e2e-game-4");
// What the "Jogos" tab counts against what the search finds, for the whole
// fixture catalogue and for words that reach its last game.
const [expansions, everything, sixties] = await Promise.all(
  ["types=2", "", "q=game+6"].map((search) =>
    searchE2eCatalog(readCatalogFilters(new URLSearchParams(search))),
  ),
);

console.log(
  JSON.stringify({
    types: Object.fromEntries(games.map((game) => [game.slug, game.type])),
    parents: {
      dlc: baseGameOf({ parent_game: 1 }, cards),
      edition: baseGameOf({ version_parent: 7 }, cards),
      both: baseGameOf({ parent_game: 1, version_parent: 7 }, cards),
      missingParent: baseGameOf({ parent_game: 99, version_parent: 7 }, cards),
      main: baseGameOf({}, cards),
    },
    fixture: {
      expansion: expansion && {
        type: expansion.type,
        parent: expansion.parent,
      },
      main: main && { type: main.type, parent: main.parent },
      ageRatings: {
        main: main?.ageRatings,
        rated: rated?.ageRatings,
      },
      expansionsFound: expansions.games.map((game) => game.slug),
      counted: {
        everything: e2eCountGames("", 1000),
        sixties: e2eCountGames("game 6", 1000),
        capped: e2eCountGames("", 10),
      },
      found: { everything: everything.total, sixties: sixties.total },
    },
  }),
);
