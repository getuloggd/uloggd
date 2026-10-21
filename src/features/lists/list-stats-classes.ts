import { cn } from "@/shared/utils/utils";

/**
 * The statistics section's frames, as class strings, read by the section and
 * by its placeholder (`ListStatsSkeleton`), so the two cannot drift. A plain
 * module, so the server page and its placeholders both read it.
 */

/** The section under a list's games, at the comments' distance. */
export const listStatsSectionClass = "mt-9 grid min-w-0 gap-3";

/** A chart's panel: the tier board's frame (12px, the edge, the panel). */
export const listStatsPanelClass =
  "m-0 min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-5";

/** The breakdowns, one column on a phone and two from 768px. */
export const listStatsPanelsClass = "grid min-w-0 gap-3 md:grid-cols-2";

/** Pixels between two lines of dots in a row of the tier plot. */
export const PLOT_LANE_STEP = 9;

/** A plot row as tall as its lines of dots, never under the median mark. */
export function plotRowHeight(lanes: number) {
  return Math.max(28, Math.ceil((lanes - 1) / 2) * 2 * PLOT_LANE_STEP + 20);
}

/**
 * The plot's rows and its axis share their columns: the tier's plate, the
 * track, the median's value. On a phone the plate and the value move to a
 * line over the track, so the track has the panel's whole width.
 */
export const plotRowColumnsClass =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] sm:grid-cols-[4.5rem_minmax(0,1fr)_3rem]";

/**
 * A row reads as the board's row at the plot's scale
 * (`tier-board-classes.ts`): the plate is the label block, in the tier's
 * colour with its name bold, joined to a track tinted with the colour at the
 * board's 8%, the two at 8px corners. The row's `style` carries the colour
 * (`tierColorStyle`); without one (the placeholder) the track is the panel.
 */
export const plotPlateClass =
  "grid min-w-0 place-items-center rounded-l-8 bg-(--tier) px-1 py-1 text-center text-(--tier-ink) max-sm:hidden";
export const plotTrackClass =
  "relative min-w-0 self-stretch rounded-8 bg-[color-mix(in_srgb,var(--tier,var(--color-panel))_8%,var(--color-panel))] sm:rounded-l-none";
/**
 * A dot's ring, in the track's own colour, keeps touching dots apart. On
 * the light and gray themes a 1px edge inside it, the text colour at 40%,
 * holds the dot at 3:1 against its track: the author's colours are dots on
 * white there, and ten of the twelve presets fell under 3:1 (the pale blue
 * at 1.54:1, the yellow at 1.85:1), as did the grey on gray's track (2.97:1).
 * The dark themes hold 4.28:1 or more without it.
 */
export const plotDotRingClass = cn(
  "ring-2 ring-[color-mix(in_srgb,var(--tier,var(--color-panel))_8%,var(--color-panel))]",
  "[[data-theme=light]_&]:inset-ring-1 [[data-theme=light]_&]:inset-ring-fg/40",
  "[[data-theme=gray]_&]:inset-ring-1 [[data-theme=gray]_&]:inset-ring-fg/40",
);

/** The row of figures. */
export const listStatsTilesClass = "flex min-w-0 flex-wrap gap-2.75";

/**
 * One figure of `count`, drawn as "Os números" draws its own
 * (`recapFigureClass`): two to a row on a phone and four from 768px, growing
 * to fill a short last row, and where the count would leave the last figure
 * alone on its row the first one is wide instead, so the columns stay even.
 */
export function listStatsTileClass(index: number, count: number) {
  const lead = index === 0 && count > 1;
  return cn(
    "grid min-w-0 grow content-start gap-1.25 rounded-12 border border-edge bg-panel px-4.25 py-3.75",
    "basis-[calc((100%_-_0.6875rem)/2_-_1px)] md:basis-[calc((100%_-_3*0.6875rem)/4_-_1px)]",
    lead && count % 2 === 1 && "basis-full",
    lead &&
      count % 4 === 1 &&
      "md:basis-[calc((100%_-_3*0.6875rem)/2_+_0.6875rem_-_1px)]",
  );
}
