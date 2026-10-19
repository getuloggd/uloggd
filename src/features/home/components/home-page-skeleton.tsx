import { sectionTitleClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import { HighlightListsSkeleton } from "./highlight-lists-skeleton";
import { HighlightShotsSkeleton } from "./highlight-shots-skeleton";
import { homeIntroActionsClass, homeSectionRowClass } from "./home-ui";
import { ShelfSkeleton } from "./shelf-skeleton";

/**
 * A section heading while the route waits: the heading's own element, so the
 * line is its height, with a bar where the words go. The route's loading
 * state is not given the locale, and the words arrive with the page a moment
 * later in the same place. The title is a flex row, so the bar sits in a
 * span of its own: a flex item with a line in it is the line's height, and
 * the bar alone would be its own 0.9em.
 */
function HeadingBar({ width = "w-44" }: { width?: string }) {
  return (
    <h2 className={sectionTitleClass}>
      <span className="min-w-0">
        <span
          className={cn(
            "skeleton-block inline-block h-[0.9em] max-w-full rounded-6 align-[-0.1em]",
            width,
          )}
        />
      </span>
    </h2>
  );
}

/**
 * Home, waiting, in the order and the frames the page and its client
 * sections draw: the intro band, the community highlights (popular lists
 * beside the screenshots, two thirds and one third, one column on a phone),
 * then the recent reviews. Each part uses the placeholders its section shows
 * on its own first read, so the hand-over from the route to the sections
 * changes nothing.
 *
 * The viewer's shelves are not drawn: they exist only for somebody signed in
 * with a library, which the route cannot know, and they hold their own place
 * when they load.
 */
export function HomePageSkeleton() {
  return (
    <div
      className="home-shell home-community-shell"
      aria-busy="true"
      aria-hidden
      data-page-skeleton="home"
    >
      <div className="feed home-community-main">
        <header className="home-community-intro">
          {/* The spotlight's own paragraph and spans (HomeSpotlight), so the
              kicker and the game's name sit on the page's line heights at
              every width, with a bar where the words go; then the two links
              at their 44px, a hero's actions (homeIntroPrimaryClass). The
              band was drawn as two free bars and two 48px blocks, and on a
              phone everything under it rose 12px when the page arrived. */}
          <div>
            <p className="home-spotlight">
              <span className="home-spotlight-kicker">
                <span className="skeleton-block inline-block h-[0.9em] w-28 rounded-4 align-[-0.1em]" />
              </span>
              <span className="home-spotlight-name">
                <span className="skeleton-block h-[1.1em] w-[min(20rem,70vw)] rounded-6" />
              </span>
            </p>
          </div>
          <div className={homeIntroActionsClass}>
            <span className="skeleton-block h-11 rounded-10 sm:w-43" />
            <span className="skeleton-block h-11 rounded-10 sm:w-46" />
          </div>
        </header>
        {/* The rows' links reach past their row (homeSectionLinkClass), so a
            row is its title's line with or without them, and a bar stands in
            for the links. */}
        <div className="home-community-highlights">
          <section className="home-highlight-lists">
            <div className={homeSectionRowClass}>
              <HeadingBar />
              <span className="skeleton-block h-3 w-24 flex-none rounded-4" />
            </div>
            <HighlightListsSkeleton />
          </section>
          <section className="home-highlight-shots">
            <div className={homeSectionRowClass}>
              <HeadingBar width="w-52" />
            </div>
            <HighlightShotsSkeleton />
          </section>
        </div>
        <section className="home-reviews-section">
          <div className={homeSectionRowClass}>
            <HeadingBar width="w-48" />
            <span className="skeleton-block h-3 w-16 flex-none rounded-4" />
          </div>
          <ShelfSkeleton layout="reviews" count={4} />
        </section>
      </div>
    </div>
  );
}
