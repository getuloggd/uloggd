import { cn } from "@/shared/utils/utils";
import { listPreviewFrameClass } from "./list-preview-card";

/**
 * A shelf of preview cards, waiting: each card's frame (the picture's own,
 * `listPreviewFrameClass`, so it is the size the fan or the board lands
 * at) and its lines at their heights: the name, the facts and a line of the
 * description.
 *
 * Drawn by the route's `loading.tsx` and again by the collection when a
 * filter is asked for with nothing on screen yet, so the two moments show
 * the same placeholder. Lists and awards share the card, so they share this.
 * It drew a bare fan of five covers, 86% of the card's width and 11px over
 * the name, where the card now has a panel the card's width.
 */
export function ListCardsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="lists-row" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <ListCardSkeleton key={index} />
      ))}
    </div>
  );
}

/**
 * One preview card, waiting, in whatever row holds the cards (the lists
 * page's, a profile's lists block).
 */
export function ListCardSkeleton() {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <span className={cn("skeleton-block", listPreviewFrameClass)} />
      <span className="flex h-[1.5em] items-center text-[0.84375rem]">
        <span className="skeleton-block h-3 w-[68%] rounded-4" />
      </span>
      <span className="flex h-[1.5em] items-center gap-2.5 text-[0.65625rem]">
        <span className="skeleton-block h-2.5 w-10 rounded-4" />
        <span className="skeleton-block h-2.5 w-12 rounded-4" />
        <span className="skeleton-block h-2.5 w-6 rounded-4" />
        <span className="skeleton-block h-2.5 w-6 rounded-4" />
      </span>
      <span className="mt-0.5 flex h-[1.5em] items-center text-[0.71875rem]">
        <span className="skeleton-block h-2.5 w-[86%] rounded-4" />
      </span>
    </div>
  );
}
