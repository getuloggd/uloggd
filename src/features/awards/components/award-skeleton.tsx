import { pageHeadingClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import { listDetailPageClass } from "@/features/lists/list-detail-classes";

/** The categories of an edition, waiting: a heading and a row of covers each. */
export function AwardCategoriesSkeleton() {
  return (
    <div className="awards-categories" aria-hidden data-awards-skeleton>
      {Array.from({ length: 3 }, (_, i) => (
        <div className="awards-category awards-category-loading" key={i}>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
          <div className="awards-nominees">
            {Array.from({ length: 5 }, (_, j) => (
              <span className="skeleton-block awards-nominee-cover" key={j} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * An edition, waiting, in `AwardDetail`'s own frame and header elements
 * (`awards-detail`, `list-detail-header` and its eyebrow, title, author,
 * meta and social rows), with bars where the words go, so each row lands at
 * the page's line heights and margins at every width, as the list's
 * skeleton does. It used to be the list skeleton's old grid of bars, with
 * no eyebrow and no author row.
 *
 * Drawn for the common case: a published edition with no rules (the editor
 * creates them empty and they are added later, if at all), so the meta row
 * holds the category count and the eligible games, and the social row the
 * like and share buttons. The owner's "Editar" only widens that row.
 *
 * Both boundaries an edition's address passes through draw it: the awards
 * segment's (the lists' loading state, which Next shows first when the
 * visit comes from outside /awards) and the edition's own.
 */
export function AwardDetailSkeleton() {
  return (
    <main
      className={cn(
        listDetailPageClass,
        "social-skeleton awards-page awards-detail",
      )}
      aria-busy="true"
    >
      <header className="list-detail-header" aria-hidden="true">
        {/* The year and the mode, after the trophy (14px). */}
        <span>
          <span className="skeleton-block size-3.5 rounded-4" />
          <span className="skeleton-block h-2.75 w-24 rounded-4" />
        </span>
        <h1 className={cn(pageHeadingClass, "mt-2.25")}>
          <span className="skeleton-block inline-block h-[0.9em] w-[min(420px,72%)] rounded-8 align-[-0.1em]" />
        </h1>
        <span className="list-detail-author">
          <span className="skeleton-block size-7 rounded-full" />
          <span className="skeleton-block h-2.75 w-24 rounded-4" />
        </span>
        <div className="list-detail-meta">
          <span className="flex h-[1.5em] items-center text-11">
            <span className="skeleton-block h-2.75 w-20 rounded-4" />
          </span>
          <span className="flex h-[1.5em] items-center text-11">
            <span className="skeleton-block h-2.75 w-36 rounded-4" />
          </span>
        </div>
        <div className="list-detail-social">
          <span className="skeleton-block h-8 w-14 rounded-8" />
          <span className="skeleton-block h-8 w-28 rounded-8" />
        </div>
      </header>
      <AwardCategoriesSkeleton />
    </main>
  );
}
