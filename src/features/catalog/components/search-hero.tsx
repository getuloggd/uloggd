import type { ReactNode } from "react";
import { PageHeader } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

/**
 * The top of the search page, every scope's: the page's title and the
 * sentence under it (the site's `PageHeader`, at the title every in-app
 * page opens with), over the search box, in one panel at the card radius.
 * The route's `loading.tsx` draws the same frame (`SearchHeroSkeleton`), so
 * the box and what follows it land where the page puts them.
 *
 * `catalog-search-hero` and `catalog-search-hero-copy` are hooks for the
 * specs (the box sits right under the words); no stylesheet styles them.
 *
 * On a phone the sides are 15px, a pixel under a card's 16: at 320px the
 * box's short placeholder ("Game or DLC…", the widest of the three) needs
 * both pixels to show whole, which `game-lineage.spec.ts` measures.
 */
const searchHeroClass =
  "catalog-search-hero relative grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 overflow-hidden rounded-12 border border-edge bg-panel px-3.75 py-4 sm:gap-3 sm:p-6";

export function SearchHero({
  title,
  lead,
  children,
}: {
  title: ReactNode;
  lead: ReactNode;
  /** The scope's search box. */
  children: ReactNode;
}) {
  return (
    <div className={searchHeroClass}>
      <PageHeader
        title={title}
        lead={lead}
        className="catalog-search-hero-copy"
      />
      {children}
    </div>
  );
}

/** A line of the title (32px, 36px from 621px) or of the lead (24px). */
const titleLine = "flex h-8 items-center sm:h-9";
const leadLine = "flex h-6 items-center";

/**
 * `SearchHero` before the page arrives, line for line. The catalogue's
 * title is two lines on a phone and one from 621px, its sentence three and
 * two; the other scopes' are shorter, one line of title, and a sentence of
 * two lines on a phone and one from 621px (measured in pt-BR, the product's
 * first language).
 */
export function SearchHeroSkeleton({ entity }: { entity: boolean }) {
  const bar = "skeleton-block h-4 rounded-6";
  return (
    <div className={searchHeroClass} aria-hidden>
      <div className="flex min-w-0 flex-col gap-2">
        <span className="grid">
          <span className={titleLine}>
            <span
              className={cn(
                "skeleton-block h-6 rounded-8 sm:h-7",
                entity ? "w-[min(220px,60%)]" : "w-[90%] sm:w-[min(460px,90%)]",
              )}
            />
          </span>
          {!entity && (
            <span className={cn(titleLine, "sm:hidden")}>
              <span className="skeleton-block h-6 w-[45%] rounded-8" />
            </span>
          )}
        </span>
        <span className="grid max-w-[640px]">
          <span className={leadLine}>
            <span className={cn(bar, "w-full")} />
          </span>
          {entity ? (
            <span className={cn(leadLine, "sm:hidden")}>
              <span className={cn(bar, "w-[60%]")} />
            </span>
          ) : (
            <>
              <span className={cn(leadLine, "sm:hidden")}>
                <span className={cn(bar, "w-full")} />
              </span>
              <span className={leadLine}>
                <span className={cn(bar, "w-[40%]")} />
              </span>
            </>
          )}
        </span>
      </div>
      <div className="catalog-search-form-loading skeleton-block" />
    </div>
  );
}
