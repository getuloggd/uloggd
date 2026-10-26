import { sectionRowClass } from "@/components/shared/page-sections";
import {
  heroContentClass,
  heroFrameClass,
  heroStatLabelClass,
  heroStatValueClass,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import {
  journeyDayClass,
  journeyHeroRowClass,
  journeyIdentityClass,
  journeyLayoutClass,
  journeyPeriodStatClass,
  journeyRailCardClass,
  journeyRailClass,
  journeySessionClass,
  journeyStatClass,
  journeyStatsClass,
} from "@/features/journal/journey-page-classes";
import { cn } from "@/shared/utils/utils";

/**
 * A counter waiting: its label's line (10px on 1.5) and its number's (19px).
 * The time's bar is as wide as a time such as "7h 15min": its column grows
 * to the value on a phone and from 1024px, and a shorter bar moved the lines
 * between the counters when the page came.
 */
function StatSkeleton({
  className,
  wide,
  time,
}: {
  className: string;
  wide?: boolean;
  time?: boolean;
}) {
  return (
    <div className={className}>
      <dt className={cn(heroStatLabelClass, "h-[1.5em]")}>
        <span className="skeleton-block h-3 w-12 rounded-4" />
      </dt>
      <dd className={cn(heroStatValueClass, "flex h-[1.5em] items-center")}>
        <span
          className={cn(
            "skeleton-block h-5.5 rounded-6",
            wide ? "w-[min(15rem,90%)]" : time ? "w-[4.5em]" : "w-10",
          )}
        />
      </dd>
    </div>
  );
}

/**
 * A session waiting: its first row (the facts and "Abrir sessão", as tall
 * as that 32px link) and its likes and replies (the 32px buttons), 10px
 * apart, in the card's own frame.
 */
function SessionSkeleton({ lines = 0 }: { lines?: number }) {
  return (
    <div className={journeySessionClass}>
      <div className="flex h-8 items-center gap-2.5">
        <span className="skeleton-block h-3.5 w-11 rounded-4" />
        <span className="skeleton-block h-3 w-16 rounded-4" />
        <span className="skeleton-block ml-auto h-3 w-20 rounded-4" />
      </div>
      {lines > 0 && (
        <div className="mt-2.75 grid gap-1.5">
          {Array.from({ length: lines }, (_, index) => (
            <span
              key={index}
              className={cn(
                "skeleton-block h-3 rounded-4",
                index === lines - 1 ? "w-[62%]" : "w-full",
              )}
            />
          ))}
        </div>
      )}
      <div className="mt-2.5 flex h-8 items-center gap-2">
        <span className="skeleton-block h-8 w-13 rounded-8" />
        <span className="skeleton-block h-8 w-22 rounded-8" />
      </div>
    </div>
  );
}

function DaySkeleton({ lines }: { lines: number }) {
  return (
    <div className={journeyDayClass}>
      {/* The date's step: its number's line over its weekday's, 48px and
          then 54px. */}
      <span className="skeleton-block h-12 rounded-10 sm:h-13.5" />
      <SessionSkeleton lines={lines} />
    </div>
  );
}

/**
 * The journey's page, waiting, in the page's own frame and classes
 * (`journey-page-classes.ts`): the hero with the cover beside the title's
 * lines, the run's facts and the actions under them, the counters, then the
 * path (its heading, the months' row on a phone, a month's heading and
 * three days) and, from 1024px, the rail with the index of months.
 *
 * `signedIn` is the route's best guess at the owner (`useSignedInSkeleton`):
 * the owner always has the line of facts (its "Editar" at least) and
 * "Registrar sessão" beside the share, where somebody signed out sees the
 * share alone and the facts only of a run that declared some, which most
 * have not.
 */
export function JourneyPageSkeleton({
  signedIn = false,
}: {
  signedIn?: boolean;
}) {
  return (
    <main className={workspacePageClass} aria-busy="true" data-journey-page>
      <div className={heroFrameClass} aria-hidden="true">
        <div className={heroContentClass}>
          <div className={journeyIdentityClass}>
            <span className="skeleton-block block aspect-3/4 w-full rounded-10 sm:row-span-3" />
            <div className="min-w-0">
              <div className="flex min-h-5 items-center gap-2">
                <span className="skeleton-block h-2.5 w-18 rounded-4" />
                <span className="skeleton-block h-5 w-22 rounded-full" />
              </div>
              {/* The title's line, 32px and then 36px. */}
              <div className="mt-1.5 flex h-8 items-center sm:h-9">
                <span className="skeleton-block h-6.5 w-[min(16rem,85%)] rounded-8 sm:h-7.5" />
              </div>
              <div className="mt-1.5 flex h-[1.5em] items-center text-13">
                <span className="skeleton-block h-3 w-32 rounded-4" />
              </div>
              <div className="mt-3 flex h-7 items-center gap-2">
                <span className="skeleton-block size-7 rounded-full" />
                <span className="skeleton-block h-3 w-28 rounded-4" />
              </div>
            </div>
            {signedIn && (
              <div className={journeyHeroRowClass}>
                <span className="skeleton-block h-6.5 w-36 rounded-full" />
              </div>
            )}
            <div className={journeyHeroRowClass}>
              {signedIn && (
                <span className="skeleton-block h-10 w-38 rounded-8" />
              )}
              <span className="skeleton-block h-10 w-32 rounded-8" />
            </div>
          </div>
          <dl className={journeyStatsClass}>
            <StatSkeleton className={journeyStatClass} />
            <StatSkeleton className={journeyStatClass} />
            <StatSkeleton className={journeyStatClass} time />
            <StatSkeleton className={journeyPeriodStatClass} wide />
          </dl>
        </div>
      </div>
      <div className={workspaceBodyClass} aria-hidden="true">
        {/* Always with the rail: a loading boundary knows nothing about the
            journey, and the page draws the rail whenever the run covers
            more than one month or has a moment or a review. A run of one
            month with neither is a single 52rem column, so from 1024px its
            path arrives wider than drawn here (and on a phone without the
            months' row). */}
        <div className={journeyLayoutClass(true)}>
          <div className="min-w-0" data-journey-path>
            {/* The heading's line: 17px on 1.5, 18px from 621px. */}
            <div
              className={cn(
                sectionRowClass,
                "mb-4 h-[1.5em] text-17 sm:text-18",
              )}
            >
              <span className="skeleton-block h-4.5 w-56 max-w-[70%] rounded-6" />
              <span className="skeleton-block h-3 w-16 rounded-4" />
            </div>
            <div className="mb-5 flex gap-1.5 overflow-hidden pb-1 lg:hidden">
              {Array.from({ length: 5 }, (_, index) => (
                <span
                  key={index}
                  className="skeleton-block h-8 w-18 flex-none rounded-8 pointer-coarse:h-10"
                />
              ))}
            </div>
            <div className="grid gap-3">
              <div className="flex h-[1.5em] items-center justify-between border-b border-line pb-2 text-14 box-content">
                <span className="skeleton-block h-3.5 w-32 rounded-4" />
                <span className="skeleton-block h-3 w-24 rounded-4" />
              </div>
              <div className="grid gap-3">
                <DaySkeleton lines={2} />
                <DaySkeleton lines={0} />
                <DaySkeleton lines={3} />
              </div>
            </div>
          </div>
          <div className={cn(journeyRailClass, "max-lg:hidden")}>
            <div className={journeyRailCardClass}>
              {/* The title's line (13px on 1.5) with the count at its end. */}
              <div className="flex h-[1.5em] items-center justify-between text-13">
                <span className="skeleton-block h-3.5 w-36 rounded-4" />
                <span className="skeleton-block h-2.5 w-14 rounded-4" />
              </div>
              <div className="mt-3 grid gap-3.5">
                {[3, 2].map((months, year) => (
                  <div key={year} className="grid gap-1.5">
                    <div className="flex h-[1.5em] items-center justify-between text-13">
                      <span className="skeleton-block h-3.5 w-10 rounded-4" />
                      <span className="skeleton-block h-2.5 w-20 rounded-4" />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from({ length: months }, (_, index) => (
                        <span
                          key={index}
                          className="skeleton-block h-8 w-16 rounded-8"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
