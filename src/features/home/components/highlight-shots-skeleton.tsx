/**
 * The community screenshots on the home page, waiting: four tiles in the
 * grid and the tile frame `CommunityHighlights` lands in (the picture, then
 * the game's name, the byline and the likes and comments), with bars where
 * the words go.
 *
 * Each line is drawn at the page's own height: the picture's clamp (the same
 * class), the name's 18px (12px type on 1.5), the byline's 18px face pulled
 * 2px up as `.list-preview-owner` pulls it, and the counts' 15px (10px type),
 * 5px apart. The tiles were the picture alone, 64px short of a real one, so
 * on a phone the recent reviews under them waited about 50px higher than they
 * landed.
 *
 * On a phone the grid shows the first two, by the same rule that hides the
 * real tiles past the second (`.home-highlight-shot:nth-child(n + 3)`).
 */
export function HighlightShotsSkeleton() {
  return (
    <div className="home-highlight-photo-grid" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div className="home-highlight-shot" key={index}>
          <span className="skeleton-block home-highlight-photo-loading" />
          <span className="flex h-4.5 items-center">
            <span className="skeleton-block h-3 w-3/4 rounded-4" />
          </span>
          <span className="-mt-0.5 flex h-4.5 min-w-0 items-center gap-1.25">
            <span className="skeleton-block size-4.5 flex-none rounded-full" />
            <span className="skeleton-block h-2.75 w-20 max-w-full rounded-4" />
          </span>
          <span className="flex h-3.75 items-center gap-2.5">
            <span className="skeleton-block h-2.5 w-6 rounded-4" />
            <span className="skeleton-block h-2.5 w-6 rounded-4" />
          </span>
        </div>
      ))}
    </div>
  );
}
