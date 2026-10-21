import {
  listStatsPanelClass,
  listStatsPanelsClass,
  listStatsSectionClass,
  listStatsTileClass,
  listStatsTilesClass,
  plotRowColumnsClass,
  plotRowHeight,
} from "@/features/lists/list-stats-classes";
import { cn } from "@/shared/utils/utils";

/**
 * A line of words, waiting: a bar in a line box of the words' own size
 * (`className`, the real text's classes), so the line is as tall as the one
 * it stands for at every reading size.
 */
function Line({ className, width }: { className?: string; width: string }) {
  return (
    <span className={cn("block", className)}>
      <span
        className={cn(
          "inline-block h-[0.9em] skeleton-block rounded-4 align-[-0.1em]",
          width,
        )}
      />
    </span>
  );
}

/**
 * The statistics section while its numbers are read, in the section's own
 * frames (`list-stats-classes.ts`): the heading and its line, the row of
 * figures, on a tierlist the plot's panel with one row per tier that holds
 * a game, and two panels of bars. The page knows how many tiers and figures
 * to expect, so the plot does not grow when it arrives; the bars' panels
 * are a guess, below everything else on the page but the comments.
 */
export function ListStatsSkeleton({
  tiles,
  tiers = 0,
  panels = 2,
}: {
  tiles: number;
  /** Rows of the tier plot; 0 on a list without tiers. */
  tiers?: number;
  panels?: number;
}) {
  return (
    <div
      className={listStatsSectionClass}
      aria-busy="true"
      aria-hidden
      data-list-stats-loading
    >
      <div className="grid min-w-0 gap-1">
        <Line className="text-17 sm:text-18" width="w-36" />
        {/* The sentence under it takes two lines on a phone. */}
        <p className="m-0 text-12 leading-normal">
          <Line width="w-[min(30rem,88%)]" />
          <Line className="sm:hidden" width="w-[55%]" />
        </p>
      </div>
      {tiles > 0 && (
        <div className={listStatsTilesClass}>
          {Array.from({ length: tiles }, (_, index) => (
            <div key={index} className={listStatsTileClass(index, tiles)}>
              <Line className="text-11" width="w-[70%]" />
              <Line className="text-20 leading-tight" width="w-14" />
              <Line className="text-11" width="w-[55%]" />
            </div>
          ))}
        </div>
      )}
      {tiers > 0 && (
        <div className={listStatsPanelClass}>
          <div className="grid gap-1">
            <Line className="text-15" width="w-48 max-w-full" />
            {/* The lead: three lines on a phone, two from 621px. */}
            <p className="m-0 max-w-[640px] text-12 leading-normal">
              <Line width="w-[92%]" />
              <Line width="w-[84%]" />
              <Line className="sm:hidden" width="w-[40%]" />
            </p>
          </div>
          <div className="mt-4 grid gap-3 sm:gap-0.5">
            {Array.from({ length: tiers }, (_, index) => (
              <div key={index} className={plotRowColumnsClass}>
                <span className="mb-1 skeleton-block h-5 w-16 rounded-6 sm:hidden" />
                <span className="skeleton-block rounded-l-8 rounded-r-none max-sm:hidden" />
                <span
                  className="skeleton-block rounded-8 sm:rounded-l-none"
                  style={{ height: plotRowHeight(1) }}
                />
                <span className="max-sm:hidden" />
              </div>
            ))}
            <span className="mt-1 h-5" />
          </div>
          {/* The legend's three entries, the axis's own on a line of its
              own on a phone, as the words wrap. */}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-11">
            <Line width="w-14" />
            <Line width="w-24" />
            <Line width="w-[16rem] max-w-full" />
          </div>
          <span className="mt-3 block h-px bg-line" />
          <span className="mt-2 block skeleton-block h-8 w-32 rounded-8" />
        </div>
      )}
      <div className={listStatsPanelsClass}>
        {Array.from({ length: panels }, (_, index) => (
          <div key={index} className={listStatsPanelClass}>
            <span className="block skeleton-block h-5 w-24 rounded-4" />
            <span className="mt-1 block skeleton-block h-4 w-[60%] rounded-4" />
            <div className="mt-3.5 grid gap-2.5">
              {[92, 70, 52, 40, 28].map((width) => (
                <div
                  key={width}
                  className="grid grid-cols-[minmax(5.25rem,8rem)_minmax(0,1fr)_auto] items-center gap-2.5"
                >
                  <span className="skeleton-block h-3.5 w-[80%] rounded-4" />
                  <span
                    className="skeleton-block h-2.5 rounded-r-4"
                    style={{ width: `${width}%` }}
                  />
                  <span className="skeleton-block h-3.5 w-4 rounded-4" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
