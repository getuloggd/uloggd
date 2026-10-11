import assert from "node:assert/strict";
import test from "node:test";
import {
  foldSearchText,
  matchesLibraryQuery,
} from "@/features/library/library-search";

const pokemon = {
  name: "Pokémon Legends: Arceus",
  genres: ["Role-playing (RPG)"],
};
const spiderman = { name: "Marvel's Spider-Man 2", genres: ["Adventure"] };

/**
 * The library's search compared with a plain lowercase `includes`, so
 * "pokemon" did not find "Pokémon" although the catalogue search folds
 * accents.
 */
test("accents and case are folded on both sides", () => {
  assert.equal(matchesLibraryQuery(pokemon, "pokemon"), true);
  assert.equal(matchesLibraryQuery(pokemon, "POKÉMON legends"), true);
  assert.equal(matchesLibraryQuery({ name: "Ação", genres: [] }, "acao"), true);
  assert.equal(foldSearchText("Ñandú Éxito"), "nandu exito");
});

test("spaces and punctuation do not stand between a word and its game", () => {
  assert.equal(matchesLibraryQuery(spiderman, "spiderman"), true);
  assert.equal(matchesLibraryQuery(spiderman, "spider man 2"), true);
});

test("genres still match, and a miss is a miss", () => {
  assert.equal(matchesLibraryQuery(pokemon, "rpg"), true);
  assert.equal(matchesLibraryQuery(pokemon, "zelda"), false);
  assert.equal(matchesLibraryQuery(spiderman, "!!"), false);
});

test("an empty query matches every game", () => {
  assert.equal(matchesLibraryQuery(pokemon, ""), true);
  assert.equal(matchesLibraryQuery(pokemon, "   "), true);
});
