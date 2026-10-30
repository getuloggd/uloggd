import {
  BINGO_CELLS,
  BINGO_FREE_CELL,
  BINGO_GAMES,
} from "@/features/lists/lists-types";
import {
  BINGO_LINES,
  BINGO_SIDE,
  bingoLines,
  bingoProgress,
} from "@/features/lists/export/board-image-model";

/**
 * A bingo card apart from how it is drawn: its 25 cells read row by row, the
 * free centre (`BINGO_FREE_CELL`) always marked and never holding a game,
 * and the lines a reader's marks complete. The lines, the count and what
 * counts as marked are the downloaded picture's own (`board-image-model.ts`),
 * so the page and the picture never disagree about a "BINGO!". A plain
 * module, so the board, the editor and the tests share one set of rules.
 */

/** A game in a cell, as the page and the editor know it. */
export type BingoGame = {
  /** The list item's id: what a mark, a move and a removal address. */
  itemId: string;
  igdbId: number;
  slug: string;
  name: string;
  /** Empty when the catalogue no longer knows the game. */
  coverUrl: string;
  fallbackUrl: string;
  /**
   * Whether the reader may take it off the card: the owner any game, a
   * collaborator the ones they added.
   */
  mine: boolean;
  /** Being added: on the card already, its row not written yet. */
  pending?: boolean;
};

/** The card's 25 cells in order; the free centre is always null. */
export type BingoCells = (BingoGame | null)[];

export { BINGO_LINES, BINGO_SIDE };

/** A card with nothing on it. */
export function emptyBingoCells(): BingoCells {
  return Array.from({ length: BINGO_CELLS }, () => null);
}

/**
 * The card from the list's items: each game in its cell. An item without a
 * cell, or with one outside the card or on the centre, is left out, which
 * the database never lets happen; a cell given twice keeps its first game.
 */
export function bingoCellsFrom<T extends { cell?: number | null }>(
  items: readonly T[],
  game: (item: T) => BingoGame,
): BingoCells {
  const cells = emptyBingoCells();
  for (const item of items) {
    const cell = item.cell;
    if (!isGameCell(cell) || cells[cell]) continue;
    cells[cell] = game(item);
  }
  return cells;
}

/** Whether a number is a cell that can hold a game. */
export function isGameCell(cell: number | null | undefined): cell is number {
  return (
    typeof cell === "number" &&
    Number.isInteger(cell) &&
    cell >= 0 &&
    cell < BINGO_CELLS &&
    cell !== BINGO_FREE_CELL
  );
}

/** Row and column of a cell, from 1, as a person counts them. */
export function cellPlace(cell: number) {
  return {
    row: Math.floor(cell / BINGO_SIDE) + 1,
    column: (cell % BINGO_SIDE) + 1,
  };
}

/** How many games the card holds. */
export function bingoGameCount(cells: BingoCells) {
  return cells.filter(Boolean).length;
}

/** The first empty cell, row by row, as the database fills one; or null. */
export function firstFreeCell(cells: BingoCells) {
  for (let cell = 0; cell < BINGO_CELLS; cell++)
    if (cell !== BINGO_FREE_CELL && !cells[cell]) return cell;
  return null;
}

/** Whether every one of the 24 cells holds a game. */
export function bingoFull(cells: BingoCells) {
  return bingoGameCount(cells) >= BINGO_GAMES;
}

/**
 * A game moved to another cell, as `place_bingo_cell` moves it: onto an
 * empty cell it moves, onto a taken one the two swap. The centre and a cell
 * without a game to move leave the card as it was. Returns a new array.
 */
export function moveBingoCell(cells: BingoCells, from: number, to: number) {
  if (!isGameCell(from) || !isGameCell(to) || from === to || !cells[from])
    return cells;
  const next = [...cells];
  next[to] = cells[from];
  next[from] = cells[to] ?? null;
  return next;
}

/** The card with `game` in `cell`, whatever was there. */
export function placeBingoGame(
  cells: BingoCells,
  cell: number,
  game: BingoGame | null,
) {
  if (!isGameCell(cell)) return cells;
  const next = [...cells];
  next[cell] = game;
  return next;
}

/** Where an item is on the card, or -1. */
export function bingoCellOf(cells: BingoCells, itemId: string) {
  return cells.findIndex((game) => game?.itemId === itemId);
}

/**
 * The reader's marks by cell, from the items they marked: true on a cell
 * whose game is marked, and always on the free centre. A mark on a game no
 * longer on the card is dropped.
 */
export function markedCells(
  cells: BingoCells,
  marks: ReadonlySet<string>,
): boolean[] {
  return Array.from({ length: BINGO_CELLS }, (_, cell) => {
    const game = cells[cell];
    return cell === BINGO_FREE_CELL || Boolean(game && marks.has(game.itemId));
  });
}

/**
 * Where the reader stands on their card: the games they marked out of the
 * 24 ("12/24"), the lines their marks complete (rows, then columns, then the
 * two diagonals), and every cell on one of those lines, which the board
 * edges. The free centre counts towards a line, never towards the count.
 */
export function bingoStatus(cells: BingoCells, marked: readonly boolean[]) {
  const lines = bingoLines(marked);
  const onLine = new Set(lines.flat());
  const { marked: count, total } = bingoProgress(
    marked,
    cells.map((game) =>
      game ? { url: game.coverUrl, name: game.name } : null,
    ),
  );
  return { count, total, lines, onLine };
}

/**
 * The items on the card whose game the reader has played (`played`, igdb
 * ids, as the list's played count reads them), for "Marcar os que joguei".
 */
export function playedItems(
  cells: BingoCells,
  played: ReadonlySet<number>,
): string[] {
  return cells.flatMap((game) =>
    game && !game.pending && played.has(game.igdbId) ? [game.itemId] : [],
  );
}

/** The item ids of the card's games, those still being added left out. */
export function bingoItemIds(cells: BingoCells) {
  return new Set(
    cells.flatMap((game) => (game && !game.pending ? [game.itemId] : [])),
  );
}
