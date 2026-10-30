import type { TierlistData } from "@/features/tierlists/tierlists";

/**
 * What the downloaded picture of a list draws (`renderBoardImage`), apart
 * from how each kind of list is read: a tier list's rows, a pyramid's rows
 * with their places, or a bingo card with the reader's own marks. Each page
 * builds one from what it already reads, and the picture is drawn from this
 * alone, so the three kinds share one drawing.
 *
 * A plain module, with no browser in it, so the specs of each kind can build
 * and check their model without a canvas.
 */

/** A game on the board: its cover, and its name for a cover that fails. */
export type BoardImageCover = { url: string; name: string };

/** Who made the list, as its page names them. */
export type BoardImageAuthor = {
  displayName: string | null;
  username: string;
};

/** A row of a tier list or of a pyramid, top to bottom. */
export type BoardImageTier = {
  label: string;
  /** The author's colour, `#rrggbb`; anything else is drawn in the accent. */
  color: string;
  /**
   * A pyramid row's places, drawn as empty spaces after its games. A tier
   * list's rows have none: they hold as many games as they are given.
   */
  capacity?: number;
  covers: BoardImageCover[];
};

export type BoardImageRowsModel = {
  shape: "rows" | "pyramid";
  title: string;
  author: BoardImageAuthor;
  tiers: BoardImageTier[];
};

export type BoardImageBingoModel = {
  shape: "bingo";
  title: string;
  author: BoardImageAuthor;
  /** 25 cells, row by row; `BINGO_FREE` is the free centre and is ignored. */
  cells: (BoardImageCover | null)[];
  /** The reader's own marks, by cell; the free centre always counts. */
  marked: boolean[];
  /** The completed lines, each as its cells (`bingoLines`). */
  lines: number[][];
};

export type BoardImageModel = BoardImageRowsModel | BoardImageBingoModel;

/** A bingo card is five by five. */
export const BINGO_SIDE = 5;
export const BINGO_CELLS = BINGO_SIDE * BINGO_SIDE;
/** The centre: the free cell, always marked, never a game. */
export const BINGO_FREE = 12;
/** The cells that hold games. */
export const BINGO_GAMES = BINGO_CELLS - 1;

/** Every line a card can complete: five rows, five columns, two diagonals. */
export const BINGO_LINES: readonly (readonly number[])[] = [
  ...Array.from({ length: BINGO_SIDE }, (_, row) =>
    Array.from(
      { length: BINGO_SIDE },
      (_, column) => row * BINGO_SIDE + column,
    ),
  ),
  ...Array.from({ length: BINGO_SIDE }, (_, column) =>
    Array.from({ length: BINGO_SIDE }, (_, row) => row * BINGO_SIDE + column),
  ),
  Array.from({ length: BINGO_SIDE }, (_, step) => step * (BINGO_SIDE + 1)),
  Array.from(
    { length: BINGO_SIDE },
    (_, step) => (step + 1) * (BINGO_SIDE - 1),
  ),
];

/** Whether a cell counts as marked: the free centre always does. */
export function bingoMarked(marked: readonly boolean[], cell: number) {
  return cell === BINGO_FREE || Boolean(marked[cell]);
}

/**
 * The lines the marks complete, in `BINGO_LINES` order (rows, then
 * columns, then the two diagonals), each as its five cells.
 */
export function bingoLines(marked: readonly boolean[]): number[][] {
  return BINGO_LINES.filter((line) =>
    line.every((cell) => bingoMarked(marked, cell)),
  ).map((line) => [...line]);
}

/**
 * How far the reader is: the cells with a game they marked, out of the 24
 * that hold games ("12/24"). The free centre is not counted; a mark on a
 * cell without a game is not either.
 */
export function bingoProgress(
  marked: readonly boolean[],
  cells?: readonly (BoardImageCover | null)[],
) {
  let count = 0;
  for (let cell = 0; cell < BINGO_CELLS; cell++)
    if (cell !== BINGO_FREE && marked[cell] && (!cells || cells[cell] != null))
      count++;
  return { marked: count, total: BINGO_GAMES };
}

/**
 * A tier list's picture, from the board its page reads
 * (`GET /lists/{id}/tiers`): its tiers in their order, each with its games in
 * theirs. A pyramid's k-th row from the top holds k games.
 */
export function tierlistImageModel(
  board: Pick<TierlistData, "tiers" | "items">,
  {
    title,
    author,
    shape,
  }: { title: string; author: BoardImageAuthor; shape: "rows" | "pyramid" },
): BoardImageRowsModel {
  const tiers = [...board.tiers].sort((a, b) => a.position - b.position);
  return {
    shape,
    title,
    author,
    tiers: tiers.map((tier, index) => ({
      label: tier.label,
      color: tier.color,
      ...(shape === "pyramid" ? { capacity: index + 1 } : {}),
      covers: board.items
        .filter((item) => item.tierId === tier.id)
        .sort((a, b) => a.position - b.position)
        .map((item) => ({ url: item.coverUrl, name: item.name })),
    })),
  };
}

/**
 * The downloaded file's name: the list's name in plain letters, digits and
 * hyphens (accents dropped, so "Minha tierlist de 2026!" is
 * `minha-tierlist-de-2026.png`), at most 80 characters, and `uloggd.png`
 * when nothing of it is left. Phones and chat apps show the name as it is,
 * and some refuse or mangle anything else.
 */
export function boardImageFileName(name: string) {
  const base = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return `${base || "uloggd"}.png`;
}
