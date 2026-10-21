/**
 * The feed's frame, shared by the stream (`ActivityStream`) and what it
 * waits in (`StreamSkeleton`), so the placeholder takes two columns exactly
 * where the posts do.
 */

/**
 * The query container the columns are decided by: the stream's own width,
 * not the window's, so a profile block in a third of the page stays one
 * column.
 */
export const streamFrameClass = "@container/stream min-w-0";

/** 12px between posts on a phone and 16px from 621px; 10px when tight. */
export function streamGapClass(tight: boolean) {
  return tight ? "gap-2.5" : "gap-3 sm:gap-4";
}

/** Two columns once the stream is 856px wide: two 420px cards and the gap. */
export const streamColumnsClass = "@min-[856px]/stream:grid-cols-2";

/**
 * A column of posts at their own height, at the stream's gap. Narrower than
 * two columns it steps aside (`contents`), and the posts are one column.
 */
export const streamColumnClass =
  "contents @min-[856px]/stream:flex @min-[856px]/stream:min-w-0 @min-[856px]/stream:flex-col @min-[856px]/stream:gap-[inherit]";
