import assert from "node:assert/strict";
import test from "node:test";
import {
  isPyramid,
  placeInPyramid,
  PYRAMID_CAPACITIES,
  pyramidCapacity,
  pyramidDrop,
  settlePyramid,
  tierCapacities,
} from "@/features/tierlists/pyramid.ts";

/**
 * A pyramid's placement (`features/tierlists/pyramid.ts`): five rows, the
 * k-th from the top holding k games, as save_tierlist enforces (0142); a
 * game put into a full row pushes that row's last game down to the start
 * of the next, row after row, and what is pushed past the bottom goes back
 * to the start of the pool. Nothing is refused and nothing is lost.
 */

const CAPS = PYRAMID_CAPACITIES;

/** A full pyramid of letters: a / b c / d e f / g h i j / k l m n o. */
function full() {
  return {
    rows: [
      ["a"],
      ["b", "c"],
      ["d", "e", "f"],
      ["g", "h", "i", "j"],
      ["k", "l", "m", "n", "o"],
    ],
    pool: ["p", "q"],
  };
}

function every(placement: { rows: string[][]; pool: string[] }) {
  return [...placement.rows.flat(), ...placement.pool].sort();
}

test("the k-th row holds k games, and only a pyramid has capacities", () => {
  assert.deepEqual(PYRAMID_CAPACITIES, [1, 2, 3, 4, 5]);
  assert.equal(pyramidCapacity(0), 1);
  assert.equal(pyramidCapacity(4), 5);
  assert.equal(isPyramid("PYRAMID"), true);
  assert.equal(isPyramid("ROWS"), false);
  // An answer from the build before pyramids carries no shape: rows.
  assert.equal(isPyramid(undefined), false);
  const tiers = [{}, {}, {}, {}, {}];
  assert.deepEqual(tierCapacities(tiers, "PYRAMID"), [1, 2, 3, 4, 5]);
  assert.deepEqual(tierCapacities(tiers, "ROWS"), [
    null,
    null,
    null,
    null,
    null,
  ]);
  assert.deepEqual(tierCapacities(tiers, undefined), [
    null,
    null,
    null,
    null,
    null,
  ]);
  // The API's own capacity wins where it says one.
  assert.deepEqual(
    tierCapacities([{ capacity: 1 }, { capacity: null }, {}], "PYRAMID"),
    [1, 2, 3],
  );
});

test("a game into a row with room takes the place it was dropped on", () => {
  const placement = {
    rows: [[], ["b"], [], [], []],
    pool: ["x", "y"],
  };
  const placed = placeInPyramid(placement, "x", 1, 0, CAPS);
  assert.deepEqual(placed.rows, [[], ["x", "b"], [], [], []]);
  assert.deepEqual(placed.pool, ["y"]);
  // After the last game, or on an empty place past it: the end of the row.
  const after = placeInPyramid(placement, "x", 1, 9, CAPS);
  assert.deepEqual(after.rows[1], ["b", "x"]);
  // The input is not touched.
  assert.deepEqual(placement.rows[1], ["b"]);
  assert.deepEqual(placement.pool, ["x", "y"]);
});

test("into a full row, the row's last game goes down to the start of the next, cascading to the pool", () => {
  const placed = placeInPyramid(full(), "p", 0, 0, CAPS);
  // p takes the top; a goes down and starts row 2, whose last (c) starts
  // row 3, and so on, until o, past the bottom, starts the pool.
  assert.deepEqual(placed.rows, [
    ["p"],
    ["a", "b"],
    ["c", "d", "e"],
    ["f", "g", "h", "i"],
    ["j", "k", "l", "m", "n"],
  ]);
  assert.deepEqual(placed.pool, ["o", "q"]);
  assert.deepEqual(every(placed), every(full()));
});

test("dropped after the last game of a full row, the game takes the last place and the old last goes down", () => {
  const placement = {
    rows: [["a"], ["b", "c"], [], [], []],
    pool: ["x"],
  };
  const placed = placeInPyramid(placement, "x", 1, 2, CAPS);
  assert.deepEqual(placed.rows, [["a"], ["b", "x"], ["c"], [], []]);
  assert.deepEqual(placed.pool, []);
});

test("the cascade stops at the first row with room", () => {
  const placement = {
    rows: [["a"], ["b", "c"], ["d"], ["g", "h", "i", "j"], []],
    pool: ["x"],
  };
  const placed = placeInPyramid(placement, "x", 0, 0, CAPS);
  assert.deepEqual(placed.rows, [
    ["x"],
    ["a", "b"],
    ["c", "d"],
    ["g", "h", "i", "j"],
    [],
  ]);
  assert.deepEqual(placed.pool, []);
});

test("moving a game up frees its place, which the cascade fills", () => {
  // From row 3 to the full top: a pushes down into row 2, c into row 3,
  // which has the room f left.
  const placed = placeInPyramid(full(), "f", 0, 0, CAPS);
  assert.deepEqual(placed.rows, [
    ["f"],
    ["a", "b"],
    ["c", "d", "e"],
    ["g", "h", "i", "j"],
    ["k", "l", "m", "n", "o"],
  ]);
  assert.deepEqual(placed.pool, ["p", "q"]);
});

test("moving a game down into a full row pushes from there, leaving its old place empty", () => {
  const placed = placeInPyramid(full(), "a", 3, 0, CAPS);
  assert.deepEqual(placed.rows, [
    [],
    ["b", "c"],
    ["d", "e", "f"],
    ["a", "g", "h", "i"],
    ["j", "k", "l", "m", "n"],
  ]);
  assert.deepEqual(placed.pool, ["o", "p", "q"]);
});

test("within its own full row a game only changes places", () => {
  const placed = placeInPyramid(full(), "e", 2, 0, CAPS);
  assert.deepEqual(placed.rows[2], ["e", "d", "f"]);
  assert.deepEqual(placed.rows[3], ["g", "h", "i", "j"]);
  assert.deepEqual(placed.pool, ["p", "q"]);
  const last = placeInPyramid(full(), "d", 2, 9, CAPS);
  assert.deepEqual(last.rows[2], ["e", "f", "d"]);
});

test("back to the pool at the place it was dropped, the row keeping its room", () => {
  const placed = placeInPyramid(full(), "h", "pool", 1, CAPS);
  assert.deepEqual(placed.rows[3], ["g", "i", "j"]);
  assert.deepEqual(placed.pool, ["p", "h", "q"]);
});

test("a row that does not exist moves nothing", () => {
  const placed = placeInPyramid(full(), "p", 7, 0, CAPS);
  assert.deepEqual(placed, full());
});

test("settling a board over its places pushes the excess down, the bottom's to the pool, in order", () => {
  const settled = settlePyramid(
    {
      rows: [["a", "b", "c"], [], ["d"], [], ["k", "l", "m", "n", "o"]],
      pool: ["p"],
    },
    CAPS,
  );
  assert.deepEqual(settled.rows, [
    ["a"],
    ["b", "c"],
    ["d"],
    [],
    ["k", "l", "m", "n", "o"],
  ]);
  assert.deepEqual(settled.pool, ["p"]);
  const overflowing = settlePyramid(
    { rows: [[], [], [], [], ["k", "l", "m", "n", "o", "z"]], pool: ["p"] },
    CAPS,
  );
  assert.deepEqual(overflowing.pool, ["z", "p"]);
  // A board of rows has no limit.
  const rows = settlePyramid({ rows: [["a", "b", "c"]], pool: [] }, [null]);
  assert.deepEqual(rows.rows, [["a", "b", "c"]]);
});

test("the drop the editor shows: the place taken, and whether the last game goes down", () => {
  // Room in the row: anywhere up to its end.
  assert.deepEqual(pyramidDrop(1, 3, 0), { place: 0, pushes: false });
  assert.deepEqual(pyramidDrop(1, 3, 5), { place: 1, pushes: false });
  // A full row: at most its last place, and its last game goes down.
  assert.deepEqual(pyramidDrop(3, 3, 3), { place: 2, pushes: true });
  assert.deepEqual(pyramidDrop(3, 3, 1), { place: 1, pushes: true });
  // The pool, or a board of rows: no limit.
  assert.deepEqual(pyramidDrop(4, null, 9), { place: 4, pushes: false });
  assert.deepEqual(pyramidDrop(4, null, -1), { place: 0, pushes: false });
});
