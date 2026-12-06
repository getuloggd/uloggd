import {
  pageHeadingClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import { listDetailPageClass } from "@/features/lists/list-detail-classes";
import {
  awardCategoriesClass,
  awardCategoryClass,
  awardCategoryHeaderClass,
  awardCoverClass,
  awardNomineeClass,
  awardNomineesClass,
} from "@/features/awards/award-detail-classes";

/**
 * The categories of an edition, waiting, in the page's own panels
 * (`award-detail-classes.ts`): the number's badge and the name's line
 * (`sectionTitleClass`, so the bar sits on the name's line height), then a
 * row of five covers with their names' line under them.
 */
export function AwardCategoriesSkeleton() {
  return (
    <div className={awardCategoriesClass} aria-hidden data-awards-skeleton>
      {Array.from({ length: 3 }, (_, i) => (
        <div className={awardCategoryClass} key={i}>
          <div className={awardCategoryHeaderClass}>
            {/* The number's badge (`tabCountClass`, 20px), as the page
                sets it on the name's first line. */}
            <span className="skeleton-block mt-0.75 size-5 flex-none rounded-6" />
            <div className="min-w-0 flex-1">
              <span className={cn(sectionTitleClass, "h-[1.5em]")}>
                <span className="skeleton-block h-4 w-[min(220px,60%)] rounded-6" />
              </span>
            </div>
          </div>
          <div className={awardNomineesClass}>
            {Array.from({ length: 5 }, (_, j) => (
              <div className={awardNomineeClass} key={j}>
                <span className={cn("skeleton-block", awardCoverClass())} />
                <span className="mt-2.5 flex h-[1.4em] items-center text-13 max-sm:mt-2 max-sm:text-12">
                  <span className="skeleton-block h-3 w-[80%] rounded-4" />
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * An edition, waiting, in `AwardDetail`'s own frame and header elements
 * (`awards-detail`, `list-detail-header` and its title, author, meta and
 * social rows), with bars where the words go, so each row lands at the
 * page's line heights and margins at every width, as the list's skeleton
 * does. Since 2026-10-20 the page opens on its title, as a list's does: the
 * eyebrow over it ("2026 · Meus vencedores") is gone, and so is its line
 * here.
 *
 * Drawn for the common case: a published edition of the whole catalogue
 * with no rules (the editor creates them so, and the rules are added later,
 * if at all), so the meta row holds the year, the category count and the
 * eligible games, and the social row the like and share buttons. The
 * owner's "Editar" only widens that row.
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
        <h1 className={pageHeadingClass}>
          <span className="skeleton-block inline-block h-[0.9em] w-[min(420px,72%)] rounded-8 align-[-0.1em]" />
        </h1>
        {/* Set on the line's top: an empty bar has no baseline of its own,
            and on the text's it took the line's descent under it too, 6px
            the page's row, whose avatar holds a letter, does not have. */}
        <span className="list-detail-author align-top">
          <span className="skeleton-block size-7 rounded-full" />
          <span className="skeleton-block h-2.75 w-24 rounded-4" />
        </span>
        <div className="list-detail-meta flex-wrap">
          {/* The year, the categories and the eligible games, each after
              its 13px mark. */}
          <span className="flex h-[1.5em] items-center text-11">
            <span className="skeleton-block h-2.75 w-12 rounded-4" />
          </span>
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
          <span className="skeleton-block h-8 w-9.5 rounded-8 sm:w-28" />
        </div>
      </header>
      <AwardCategoriesSkeleton />
    </main>
  );
}
