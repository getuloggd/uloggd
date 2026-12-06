import { PageHeaderSkeleton } from "@/components/shared/page-sections";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { ConnectionsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import {
  recapEightFiguresClass,
  recapFigureClass,
  recapFiguresClass,
} from "@/features/profile/recap-classes";
import { profileSubpageClass } from "@/features/profile/subpage-classes";
import { cn } from "@/shared/utils/utils";

/**
 * The pages under a profile, waiting, in the page's own frame: the page's
 * header (the site's `PageHeader` on all three), then what that page draws
 * under it.
 *
 * - `connections`: the followers and following tabs, the search field and
 *   the grid of people, which the grid used to wait without, so it dropped
 *   by both rows when they arrived.
 * - `numbers` (the stats page) and `year` (a year recap): the headline card,
 *   the row of figures and the panels, in the same `year-*` classes and
 *   figure grids the pages use, so their spacing is the pages'. A year has
 *   its step-through toolbar, sharing at its end; the stats page has
 *   sharing at the end of its header.
 */
export function ProfileSubpageSkeleton({
  variant,
}: {
  variant: "connections" | "numbers" | "year";
}) {
  const recap = variant === "numbers" || variant === "year";
  // A year's figures change with what it had; six is a common count. The
  // stats page always has eight.
  const figures = variant === "year" ? 6 : 8;
  return (
    // No name: a landmark named in English was read to every locale, and the
    // page names itself when it arrives.
    <main
      className={cn(
        profileSubpageClass,
        "social-skeleton",
        recap && "year-wrapped",
      )}
      aria-busy="true"
    >
      {variant === "connections" ? (
        <>
          <PageHeaderSkeleton className="mb-6" />
          <TabBarSkeleton count={2} className="mt-3.5" />
          <div
            className="skeleton-block mt-4 mb-4.5 h-11 rounded-10 lg:max-w-155"
            aria-hidden
          />
          <ConnectionsBodySkeleton />
        </>
      ) : (
        <>
          {variant === "numbers" ? <NumbersHeader /> : <YearHeader />}
          <div className="year-loading-body" aria-hidden>
            {variant === "year" && (
              <div className="year-toolbar">
                <span className="skeleton-block size-8.5 rounded-9" />
                <span className="skeleton-block h-4 w-11.5 rounded-4" />
                <span className="skeleton-block size-8.5 rounded-9" />
                <span className="flex basis-full gap-2.5 sm:ml-auto sm:basis-auto">
                  <span className="skeleton-block h-10 flex-1 rounded-8 sm:h-9.5 sm:w-28 sm:flex-none" />
                  <span className="skeleton-block h-10 flex-1 rounded-8 sm:h-9.5 sm:w-32 sm:flex-none" />
                </span>
              </div>
            )}
            {/* The headline card at the page's height: a year's eyebrow, its
                large figure and a line; the stats page's title and its
                sentence, two lines on a phone. */}
            <div
              className={cn(
                "year-hero-card skeleton-block",
                variant === "year"
                  ? "min-h-[134px] sm:min-h-[153px]"
                  : "min-h-[112px] sm:min-h-[105px]",
              )}
            />
            <div
              className={
                variant === "year" ? recapFiguresClass : recapEightFiguresClass
              }
            >
              {Array.from({ length: figures }, (_, index) => (
                <span
                  className={cn(
                    recapFigureClass(index, figures),
                    "skeleton-block",
                  )}
                  key={index}
                />
              ))}
            </div>
            {Array.from({ length: variant === "year" ? 3 : 2 }, (_, index) => (
              <div className="year-panel skeleton-block" key={index} />
            ))}
          </div>
        </>
      )}
    </main>
  );
}

/**
 * The stats page's `PageHeader`, line for line: "Os números" on its title
 * line (32px, 36px from 621px), the lead's 24px lines (two until the row
 * beside the share button is wide enough for its sentence at 1024px, one
 * after, which `PageHeaderSkeleton` cannot say), and the share button, the
 * whole width under them on a phone and at the row's end from 621px. The
 * words take the row's room, or the bars, sized in percent, had none.
 */
function NumbersHeader() {
  return (
    <div
      className="mb-6 flex min-w-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      aria-hidden
    >
      <div className="flex min-w-0 flex-col gap-2 sm:flex-1">
        <span className="skeleton-block h-8 w-44 sm:h-9" />
        <span className="block max-w-[640px]">
          <span className="flex h-6 items-center">
            <span className="skeleton-block h-4 w-full lg:w-[min(34rem,100%)]" />
          </span>
          <span className="flex h-6 items-center lg:hidden">
            <span className="skeleton-block h-4 w-[62%]" />
          </span>
        </span>
      </div>
      <span className="skeleton-block h-10 w-full flex-none rounded-8 sm:h-9.5 sm:w-28" />
    </div>
  );
}

/**
 * A year's `PageHeader`: "2026 em jogos de" and the name, two title lines on
 * a phone (32px each) and one from 621px (36px).
 */
function YearHeader() {
  return (
    <div className="mb-6 flex min-w-0 flex-col" aria-hidden>
      <span className="flex h-8 items-center sm:h-9">
        <span className="skeleton-block h-7 w-[min(18rem,85%)] sm:w-[min(28rem,70%)]" />
      </span>
      <span className="flex h-8 items-center sm:hidden">
        <span className="skeleton-block h-7 w-[min(11rem,55%)]" />
      </span>
    </div>
  );
}
