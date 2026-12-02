/**
 * The bodies of the profile workspaces, waiting.
 *
 * Each is drawn in two places that have to match. The route's `loading.tsx`
 * shows it under a placeholder hero while the frame is on its way, and the
 * workspace shows it again once the frame has arrived and its data is still
 * being read by the browser. When those were two different drawings, opening a
 * page swapped one skeleton for another before anything real appeared, which is
 * the page appearing to change its mind.
 *
 * Each carries `data-shelf-skeleton`, the one mark that says "the frame is
 * here and the body is not". It is what the home page's placeholders use, and
 * it is how anything outside can tell a drawing of a grid from the grid: the
 * gallery's placeholder cards sit in a grid drawn exactly like the gallery's,
 * so counting a grid's children before this mark is gone counts twelve
 * rectangles and calls them screenshots.
 */

import { TabBarSkeleton } from "@/components/ui/tabs";
import {
  collectionFiltersClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";
import {
  shotGridClass,
  shotTileClass,
} from "@/features/screenshots/screenshot-classes";
import {
  CardCaptionSkeleton,
  cardPictureSpaceClass,
} from "@/components/shared/card-caption";
import { cn } from "@/shared/utils/utils";

/** The reviews and journeys stream. */
export function ArchiveStreamSkeleton() {
  return (
    <div
      className="reviews-loading-stream"
      aria-busy="true"
      aria-hidden
      data-shelf-skeleton="stream"
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div className="reviews-loading-entry" key={index}>
          <span className="skeleton-block" />
          <div>
            <header>
              <span className="skeleton-block" />
              <div>
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </div>
              <span className="skeleton-block" />
            </header>
            <span className="skeleton-block reviews-loading-verb" />
            <span className="skeleton-block reviews-loading-rating" />
            <div className="reviews-loading-copy">
              <span className="skeleton-block" />
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </div>
            <footer>
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </footer>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The Galeria: its Shots and Clips tabs, the filter workbench (the search,
 * then the game, spoiler and order pickers), the results heading and the
 * grid, in the order and with the spacing `ShotsGallery` lands in. The grid
 * and its tiles are the gallery's own classes, so the columns at every width
 * and the 16:9 pictures are the ones that arrive.
 */
export function ShotsBodySkeleton({ owner = false }: { owner?: boolean }) {
  return (
    <div aria-busy="true" aria-hidden data-shelf-skeleton="gallery">
      <TabBarSkeleton count={2} className="mb-3.5" />
      <div className={collectionToolbarClass}>
        <span className="skeleton-block h-11 min-w-0 rounded-9 lg:min-w-60 lg:flex-[1_1_260px]" />
        {/* The game, the spoilers and the order: a row each on a phone,
            where each takes the whole row; one row from 621px, beside the
            search from 1024px. */}
        <div className={collectionFiltersClass}>
          <span className="skeleton-block h-10 flex-auto rounded-8 max-sm:basis-full md:w-40 md:flex-none" />
          <span className="skeleton-block h-10 flex-auto rounded-8 max-sm:basis-full md:w-40 md:flex-none" />
          <span className="skeleton-block h-10 flex-auto rounded-8 md:w-40 md:flex-none" />
        </div>
        {/* Grid or list, then the owner's "Nova pasta" at the row's end. */}
        <div className="flex min-w-0 items-center gap-2 lg:ml-auto">
          <span className="skeleton-block h-10 w-19 flex-none rounded-8" />
          {owner && (
            <span className="skeleton-block ml-auto h-11 w-11 rounded-10 sm:w-34" />
          )}
        </div>
      </div>
      {/* The path ("Toda a galeria") and the count, at the path's 17px and
          19px lines. */}
      <div className="mt-7 mb-3.5 flex items-center justify-between gap-6 max-sm:mt-5.5">
        <span className="flex h-[25.5px] items-center sm:h-[28.5px]">
          <span className="skeleton-block h-5.5 w-36 rounded-6" />
        </span>
        <span className="skeleton-block h-3 w-24 rounded-4" />
      </div>
      {/* The gallery is the page: a grid of pictures, not a stream of text.
          Twelve tiles fill two, three and four columns alike. */}
      <div className={shotGridClass}>
        {Array.from({ length: 12 }, (_, index) => (
          <div className={shotTileClass} key={index}>
            {/* The picture's frame, then the caption's lines at their
                heights: the game's name, the date with the like and the
                comment beside it, a line of the words. */}
            <span
              className={cn(
                "skeleton-block aspect-video w-full rounded-10",
                cardPictureSpaceClass,
              )}
            />
            <CardCaptionSkeleton
              title="w-3/4"
              facts={["w-14"]}
              reactions
              note={["w-[86%]"]}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ConnectionsBodySkeleton() {
  return (
    <div
      className="profile-connections-grid"
      aria-busy="true"
      aria-hidden
      data-shelf-skeleton="connections"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <div className="connection-loading-card" key={index}>
          <i className="skeleton-block" />
          <div>
            <span className="skeleton-block" />
            <span className="skeleton-block" />
          </div>
          <span className="skeleton-block" />
        </div>
      ))}
    </div>
  );
}
