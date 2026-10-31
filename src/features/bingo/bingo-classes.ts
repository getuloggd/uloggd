import { cn } from "@/shared/utils/utils";

/**
 * A bingo card as the page draws it, in class strings the board, the
 * editor and their placeholder all read, so what an author arranges is
 * what a reader marks and what waits for both. A plain module, so Server
 * and Client Components both import it.
 *
 * The card is a panel at the cards' 12px holding five columns of cells as
 * tall as a cover for their width (3:4), centred and never wider than
 * 580px: about 107 by 143px a cell on a desktop, where the page's column
 * would otherwise have blown them up to 200px, and 68 by 91px on a 390px
 * phone, the page's gutters and the panel's 4px taken.
 */
export const bingoCardClass =
  "mx-auto w-full max-w-145 min-w-0 rounded-12 border border-line bg-panel p-1 sm:p-2";

/** The five columns. */
export const bingoGridClass = "grid min-w-0 grid-cols-5 gap-1 sm:gap-1.5";

/** Every cell: a cover's proportions, at the board's 6px. */
export const bingoCellClass =
  "relative block aspect-3/4 w-full min-w-0 overflow-hidden rounded-6";

/** A cell without a game, on the board: a quiet dashed outline. */
export const bingoEmptyCellClass = cn(
  bingoCellClass,
  "border border-dashed border-line",
);

/**
 * The free centre: the accent's wash with its edge, the uloggd mark and
 * "Livre" under it, at a size that follows the cell.
 */
export const bingoFreeCellClass = cn(
  bingoCellClass,
  "flex flex-col items-center justify-center gap-1 border border-brand/30 bg-brand-wash px-0.5 text-center text-brand-tonal sm:gap-1.5",
);

/** The mark in the free centre: 44% of the cell's width, square. */
export const bingoFreeMarkClass =
  "block aspect-square h-auto w-[44%] max-w-12 rounded-[22%] object-cover outline outline-white/10 -outline-offset-1";

/** "Livre": bold and small, one line. */
export const bingoFreeWordClass =
  "max-w-full truncate text-10 leading-none font-[650] sm:text-12";

/**
 * Over a cell on a completed line, above its cover: a gold edge inside the
 * cell, as the downloaded picture edges the line. An inset ring rather
 * than an outline, so cells side by side keep their gap; drawn on a layer
 * of its own because a cover would paint over the cell's own shadow. It is
 * `inset-ring`, never `ring-inset`, which an `inset` colour token turns
 * into the well's colour. Its gold is the edge's (`gold-edge`), not the
 * text's: light darkens the text's to bronze, which around a cover under
 * a mark's blue read as brown.
 */
export const bingoLineRingClass =
  "pointer-events-none absolute inset-0 rounded-6 inset-ring-2 inset-ring-gold-edge sm:inset-ring-3";

/**
 * The row over the card (the reader's count and what they can do, or the
 * editor's hint and save state), at the card's width.
 */
export const bingoBarClass =
  "mx-auto mb-2.5 flex w-full max-w-145 min-w-0 gap-x-3 gap-y-2";

/**
 * The editor's row over the card, a panel: what a press does (or what went
 * wrong) and the save state.
 */
export const bingoEditorBarClass = cn(
  bingoBarClass,
  "items-start justify-between rounded-12 border border-line bg-panel px-3.5 py-2.5",
);

/**
 * The room the editor's hint takes in its row: three lines on a phone and
 * two wider, kept whatever it says, so the card under it does not move when
 * the words change, nor when the editor takes its placeholder's place.
 */
export const bingoEditorHintClass =
  "min-h-[4.2em] min-w-0 flex-1 text-12 leading-[1.4] sm:min-h-[2.8em]";

/** The editor's row under the card: adding, or what a chosen game allows. */
export const bingoEditorActionsClass =
  "mx-auto mt-2.5 flex w-full max-w-145 min-w-0 flex-wrap items-center justify-center gap-2";

/**
 * The reader's row: the count and "BINGO!" on a line as tall as the pill,
 * then what they can do (a button, or a line for a visitor), under it on a
 * phone and at the line's end from 621px. On one line on a phone, "BINGO!"
 * arriving pushed the button under the count and the card down with it,
 * under the finger that had just marked it.
 */
export const bingoMarkingBarClass = cn(
  bingoBarClass,
  "flex-col items-start sm:min-h-8 sm:flex-row sm:items-center sm:justify-between",
);

/** The count's line, as tall as the "BINGO!" pill it may hold. */
export const bingoCountClass =
  "m-0 flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-13 text-dim";

/** A visitor's line about their marks, one 16px line. */
export const bingoVisitorNoteClass = "text-11 leading-4 text-muted";
