import { TabBarSkeleton } from "@/components/ui/tabs";
import { CoverCaptionSkeleton } from "@/components/shared/cover-card-skeleton";
import { LibrarySeriesRowSkeleton } from "./library-series-row-skeleton";
import { Layers } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  WorkspaceHeroSkeleton,
  WorkspaceHeroStatsSkeleton,
} from "@/components/shared/workspace-hero-skeleton";
import {
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { cn } from "@/shared/utils/utils";
import {
  collectionFiltersClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";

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
          className="mb-4 max-sm:-mx-0.5 max-sm:px-0.5 [&>span]:min-h-9.5"
        />
      )}
      {/* The toolbar's own frame (`collectionToolbarClass`), with each
          control at its height and in its row: the search field 44px (its
          submit button and the 4px around it), on a row of its own below
          1024px, then the sort (FilterSelect, the select trigger's 40px)
          and the view switch at the row's end (40px). On a phone each of
          those two takes a whole row. */}
      <div className={collectionToolbarClass}>
        <span className="skeleton-block h-11 min-w-0 rounded-9 lg:min-w-60 lg:flex-[1_1_260px]" />
        <div className={collectionFiltersClass}>
          <span className="skeleton-block h-10 w-68.75 flex-auto rounded-8 max-sm:basis-full md:flex-none" />
          <span className="skeleton-block ml-auto h-10 w-21 rounded-8 max-sm:basis-full" />
        </div>
      </div>
      {/* The count, in a box of its line (11px on 1.5). */}
      <div className="library-results-meta">
        <span className="flex h-[1.5em] items-center">
          <span className="skeleton-block h-3 w-35 rounded-4" />
        </span>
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
  /**
   * The viewer's own library, which says "Sua biblioteca" on one line and
   * shows who can see it above the numbers; anybody else's names its owner.
   */
  owner?: boolean;
}) {
  return (
    <main
      className={cn(workspacePageClass, "library-page library-loading")}
      aria-busy="true"
      aria-hidden="true"
      data-page-skeleton="library"
    >
      {/* The hero every workspace waits in. Its side column: who can see the
          library (its owner only, 50px: the 40px select trigger, 4px around
          it and the frame's edge), then the numbers, which the series shelf
          does not count. */}
      <WorkspaceHeroSkeleton
        named={!owner}
        stats={series ? 0 : 3}
        statsClassName="library-hero-stats library-stats-skeleton"
        side={
          owner && (
            <span className="skeleton-block h-12.5 w-65 max-w-full rounded-10 max-sm:w-full" />
          )
        }
      />
      <div className={cn(workspaceBodyClass, "library-page-body")}>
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

/** The hero's three numbers, waiting while the collection is read. */
export function LibraryStatsSkeleton() {
  return (
    <WorkspaceHeroStatsSkeleton className="library-hero-stats library-stats-skeleton" />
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
