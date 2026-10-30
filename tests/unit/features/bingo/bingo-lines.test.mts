import assert from "node:assert/strict";
import test from "node:test";
import {
  BINGO_LINES,
  bingoCellOf,
  bingoCellsFrom,
  bingoFull,
  bingoGameCount,
  bingoItemIds,
  bingoStatus,
  cellPlace,
  emptyBingoCells,
  firstFreeCell,
  isGameCell,
  markedCells,
  moveBingoCell,
  placeBingoGame,
  playedItems,
  type BingoCells,
  type BingoGame,
} from "@/features/bingo/bingo-lines";
import {
  BINGO_CELLS,
  BINGO_FREE_CELL,
  BINGO_GAMES,
} from "@/features/lists/lists-types";
import { bingoLines } from "@/features/lists/export/board-image-model";

/**
 * A bingo card's rules apart from how it is drawn (`features/bingo`,
 * docs/architecture/frontend-styling.md, "A bingo card"): 25 cells row by
 * row, the free centre always marked and never a game, the twelve lines a
 * card can complete, and the count of marked games out of 24.
 */

function game(cell: number, extra: Partial<BingoGame> = {}): BingoGame {
  return {
    itemId: `item-${cell}`,
    igdbId: 900_000 + cell,
    slug: `e2e-game-${cell}`,
    name: `E2E Game ${cell}`,
    coverUrl: `/api/e2e/cover/${900_000 + cell}`,
    fallbackUrl: "",
    mine: true,
    ...extra,
  };
}

/** A card with a game in each of these cells. */
function card(...filled: number[]): BingoCells {
  return bingoCellsFrom(
    filled.map((cell) => ({ cell })),
    (item) => game(item.cell),
  );
}

/** Every cell holding a game. */
const FULL = Array.from({ length: BINGO_CELLS }, (_, cell) => cell).filter(
  (cell) => cell !== BINGO_FREE_CELL,
);

test("a card is 25 cells around a free centre, 24 of them games", () => {
  assert.equal(BINGO_CELLS, 25);
  assert.equal(BINGO_FREE_CELL, 12);
  assert.equal(BINGO_GAMES, 24);
  assert.equal(emptyBingoCells().length, 25);
  assert.ok(!isGameCell(BINGO_FREE_CELL));
  assert.ok(!isGameCell(-1) && !isGameCell(25) && !isGameCell(2.5));
  assert.ok(!isGameCell(null) && !isGameCell(undefined));
  assert.ok(isGameCell(0) && isGameCell(24));
  assert.deepEqual(cellPlace(0), { row: 1, column: 1 });
  assert.deepEqual(cellPlace(12), { row: 3, column: 3 });
  assert.deepEqual(cellPlace(24), { row: 5, column: 5 });
  assert.deepEqual(cellPlace(7), { row: 2, column: 3 });
});

test("the card comes from the items' cells, the centre and strays left out", () => {
  const cells = bingoCellsFrom(
    [
      { cell: 3, id: "a" },
      { cell: 12, id: "centre" },
      { cell: null, id: "none" },
      { cell: 30, id: "outside" },
      { cell: 3, id: "twice" },
      { cell: 24, id: "last" },
    ],
    (item) => game(item.cell!, { itemId: item.id }),
  );
  assert.equal(cells.length, 25);
  assert.equal(cells[3]?.itemId, "a");
  assert.equal(cells[24]?.itemId, "last");
  assert.equal(cells[12], null);
  assert.equal(bingoGameCount(cells), 2);
});

test("twelve lines: five rows, five columns, two diagonals, four through the centre", () => {
  assert.equal(BINGO_LINES.length, 12);
  for (const line of BINGO_LINES) assert.equal(line.length, 5);
  assert.deepEqual(BINGO_LINES[0], [0, 1, 2, 3, 4]);
  assert.deepEqual(BINGO_LINES[5], [0, 5, 10, 15, 20]);
  assert.deepEqual(BINGO_LINES[10], [0, 6, 12, 18, 24]);
  assert.deepEqual(BINGO_LINES[11], [4, 8, 12, 16, 20]);
  assert.equal(
    BINGO_LINES.filter((line) => line.includes(BINGO_FREE_CELL)).length,
    4,
    "the middle row, the middle column and both diagonals",
  );
});

test("marks are on games: the centre always, a mark on a game gone dropped", () => {
  const cells = card(0, 1, 2, 3);
  const marked = markedCells(cells, new Set(["item-1", "item-3", "gone"]));
  assert.equal(marked.length, 25);
  assert.equal(marked[BINGO_FREE_CELL], true);
  assert.deepEqual(
    marked.flatMap((on, cell) => (on ? [cell] : [])),
    [1, 3, 12],
  );
});

test("a line is complete when its five cells are marked, the centre counting", () => {
  const cells = card(...FULL);
  // The middle row needs four games: the centre is free.
  const middle = new Set(["item-10", "item-11", "item-13", "item-14"]);
  const status = bingoStatus(cells, markedCells(cells, middle));
  assert.deepEqual(status.lines, [[10, 11, 12, 13, 14]]);
  assert.deepEqual(
    [...status.onLine].sort((a, b) => a - b),
    [10, 11, 12, 13, 14],
  );
  assert.equal(status.count, 4);
  assert.equal(status.total, 24);

  // Four marks short of the top row: no line, nothing edged.
  const top = new Set(["item-0", "item-1", "item-2", "item-3"]);
  const none = bingoStatus(cells, markedCells(cells, top));
  assert.deepEqual(none.lines, []);
  assert.equal(none.onLine.size, 0);

  // A diagonal and a column at once share their cells.
  const two = new Set([
    "item-0",
    "item-6",
    "item-18",
    "item-24",
    "item-2",
    "item-7",
    "item-17",
    "item-22",
  ]);
  const both = bingoStatus(cells, markedCells(cells, two));
  assert.deepEqual(both.lines, [
    [2, 7, 12, 17, 22],
    [0, 6, 12, 18, 24],
  ]);
  assert.equal(both.onLine.size, 9);
  assert.equal(both.count, 8);

  // The whole card: every line, and 24 of 24.
  const all = bingoStatus(
    cells,
    markedCells(cells, new Set(FULL.map((cell) => `item-${cell}`))),
  );
  assert.equal(all.lines.length, 12);
  assert.equal(all.count, 24);
});

test("the page's lines are the downloaded picture's", () => {
  const cells = card(...FULL);
  const marked = markedCells(
    cells,
    new Set(["item-4", "item-8", "item-16", "item-20", "item-0", "item-5"]),
  );
  assert.deepEqual(bingoStatus(cells, marked).lines, bingoLines(marked));
});

test("an empty cell cannot complete a line", () => {
  // The middle row with one of its games missing.
  const cells = card(10, 11, 13);
  const marked = markedCells(
    cells,
    new Set(["item-10", "item-11", "item-13", "item-14"]),
  );
  assert.deepEqual(bingoStatus(cells, marked).lines, []);
  assert.equal(bingoStatus(cells, marked).count, 3);
});

test("the first free cell is the database's: row by row, never the centre", () => {
  assert.equal(firstFreeCell(emptyBingoCells()), 0);
  assert.equal(firstFreeCell(card(0, 1, 2)), 3);
  assert.equal(firstFreeCell(card(...FULL.filter((cell) => cell !== 13))), 13);
  assert.equal(firstFreeCell(card(...FULL)), null);
  assert.ok(bingoFull(card(...FULL)));
  assert.ok(!bingoFull(card(0)));
});

test("moving a game: onto an empty cell it moves, onto a taken one the two swap", () => {
  const cells = card(0, 1);
  const moved = moveBingoCell(cells, 0, 5);
  assert.equal(moved[5]?.itemId, "item-0");
  assert.equal(moved[0], null);
  assert.notEqual(moved, cells, "a new card");
  assert.equal(cells[0]?.itemId, "item-0", "the old one untouched");

  const swapped = moveBingoCell(cells, 0, 1);
  assert.equal(swapped[1]?.itemId, "item-0");
  assert.equal(swapped[0]?.itemId, "item-1");

  // The centre, the same cell, and an empty source change nothing.
  assert.equal(moveBingoCell(cells, 0, BINGO_FREE_CELL), cells);
  assert.equal(moveBingoCell(cells, 0, 0), cells);
  assert.equal(moveBingoCell(cells, 7, 8), cells);
});

test("placing and finding games", () => {
  const cells = placeBingoGame(emptyBingoCells(), 6, game(6));
  assert.equal(bingoCellOf(cells, "item-6"), 6);
  assert.equal(bingoCellOf(cells, "nope"), -1);
  assert.equal(placeBingoGame(cells, BINGO_FREE_CELL, game(1)), cells);
  assert.equal(placeBingoGame(cells, 6, null)[6], null);
});

test("'Marcar os que joguei' finds the card's games the reader played", () => {
  const cells = card(0, 1, 2);
  cells[3] = game(3, { pending: true });
  const played = new Set([900_000, 900_002, 900_003, 900_099]);
  assert.deepEqual(playedItems(cells, played), ["item-0", "item-2"]);
  // A game still being added has no item to mark yet.
  assert.deepEqual([...bingoItemIds(cells)].sort(), [
    "item-0",
    "item-1",
    "item-2",
  ]);
});
