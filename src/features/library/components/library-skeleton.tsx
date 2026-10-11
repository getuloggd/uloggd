import { TabBarSkeleton } from "@/components/ui/tabs";
import { CoverCaptionSkeleton } from "@/components/shared/cover-card-skeleton";
import { LibrarySeriesRowSkeleton } from "./library-series-row-skeleton";
import { Layers } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The collection, waiting: the filter rail and the grid of covers.
 *
 * Its own component because it is drawn in two places that must match. The
 * route's `loading.tsx` shows it under a placeholder hero while the frame is on
 * its way, and the collection shows it again once the frame has arrived and
 * the library is still being read. When those were two different drawings the
 * page swapped one skeleton for another before the covers came in, which reads
 * as the page changing its mind.
 */
export function LibraryCollectionSkeleton({
  view = "grid",
  copies = false,
  views = true,
}: {
  view?: "grid" | "list";
  copies?: boolean;
  /**
   * The Games / Copies / Series tabs, which only the owner has: a visitor's
   * collection starts at the shelves, and a skeleton drawing the row anyway
   * waited about 43px taller than the page.
   */
  views?: boolean;
}) {
  return (
    <div
      className="library-workspace library-loading-layout"
      aria-busy="true"
      aria-hidden
      data-shelf-skeleton="library"
    >
      {views && (
        <TabBarSkeleton
          count={3}
          className="library-views w-fit justify-self-start"
        />
      )}
      {/* All, then the nine shelves the collection filters by. The shelves
          are shorter tabs than the default (min-h-9.5 in LibraryCollection),
          so the slots are too, or the toolbar and covers waited 4px low. */}
      {!copies && (
        <TabBarSkeleton
          count={10}
          className="mb-4 gap-1 max-sm:-mx-0.5 max-sm:px-0.5 [&>span]:min-h-9.5"
        />
      )}
      <div className="library-toolbar library-loading-controls">
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <span className="skeleton-block" />
      </div>
      <div className="library-results-meta">
        <span className="skeleton-block" />
      </div>
      {/* The cover (`.library-loading-card > i`, which the list view
          shrinks to its thumbnail) and the card's own caption, so a row of
          placeholders is as tall as a row of cards. */}
      <section className="library-results" data-view={view}>
        {Array.from({ length: 12 }, (_, index) => (
          <div className="library-loading-card" key={index}>
            <i className="skeleton-block" />
            <CoverCaptionSkeleton />
          </div>
        ))}
      </section>
    </div>
  );
}

export function LibrarySkeleton({
  series = false,
  copies = false,
  view = "grid",
  owner = false,
}: {
  series?: boolean;
  copies?: boolean;
  view?: "grid" | "list";
  /** The viewer's own library, which shows who can see it above the numbers. */
  owner?: boolean;
}) {
  return (
    <main
      className="library-page library-loading"
      aria-busy="true"
      aria-hidden="true"
      data-page-skeleton="library"
    >
      <header className="library-hero">
        <div className="library-hero-content library-loading-hero">
          {/* The avatar's three sizes, from library/styles/workspace.css. */}
          <span className="skeleton-block size-16 rounded-12 max-[960px]:size-14 max-sm:size-12 max-sm:rounded-9" />
          <div>
            <i className="skeleton-block" />
            <i className="skeleton-block" />
            <i className="skeleton-block" />
          </div>
          {/* The page's own column: who can see the library (its owner only),
              then the numbers. */}
          {(owner || !series) && (
            <div className="library-hero-side">
              {owner && (
                <span className="skeleton-block h-13 w-65 max-w-full rounded-10 max-sm:w-full" />
              )}
              {!series && <LibraryStatsSkeleton />}
            </div>
          )}
        </div>
      </header>
      <div className="library-page-body">
        {series ? (
          <div className="library-workspace">
            <TabBarSkeleton
              count={3}
              className="library-views w-fit justify-self-start"
            />
            <section className="series-workspace">
              <header className="skeleton-series-header">
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </header>
              <TabBarSkeleton count={3} className="gap-2" />
              <div className="series-workspace-controls library-loading-controls">
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </div>
              <ol className="library-series-list">
                {Array.from({ length: 6 }, (_, index) => (
                  <LibrarySeriesRowSkeleton key={index} />
                ))}
              </ol>
            </section>
          </div>
        ) : (
          <LibraryCollectionSkeleton
            view={view}
            copies={copies}
            views={owner}
          />
        )}
      </div>
    </main>
  );
}

export function LibraryStatsSkeleton() {
  return (
    <dl
      className="workspace-hero-stats library-hero-stats library-stats-skeleton"
      aria-hidden
      aria-busy="true"
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index}>
          <dt>
            <span className="skeleton-block" />
          </dt>
          <dd>
            <span className="skeleton-block" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function LibrarySeriesSkeleton({ lang }: { lang: UiLang }) {
  return (
    <section
      className="library-series library-series-skeleton"
      aria-busy="true"
    >
      <header>
        <h2>
          <Layers size={14} aria-hidden />{" "}
          {tri(lang, "Séries", "Series", "Series")}
        </h2>
        <p>
          {tri(
            lang,
            "Carregando as séries da sua biblioteca...",
            "Loading your library's series...",
            "Cargando las series de tu biblioteca...",
          )}
        </p>
      </header>
      <ol className="library-series-list" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <LibrarySeriesRowSkeleton key={index} />
        ))}
      </ol>
    </section>
  );
}
