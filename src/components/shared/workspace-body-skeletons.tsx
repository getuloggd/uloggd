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
 * gallery's placeholder cards sit in a `.screenshot-gallery-grid` of their
 * own, so counting that grid's children before this mark is gone counts nine
 * rectangles and calls them screenshots.
 */

import { TabBarSkeleton } from "@/components/ui/tabs";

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
 * The screenshot gallery: its filter tabs, the filter workbench (search, then
 * the game, spoiler and order pickers), the results heading and the grid, in
 * the order and with the spacing `ShotsGallery` lands in.
 */
export function ShotsBodySkeleton() {
  return (
    <div aria-busy="true" aria-hidden data-shelf-skeleton="gallery">
      <TabBarSkeleton count={3} className="mb-3.5" />
      <div className="grid gap-2.5 rounded-12 border border-edge bg-panel p-3 max-sm:p-2.25">
        <span className="skeleton-block h-11 rounded-9" />
        <div className="flex flex-wrap gap-1.75">
          {Array.from({ length: 3 }, (_, index) => (
            <span
              className="skeleton-block h-10 flex-[0_1_140px] rounded-8 max-[760px]:flex-[1_1_150px] max-sm:basis-[calc(50%-4px)] max-[390px]:basis-full"
              key={index}
            />
          ))}
        </div>
      </div>
      <div className="mt-7 mb-3.5 flex items-end justify-between gap-6 max-sm:mt-5.5">
        <span className="skeleton-block h-5.5 w-48 rounded-6" />
        <span className="skeleton-block h-2.75 w-75 max-w-[40%] rounded-4 max-[760px]:hidden" />
      </div>
      {/* The gallery is the page: a grid of covers, not a stream of text. */}
      <div className="screenshot-gallery-grid">
        {Array.from({ length: 9 }, (_, index) => (
          <div
            className="screenshot-gallery-slot shots-loading-slot"
            key={index}
          >
            <span className="skeleton-block shots-loading-card" />
            <span className="skeleton-block" />
            <span className="skeleton-block" />
            <span className="skeleton-block" />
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
