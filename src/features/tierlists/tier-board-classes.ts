import type { CSSProperties } from "react";
import { cn } from "@/shared/utils/utils";
import { readableInk } from "@/features/tierlists/tier-color";

/**
 * A tier as the board draws it, in class strings that the board, the editor,
 * their placeholder, the statistics' dot plot and the list card's miniature
 * all read, so the five stay one family. A plain module, so Server and
 * Client Components both import it.
 *
 * The owner, comparing the board with a friend's anime ranking site
 * (2026-10-20): "o tamanho da fonte também nas tierlists são bem pequenas,
 * seria bom algo tipo no tamanho dessa do meu amigo, claro que não tão
 * grande, mas elegante". So each tier is a rounded panel faintly tinted with
 * its colour, opening on a block painted in it, where the name is set large
 * and bold over a pill with how many games the tier holds. The name used to
 * shrink with its length down to 7.5px; now it steps down to the body size
 * (13px) and wraps to as many lines as the row holds (`labelLines`), its
 * whole text in the tooltip.
 */

/**
 * The tier's colour, the ink over it and the pill's fill, as properties the
 * classes below read. The colour is the author's, so it comes from data and
 * goes in `style`. The pill takes the ink's opposite, translucent, so it
 * lifts the number away from the colour rather than darkening the text's
 * ground (black ink at 10% darker fell under 4.5:1 on the grey and the
 * violet).
 */
export function tierColorStyle(color: string): CSSProperties {
  const ink = readableInk(color);
  return {
    "--tier": color,
    "--tier-ink": ink,
    "--tier-pill":
      ink === "#ffffff" ? "rgb(0 0 0 / 0.28)" : "rgb(255 255 255 / 0.38)",
  } as CSSProperties;
}

/**
 * The label's width: 76px on a phone, which keeps three covers to a line at
 * 375px and up, and 60px below that (three at 360px); 100px from 621px,
 * which keeps six at 768px beside the rail; 120px from 1024px. A custom
 * property, so the board's two columns, the editor's three and the
 * placeholder's share it. Measured in Inter bold, the block holds the
 * longest word of each step on one line: "Obra-prima" is 71px at 13px
 * against the phone's 72px, 76px at 14px against 84px from 621px.
 */
const labelWidth =
  "[--tier-label:4.75rem] max-[374px]:[--tier-label:3.75rem] sm:[--tier-label:6.25rem] lg:[--tier-label:7.5rem]";

/** The rows, one under the other. */
export const tierBoardClass = "grid min-w-0 gap-2";

/**
 * The tier's colour mixed faintly into a row's fill (8%) and edge (22%), low
 * enough that the covers stay what the eye goes to in every theme; a row
 * without a colour (the placeholder) is the plain panel.
 */
const tierTintClass = cn(
  "border-[color-mix(in_srgb,var(--tier,var(--color-edge))_22%,var(--color-edge))]",
  "bg-[color-mix(in_srgb,var(--tier,var(--color-panel))_8%,var(--color-panel))]",
);

/**
 * One tier: the label block and its games, in a panel at the cards' 12px
 * in the tier's tint.
 */
export const tierRowClass = cn(
  labelWidth,
  "grid min-w-0 grid-cols-[var(--tier-label)_minmax(0,1fr)] overflow-hidden rounded-12 border",
  tierTintClass,
);

/** The block's layout, the name over the count, centred, without its colour. */
const tierLabelLayoutClass =
  "flex min-w-0 flex-col items-center justify-center gap-1.5 px-0.5 py-2 text-center sm:px-2 lg:px-2.5";

/** The block in the tier's colour: the name over the count, centred. */
export const tierLabelClass = cn(
  tierLabelLayoutClass,
  "bg-(--tier) text-(--tier-ink)",
);

/**
 * The size of the small button at the top of the block in the editor (the
 * grip that moves a tier, a pyramid's pencil): 24px, 32px under a finger.
 */
export const tierLabelToolSizeClass = "size-6 pointer-coarse:size-8";

/** The covers, wrapping; an empty tier keeps one cover's height. */
export const tierGamesClass =
  "flex min-h-31 min-w-0 flex-wrap content-start gap-1 p-1.5";

/** A cover on the board, 84 by 112. */
export const tierCoverClass =
  "block flex-none overflow-hidden rounded-5 bg-raised";
export const tierCoverImageClass = "block h-28 w-21 object-cover";

/**
 * A tier in the editor (`TierlistEditor`) and its placeholder: the board's
 * row with its tools after the games, a column at the end from 621px and on
 * a phone a strip under the covers, so the label keeps the board's width
 * and the covers their three to a row.
 */
export const tierEditRowClass = cn(
  tierRowClass,
  "sm:grid-cols-[var(--tier-label)_minmax(0,1fr)_auto]",
);
/** The colour block's place in an edited row: beside the tools' strip too. */
export const tierEditLabelClass = "row-span-2 sm:row-span-1";

/**
 * The tools of a tier in the editor (sort, edit, delete, each a small icon
 * button): stacked from 621px to 1023px, so the covers keep five to a line
 * at 768px.
 */
export const tierEditToolsClass =
  "col-start-2 flex items-center justify-end gap-0.5 px-1.5 pb-1.5 sm:col-start-3 sm:flex-col sm:justify-center sm:border-l sm:border-line sm:p-1.5 lg:flex-row";

/**
 * The editor's frame around the board, still drawn by the legacy
 * `features/tierlists/styles/editor.css`: the bar over the board (what a
 * drag does and the save state, 28px tall even while it says nothing) and
 * the pool under it, the header over the games not ranked yet. Named here
 * so the editor and its placeholder read one set of strings, and a move to
 * utilities changes both. Not `.tierlist-editor`, the editor's root, which
 * the specs wait for, so the placeholder must not carry it.
 */
export const tierEditorBarClass = "tierlist-editor-bar";
export const tierSaveStateClass = "tierlist-save-state";
export const tierPoolClass = "tierlist-pool";
export const tierPoolGamesClass = "tierlist-pool-games";

/**
 * A pyramid (2026-10-30): five rows, the k-th from the top holding k games,
 * each the board's row (its tint, its colour block, the name over the
 * count) holding exactly its places, and the rows centred one under the
 * other so the board reads as the shape. The colour block is one place
 * wide, so the k-th row is k + 1 places and the five step out evenly on
 * both sides; a block of the board's 76 to 120px made the top row mostly
 * label.
 *
 * A place is measured against the board (a size container, `@container`):
 * the bottom row is six places plus 30px (the edge, the games' padding and
 * their four gaps), so a place is a sixth of what is left, and 84px at
 * most, the board's cover. 56 by 75px at 390px, 51px at 360px, 84 by 112px
 * once the board is 534px wide. Literal, for Tailwind to see.
 */
const pyramidPlaceWidth = "w-[min(5.25rem,calc((100cqw_-_1.875rem)/6))]";

/** The five rows, centred one under the other. */
export const pyramidBoardClass =
  "@container grid min-w-0 justify-items-center gap-2";

/** One row: as wide as its block and its places, in the tier's tint. */
export const pyramidRowClass = cn(
  "grid max-w-full min-w-0 grid-cols-[auto_minmax(0,auto)] overflow-hidden rounded-12 border",
  tierTintClass,
);

/** The colour block, one place wide. */
export const pyramidLabelClass = cn(tierLabelClass, pyramidPlaceWidth);
/** The block's room in the placeholder, without its colour's fill. */
export const pyramidLabelSpaceClass = cn("block", pyramidPlaceWidth);
/**
 * The block's room in the editor's placeholder, laid out as the block, for
 * what it holds there: on a phone the pencil, the name and the count stand
 * taller than a row's places (100px against 89px at 390px).
 */
export const pyramidLabelRoomClass = cn(
  tierLabelLayoutClass,
  pyramidPlaceWidth,
);

/** The row's places, side by side; they wrap only if a row ever held more. */
export const pyramidPlacesClass =
  "flex min-w-0 flex-wrap items-center gap-1 p-1.5";

/**
 * A place's size and shape, 3:4, for a cover, an empty place and the
 * placeholder alike (a fill here would paint over the placeholder's).
 */
export const pyramidPlaceClass = cn(
  "block aspect-3/4 flex-none overflow-hidden rounded-5",
  pyramidPlaceWidth,
);

/** A cover in its place, the board's raised fill behind it. */
export const pyramidCoverClass = cn(pyramidPlaceClass, "bg-raised");
export const pyramidCoverImageClass = "block size-full object-cover";

/**
 * A place nobody has filled: its outline in the tier's colour over a
 * breath of it, so the row's room shows without reading as a game.
 */
export const pyramidEmptyClass = cn(
  pyramidPlaceClass,
  "border border-dashed border-[color-mix(in_srgb,var(--tier,var(--color-edge))_45%,var(--color-edge))] bg-[color-mix(in_srgb,var(--tier,var(--color-panel))_5%,transparent)]",
);

export type TierLabelScale = "board" | "plot" | "card";

/**
 * The name's size by how long it is: a letter or two is a display letter, a
 * short word a heading, and longer names step down to what still sets their
 * longest word on one line of the block, never under the body size on the
 * board. Each scale is a row of literal classes so Tailwind sees them.
 */
const labelSizes: Record<TierLabelScale, readonly string[]> = {
  board: [
    "text-28 leading-none sm:text-30",
    "text-20 leading-none sm:text-24",
    "text-16 leading-[1.1] sm:text-19",
    "text-14 leading-[1.15] sm:text-17",
    "text-13 leading-[1.15] sm:text-14 lg:text-15",
  ],
  // Two lines of the longest fit the plot's 28px row (`plotPlateClass`).
  plot: [
    "text-20 leading-none",
    "text-16 leading-none",
    "text-13 leading-[1.1]",
    "text-12 leading-[1.1]",
    "text-11 leading-[1.1]",
  ],
  // In a card the rows are 21 to 80px tall with the frame, so the name is
  // sized by its row (a size container, `cqh`): half the row for a letter,
  // between 12 and 24px; never under 10px for the longest.
  card: [
    "text-[clamp(0.75rem,50cqh,1.5rem)] leading-none",
    "text-[clamp(0.6875rem,34cqh,1.125rem)] leading-none",
    "text-[clamp(0.625rem,30cqh,1rem)] leading-[1.1]",
    "text-[clamp(0.625rem,26cqh,0.875rem)] leading-[1.1]",
    "text-[clamp(0.625rem,24cqh,0.8125rem)] leading-[1.1]",
  ],
};

/**
 * How many lines the name may take before an ellipsis cuts it. On the board,
 * as many as the row's 124px holds over the count (40px of padding, gap and
 * pill) at the longest names' size: five at 13 and 14px, four at 15px from
 * 1024px. A name of the 30 characters a tier may have takes four lines at
 * most in the phone's block, five in the narrower one under 375px and three
 * from 621px, so every one reads whole without the row growing, where two
 * lines cut "Larguei no meio do caminho" after "meio do". The plot's plates
 * and the card's rows are as tall as their rows, and keep two.
 */
const labelLines: Record<TierLabelScale, string> = {
  board: "line-clamp-5 lg:line-clamp-4",
  plot: "line-clamp-2",
  card: "line-clamp-2",
};

/** 0 for a letter or two, then up to 4 for long names with long words. */
export function tierLabelStep(label: string) {
  const text = label.trim();
  const longest = Math.max(0, ...text.split(/\s+/).map((word) => word.length));
  if (text.length <= 2) return 0;
  if (text.length <= 4) return 1;
  if (longest <= 6 && text.length <= 9) return 2;
  if (longest <= 9 && text.length <= 14) return 3;
  return 4;
}

/** The tier's name: bold, its size by its length, its lines by its scale. */
export function tierNameClass(label: string, scale: TierLabelScale = "board") {
  return cn(
    "max-w-full font-bold tracking-[-0.02em] wrap-break-word hyphens-auto",
    labelLines[scale],
    labelSizes[scale][tierLabelStep(label)],
  );
}

/** How many games the tier holds, on the ink's opposite. */
export const tierCountClass =
  "rounded-full bg-(--tier-pill) px-1.5 text-11 leading-4.5 font-semibold whitespace-nowrap tabular-nums";
