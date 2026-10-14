import { TabBarSkeleton } from "@/components/ui/tabs";
import { consolePanelClass } from "@/features/moderation/components/console-classes";
import { cn } from "@/shared/utils/utils";

/**
 * The Arcade view before its reads land, drawn by the console's loading
 * state and by the view itself: the frame with its tabs, the queue's row of
 * filters, rows of the list at their height, and the pane beside them from
 * `lg`. The same boxes as the markup, so nothing moves when the data does.
 */

/** One row of a list of games: the icon, two lines, and a pill. */
export function ArcadeRowSkeleton({ index }: { index: number }) {
  return (
    <span className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line px-3.5 py-2.5 last:border-b-0">
      <span className="skeleton-block size-8 rounded-[22%]" />
      <span className="grid min-w-0 gap-1.5">
        <span
          className="skeleton-block h-3.5"
          style={{ width: `${[64, 48, 72, 56, 40, 68, 52, 60][index % 8]}%` }}
        />
        <span className="skeleton-block h-3 w-1/2" />
      </span>
      <span className="skeleton-block h-5 w-16 rounded-full" />
    </span>
  );
}

/** The pane's waiting shape: a heading, a few facts and a card. */
export function ArcadeItemSkeleton() {
  return (
    <span className="grid min-w-0 content-start gap-4 p-4 sm:p-5" aria-hidden>
      <span className="flex min-w-0 items-center gap-3">
        <span className="skeleton-block size-12 flex-none rounded-[22%]" />
        <span className="grid min-w-0 flex-1 gap-2">
          <span className="skeleton-block h-4.5 w-56 max-w-full" />
          <span className="skeleton-block h-3 w-40 max-w-full" />
        </span>
      </span>
      <span className="skeleton-block block h-10 w-full rounded-8" />
      <span className="grid gap-2">
        <span className="skeleton-block h-3 w-24" />
        <span className="skeleton-block h-3.5 w-3/4" />
        <span className="skeleton-block h-3.5 w-2/3" />
        <span className="skeleton-block h-3.5 w-1/2" />
      </span>
      <span className="skeleton-block block h-40 w-full rounded-10" />
    </span>
  );
}

/** A list of games beside its pane, as the queue and Publicados draw them. */
export function ArcadeListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="lg:grid lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)]">
      <span className="block min-w-0 lg:border-r lg:border-line">
        {Array.from({ length: rows }, (_, index) => (
          <ArcadeRowSkeleton key={index} index={index} />
        ))}
      </span>
      <span className="hidden min-w-0 lg:block">
        <ArcadeItemSkeleton />
      </span>
    </div>
  );
}

/** The toolbar under the tabs: a filter row and a button. */
export function ArcadeToolbarSkeleton() {
  return (
    <div className="flex min-w-0 items-center gap-2 border-b border-line px-2.5 py-2 sm:px-3">
      <span className="skeleton-block h-9 w-56 max-w-full rounded-8 pointer-coarse:h-10" />
      <span className="skeleton-block ml-auto size-9 rounded-8 pointer-coarse:size-10" />
    </div>
  );
}

/** The whole view, as the console's loading state draws it. */
export function ArcadeViewSkeleton() {
  return (
    <div className={cn(consolePanelClass)} aria-hidden>
      <div className="border-b border-line">
        <TabBarSkeleton count={3} className="border-b-0 px-1 sm:px-1.5" />
      </div>
      <ArcadeToolbarSkeleton />
      <ArcadeListSkeleton />
    </div>
  );
}
