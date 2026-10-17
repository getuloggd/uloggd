"use client";

import { useSearchParams } from "next/navigation";
import "@/features/catalog/styles/catalog.css";
import { CatalogResultsGridSkeleton } from "@/features/catalog/components/catalog-results-skeleton";
import { EntityResultsSkeleton } from "@/features/catalog/components/entity-results-skeleton";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { useSignedInSkeleton } from "@/components/shared/skeleton-viewer";
import {
  catalogToolbarClasses,
  catalogToolbarFrameClass,
} from "@/features/catalog/catalog-toolbar-classes";
import { cn } from "@/shared/utils/utils";

// The scopes `SearchScopeTabs` offers, in its order.
const SEARCH_SCOPES = [
  "games",
  "reviews",
  "lists",
  "tierlists",
  "awards",
  "people",
  "companies",
];

// The toolbar's controls, at their own sizes (catalog-filter-controls.tsx).
const BUTTON = "skeleton-block h-9.5 w-21.25 flex-none rounded-10";
const SORT = "skeleton-block h-9.5 w-full rounded-10";
// The toggles' widths in Portuguese: Demos with its count, Lançados and Em
// breve, then for somebody signed in Jogados, Na biblioteca and Não jogados.
const TOGGLES = ["w-27.25", "w-20.5", "w-20"];
const VIEWER_TOGGLES = ["w-19", "w-25.5", "w-24.75"];

export default function SearchLoading() {
  const params = useSearchParams();
  const scope = params.get("scope") ?? "games";
  const entity = scope !== "games" && SEARCH_SCOPES.includes(scope);
  const filtered = scope === "people" || scope === "companies";
  // Six toggles for a signed-in reader, which also move where the row breaks.
  const signedIn = useSignedInSkeleton();
  const toolbar = catalogToolbarClasses(signedIn);
  return (
    <main
      className={`catalog-search-page catalog-search-loading${entity ? " entity-search-page" : ""}`}
      aria-busy="true"
      aria-hidden="true"
      data-page-skeleton="search"
    >
      <header className="catalog-search-hero catalog-search-hero-loading">
        <div className="catalog-search-hero-copy">
          {/* The heading and the line under it take two lines each on a
              phone, as the real ones wrap there. */}
          <span className="grid gap-1">
            <span className="skeleton-block h-7.5 w-[min(360px,82%)] max-[700px]:h-6.5 max-[700px]:w-[90%]" />
            <span className="skeleton-block h-6 w-[55%] sm:hidden" />
          </span>
          <span className="grid gap-2">
            <span className="skeleton-block h-2.5 w-[min(420px,94%)] max-[700px]:w-full" />
            <span className="skeleton-block h-2.5 w-[70%] sm:hidden" />
          </span>
        </div>
        <div className="catalog-search-form-loading skeleton-block" />
      </header>
      {/* The scope tabs: games and the six other kinds, with the row's own
          classes so it scrolls the way the real one does. */}
      <TabBarSkeleton
        count={SEARCH_SCOPES.length}
        className="mt-3.5 max-md:-mx-0.5 max-md:px-0.5"
      />
      <div
        className={`catalog-search-workspace${entity ? " entity-search-workspace" : ""}`}
      >
        {entity ? (
          <section className="catalog-results-loading">
            <header>
              <div>
                <span className="skeleton-block" />
                <i className="skeleton-block" />
                <i className="skeleton-block" />
              </div>
              <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 min-[701px]:flex min-[701px]:w-auto min-[701px]:flex-none">
                {filtered && <span className={BUTTON} />}
                <span
                  className={cn(
                    SORT,
                    "min-[701px]:w-43",
                    !filtered && "col-span-2",
                  )}
                />
              </div>
            </header>
            {scope === "reviews" ? (
              <ArchiveStreamSkeleton />
            ) : (
              <EntityResultsSkeleton scope={scope} count={24} />
            )}
          </section>
        ) : (
          <section className="min-w-0">
            {/* The catalogue's heading and toolbar: the title and its count,
                then "Filtros", the toggles and the order, which a phone
                splits into two rows, and so does a narrower window for
                somebody signed in, where the row breaks for the real one. */}
            <header
              className={cn(
                "mb-4.5 grid min-w-0 gap-3.5 border-b border-line pb-3.5",
                catalogToolbarFrameClass,
              )}
            >
              <span className="grid gap-2.5 pt-1.25">
                <span className="skeleton-block h-5.5 w-47.5" />
                <span className="skeleton-block h-2.5 w-33" />
              </span>
              <span className={toolbar.row}>
                <span className={BUTTON} />
                <span
                  className={cn(
                    "flex min-w-0 items-center gap-1.5 overflow-hidden",
                    toolbar.toggles,
                  )}
                >
                  {TOGGLES.map((width) => (
                    <span
                      key={width}
                      className={cn(
                        "skeleton-block h-9.5 flex-none rounded-full",
                        width,
                      )}
                    />
                  ))}
                  {signedIn && (
                    <>
                      {/* The line between everybody's toggles and the
                          reader's own, as the toolbar draws it. */}
                      <span className="mx-0.5 h-5 w-px flex-none bg-line" />
                      {VIEWER_TOGGLES.map((width) => (
                        <span
                          key={width}
                          className={cn(
                            "skeleton-block h-9.5 flex-none rounded-full",
                            width,
                          )}
                        />
                      ))}
                    </>
                  )}
                </span>
                <span className={cn(SORT, "sm:w-34", toolbar.sort)} />
              </span>
            </header>
            <CatalogResultsGridSkeleton />
          </section>
        )}
        <aside className="catalog-context-rail catalog-context-loading">
          <section>
            <span className="skeleton-block" />
            <i className="skeleton-block" />
            <i className="skeleton-block" />
          </section>
          {/* Only the other scopes still have a pager in the rail. */}
          {entity && (
            <section>
              <span className="skeleton-block" />
              {Array.from({ length: 4 }, (_, index) => (
                <i className="skeleton-block" key={index} />
              ))}
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
