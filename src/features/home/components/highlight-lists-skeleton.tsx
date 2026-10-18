import { listPreviewFrameClass } from "@/features/lists/components/list-preview-card";
import { cn } from "@/shared/utils/utils";

/**
 * The row of popular lists on the home page, as tall as the tallest card it
 * can hold, whatever lists it holds.
 *
 * Its cards are the three most liked public lists, and a `ListPreviewCard`
 * can be a different height for each of them: the picture is one frame for
 * every kind (`listPreviewFrameClass`, the card's width at 5:2, 7px above
 * the name), but the name takes one line or two, the description none, one
 * or two. The row was as tall as whichever card was tallest, so neither the
 * placeholder (a 280px block) nor anything else could know where the
 * screenshots and the recent reviews under it would land: 14px apart on a
 * phone with the test data.
 *
 * So the row always holds the tallest card: the frame (158px in a card
 * 395px wide, the widest this row has below a window of about 2300px, where
 * the screenshots' column is the taller one anyway) and its 7px, two lines
 * of the name (13.5px type on the home's 1.25), the byline (its 18px face,
 * pulled 2px up), the facts (10.5px on 1.5), two lines of the description
 * (11.5px on 1.5) 2px under them, and the cards' 4px gaps. The px parts come
 * from rules in px (`tooltips.css`, `previews.css`), the rem parts from type
 * in rem, so it follows the reading size too. 283px at the default size.
 * The cards sit at the top of the row at their own height (`*:self-start`
 * on both grids), as they already did beside a taller neighbour: a card
 * stretched to the row made the empty room under it part of its link.
 */
export const HIGHLIGHT_LIST_ROW =
  "auto-rows-[minmax(calc(181px_+_6.375rem),auto)]";

/**
 * The popular lists, waiting: three cards in that row, each drawn as the
 * card's own lines at their heights (the picture's frame, one line of the
 * name, the byline, the facts, two lines of the description), so the row is
 * the page's and the bars sit where the words land. Shorter than the row, as the
 * common card is, so the row's own height is the one that counts at every
 * reading size.
 */
export function HighlightListsSkeleton() {
  return (
    <div
      className={cn(
        "home-highlight-list-grid *:self-start",
        HIGHLIGHT_LIST_ROW,
      )}
      aria-hidden="true"
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div className="grid min-w-0 content-start gap-1" key={index}>
          <span
            className={cn("skeleton-block", listPreviewFrameClass, "rounded-9")}
          />
          <span className="flex h-[1.25em] items-center text-[0.84375rem]">
            <span className="skeleton-block h-3 w-4/5 rounded-4" />
          </span>
          <span className="-mt-0.5 flex h-4.5 min-w-0 items-center gap-1.25">
            <span className="skeleton-block size-4.5 flex-none rounded-full" />
            <span className="skeleton-block h-2.75 w-20 max-w-full rounded-4" />
          </span>
          <span className="flex h-[1.5em] items-center gap-2.5 text-[0.65625rem]">
            <span className="skeleton-block h-2.5 w-10 rounded-4" />
            <span className="skeleton-block h-2.5 w-12 rounded-4" />
            <span className="skeleton-block h-2.5 w-6 rounded-4" />
            <span className="skeleton-block h-2.5 w-6 rounded-4" />
          </span>
          <span className="mt-0.5 block text-[0.71875rem]">
            <span className="flex h-[1.5em] items-center">
              <span className="skeleton-block h-2.5 w-full rounded-4" />
            </span>
            <span className="flex h-[1.5em] items-center">
              <span className="skeleton-block h-2.5 w-3/5 rounded-4" />
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
