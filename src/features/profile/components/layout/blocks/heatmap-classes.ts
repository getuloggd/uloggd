import { cn } from "@/shared/utils/utils";
import { ALIGNED_BOX } from "../layout-grid";

/**
 * The activity map's measures, shared by the map and its placeholder so the
 * one hands over to the other in place.
 *
 * The map and the line under it sit in one frame as wide as the block, up
 * to a week column of 2.5rem (the weekday labels' column besides): on a
 * phone the squares share the width as they always did, and in a wide block
 * they grow to that measure, with the caption and the legend at the frame's
 * edges rather than at the block's (QA, 2026-12-02: at 1440 the map filled
 * 40% of its block and left the rest empty). Where the frame sits in a wider
 * block is the block's alignment (`ALIGNED_BOX`), as for any other block;
 * it was always centred until 2026-12-06. `--weeks` is set on the frame.
 */
export const heatmapFrameClass = cn(
  "flex w-full max-w-[calc(var(--weeks)*2.5rem+1.5rem)] min-w-0 flex-col gap-3",
  ALIGNED_BOX,
);

/** A column per week after the labels' column, a row per weekday. */
export const heatmapGridClass =
  "grid w-full grid-flow-col grid-cols-[auto_repeat(var(--weeks),minmax(0,1fr))] grid-rows-7 gap-0.75";
