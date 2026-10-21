import { cn } from "@/shared/utils/utils";

/**
 * An edition's categories, as class strings, read by the page
 * (`AwardDetail`) and by its placeholder (`AwardCategoriesSkeleton`), so the
 * two cannot drift. A plain module, so the route's loading state and the
 * page both import it.
 */

/** The panels, one under the other. */
export const awardCategoriesClass = "grid min-w-0 gap-4 sm:gap-5";

/**
 * A category's panel, the list statistics' panel (`listStatsPanelClass`):
 * 12px corners, the edge, the panel, 14px in on a phone and 20px from 621px.
 * `awards-category` stays as the editor fields' and the specs' hook.
 */
export const awardCategoryClass =
  "awards-category min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-5";

/**
 * Its head: the number in the site's count badge, then the name and the
 * description. In the editor the reorder and remove buttons come last, on
 * their own line on a phone.
 */
export const awardCategoryHeaderClass =
  "awards-category-header mb-3.5 flex min-w-0 items-start gap-2.5 max-sm:flex-wrap sm:mb-4 sm:gap-3";

/** The name, a section's title (`sectionTitleClass`) cut anywhere. */
export const awardCategoryNameClass = "wrap-anywhere";

/**
 * The nominees: three to a row on a phone, then as many columns of at
 * least 118px as fit, each cover at most 160px (`awardNomineeClass`), the
 * size covers are elsewhere. Four columns of 210px on a desktop and two of
 * half the screen on a phone made one category taller than a whole list.
 */
export const awardNomineesClass =
  "grid min-w-0 grid-cols-3 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(118px,1fr))] sm:gap-3.5";

export const awardNomineeClass = "min-w-0 sm:max-w-40";

/**
 * A nominee's cover, 3:4, ringed in the accent 2px out when it won, the
 * ring the editor's selected winner wears.
 */
export function awardCoverClass({ winner = false }: { winner?: boolean } = {}) {
  return cn(
    "relative block aspect-3/4 overflow-hidden rounded-8 bg-inset",
    winner && "outline-2 outline-offset-2 outline-brand",
  );
}
