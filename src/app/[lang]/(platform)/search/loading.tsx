"use client";

import { useSearchParams } from "next/navigation";
import "@/features/catalog/styles/catalog.css";
import { CatalogResultsGridSkeleton } from "@/features/catalog/components/catalog-results-skeleton";
import { EntityResultsSkeleton } from "@/features/catalog/components/entity-results-skeleton";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";
import { TabBarSkeleton } from "@/components/ui/tabs";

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

export default function SearchLoading() {
  const params = useSearchParams();
  const scope = params.get("scope") ?? "games";
  const entity = scope !== "games" && SEARCH_SCOPES.includes(scope);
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
        <section className="catalog-results-loading">
          <header>
            <div>
              <span className="skeleton-block" />
              <i className="skeleton-block" />
              <i className="skeleton-block" />
            </div>
            <div className="catalog-results-tools">
              <span className="skeleton-block catalog-filter-trigger-loading" />
              <span className="skeleton-block catalog-sort-loading" />
            </div>
          </header>
          {scope === "reviews" ? (
            <ArchiveStreamSkeleton />
          ) : entity ? (
            <EntityResultsSkeleton scope={scope} count={24} />
          ) : (
            <CatalogResultsGridSkeleton />
          )}
        </section>
        <aside className="catalog-context-rail catalog-context-loading">
          <section>
            <span className="skeleton-block" />
            <i className="skeleton-block" />
            <i className="skeleton-block" />
          </section>
          <section>
            <span className="skeleton-block" />
            {Array.from({ length: 4 }, (_, index) => (
              <i className="skeleton-block" key={index} />
            ))}
          </section>
        </aside>
      </div>
    </main>
  );
}
