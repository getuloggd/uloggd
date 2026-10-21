import { cn } from "@/shared/utils/utils";
import {
  streamColumnsClass,
  streamFrameClass,
  streamGapClass,
} from "@/features/activity/stream-classes";

/**
 * How tall a placeholder card is, by what the feed holds: in one column,
 * then in two. The posts' own heights vary (a session of one line is 190px,
 * a clip about 400px), so these are the common case: the median height of
 * the feed over every window of a mixed one (clips, shots, sessions with
 * and without notes or pictures, reviews long and short, spoilers),
 * measured 2026-10-21 from 390 to 1920px and shared among its cards. In two
 * columns a card stands for its column's share, and the column that posts
 * placed by estimate fill ends a little lower than half of them, which is
 * why those are taller. Narrower than two columns the share moves by about
 * a tenth with the width (the words wrap, the pictures shrink), so one
 * value holds there and another from 856px.
 *
 * - `reviews`: reviews alone (the home's "Avaliações recentes", a profile's
 *   reviews block): 4 came to 1064px on a phone and 577px at 1440.
 * - `updates`: everything but reviews (the home's "Últimos registros"): 6
 *   came to 1958px on a phone and 1073px at 1440.
 * - `mixed`: every kind (a profile's activity): 8 came to 2269px on a phone
 *   and 1316px at 1440.
 */
export const STREAM_SKELETON_CARD = {
  reviews: "h-[255px] @min-[856px]/stream:h-[276px]",
  updates: "h-[313px] @min-[856px]/stream:h-[356px]",
  mixed: "h-[290px] @min-[856px]/stream:h-[315px]",
} as const;

/**
 * A feed of posts waiting: the stream's frame and gaps (stream-classes.ts),
 * so it takes two columns where the posts will, and a card for each post,
 * drawn as the card is (the cover, the byline and two lines, then the row
 * of buttons under a line), at the height the posts usually come to.
 */
export function StreamSkeleton({
  count,
  posts,
  tight = false,
  className,
}: {
  count: number;
  posts: keyof typeof STREAM_SKELETON_CARD;
  /** The home's latest logs, 10px apart. */
  tight?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(streamFrameClass, className)}
      aria-busy="true"
      aria-hidden
      data-shelf-skeleton="stream"
    >
      <div
        className={cn(
          "grid",
          streamGapClass(tight),
          count > 1 && streamColumnsClass,
        )}
      >
        {Array.from({ length: count }, (_, index) => (
          <div
            key={index}
            className={cn(
              "flex flex-col overflow-hidden rounded-12 border border-edge bg-panel",
              STREAM_SKELETON_CARD[posts],
            )}
          >
            <div className="grid grid-cols-[60px_minmax(0,1fr)] gap-3 p-3.5 sm:grid-cols-[72px_minmax(0,1fr)] sm:gap-4 sm:p-4.5">
              <span className="skeleton-block aspect-3/4" />
              <div className="grid min-w-0 content-start gap-3">
                <span className="flex items-center gap-2.25">
                  <span className="skeleton-block size-8 flex-none rounded-full" />
                  <span className="skeleton-block h-3 w-28 max-w-full rounded-4" />
                </span>
                <span className="skeleton-block h-3 w-3/5 rounded-4" />
                <span className="skeleton-block h-3 w-4/5 rounded-4" />
              </div>
            </div>
            <span className="mt-auto flex gap-2 border-t border-line px-3.5 py-3 sm:px-4.5">
              <span className="skeleton-block h-8 w-11 rounded-8" />
              <span className="skeleton-block h-8 w-24 rounded-8" />
              <span className="skeleton-block h-8 w-20 rounded-8" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
