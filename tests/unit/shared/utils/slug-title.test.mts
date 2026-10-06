import assert from "node:assert/strict";
import test from "node:test";
import { slugTitle } from "@/shared/utils/slug-title";

test("a slug reads as a title", () => {
  assert.equal(slugTitle("super-mario-odyssey"), "Super Mario Odyssey");
  assert.equal(
    slugTitle("the-legend-of-zelda-ocarina-of-time"),
    "The Legend of Zelda Ocarina of Time",
  );
  assert.equal(slugTitle("final-fantasy-vii"), "Final Fantasy VII");
  assert.equal(slugTitle("persona-5--1"), "Persona 5");
  assert.equal(slugTitle(null), "");
});
