import { CoverCardSkeleton } from "@/components/shared/cover-card-skeleton";
import {
  heroAsideClass,
  heroContentClass,
  heroFrameClass,
  heroStatClass,
  heroStatLabelClass,
  heroStatsClass,
  heroStatValueClass,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import {
  companyBreakdownRowClass,
  companyEventClass,
  companyEventsClass,
  companyFactClass,
  companyFactsClass,
  companyIdentityClass,
  companyLayoutClass,
  companyLeadClass,
  companyMainClass,
  companyMetaClass,
  companyPanelClass,
  companyPlotClass,
  companyRailCardClass,
  companyRailClass,
  companyShelfClass,
  companyStatClass,
  companyStatLabelClass,
  companyTrailersClass,
  companyUpcomingCardClass,
  companyUpcomingClass,
} from "@/features/catalog/company-page-classes";
import { cn } from "@/shared/utils/utils";
import { PublisherSectionHeading } from "./publisher-section-heading";

/**
 * A company's page while it waits, in the page's own frames and classes
 * (`company-page-classes.ts`), every line at the height of the line it stands
 * for, so nothing moves when the page lands. The sections stream in one by
 * one, each waiting here in the shape it arrives in.
 */

/** A line of text at its font's size and line height, holding a bar. */
function Line({
  className,
  bar,
}: {
  /** The text's size and line height, as the real line has them. */
  className: string;
  bar: string;
}) {
  return (
    <span className={cn("flex items-center", className)}>
      <span className={cn("skeleton-block rounded-4", bar)} />
    </span>
  );
}

export function PublisherSectionSkeleton({
  kind,
  title,
  description,
  lead,
}: {
  kind: "covers" | "upcoming" | "trailers" | "events" | "rhythm";
  title?: string;
  description?: string;
  /**
   * A line under the title whose words depend on what is loading: `short`,
   * one line ("Mais registrados primeiro"); `long`, one line from 621px and
   * two on a phone (the chart's, which counts the releases).
   */
  lead?: "short" | "long";
}) {
  return (
    <section aria-hidden data-company-loading={kind}>
      {/* The section's own heading. Without the words (the route's wait,
          which is not given the locale) a bar stands in the title's line:
          the title is a flex row, so the bar sits in a span that holds the
          line, or it would be its own 0.9em. */}
      <PublisherSectionHeading
        title={
          title ?? (
            <span className="min-w-0">
              <span className="skeleton-block inline-block h-[0.9em] w-45 max-w-full rounded-6 align-[-0.1em]" />
            </span>
          )
        }
        lead={
          description ??
          (lead && (
            <>
              <span className="flex h-[1.5em] items-center">
                <span
                  className={cn(
                    "skeleton-block h-2.5 rounded-4",
                    lead === "short" ? "w-36" : "w-[min(28rem,100%)]",
                  )}
                />
              </span>
              {lead === "long" && (
                <span className="flex h-[1.5em] items-center sm:hidden">
                  <span className="skeleton-block h-2.5 w-[45%] rounded-4" />
                </span>
              )}
            </>
          ))
        }
      />
      {kind === "covers" ? (
        <div className={companyShelfClass}>
          {Array.from({ length: 10 }, (_, index) => (
            <CoverCardSkeleton key={index} />
          ))}
        </div>
      ) : kind === "upcoming" ? (
        <ul className={companyUpcomingClass}>
          {Array.from({ length: 3 }, (_, index) => (
            <li key={index} className="min-w-0">
              <div className={companyUpcomingCardClass}>
                <span className="skeleton-block aspect-3/4 rounded-7" />
                <span className="grid min-w-0 gap-0.5">
                  <Line className="h-[1.25em] text-13" bar="h-3 w-[85%]" />
                  <Line className="h-[1.5em] text-11" bar="h-2.5 w-20" />
                  <Line className="h-[1.5em] text-11" bar="h-2.5 w-16" />
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : kind === "trailers" ? (
        <div className={companyTrailersClass(2)}>
          {Array.from({ length: 2 }, (_, index) => (
            <div key={index} className="min-w-0">
              <span className="skeleton-block block aspect-video rounded-12" />
              <Line className="mt-2 h-[1.375em] text-13" bar="h-3 w-[70%]" />
              <Line className="mt-0.5 h-[1.5em] text-11" bar="h-2.5 w-20" />
            </div>
          ))}
        </div>
      ) : kind === "events" ? (
        <ul className={companyEventsClass}>
          {Array.from({ length: 3 }, (_, index) => (
            <li key={index} className={companyEventClass}>
              <span className="skeleton-block size-10 rounded-10" />
              <span className="grid min-w-0 gap-0.5">
                <Line className="h-[1.25em] text-13" bar="h-3 w-[70%]" />
                <Line className="h-[1.5em] text-11" bar="h-2.5 w-20" />
              </span>
              <span />
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className={companyFactsClass}>
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className={companyFactClass}>
                <Line className="h-[1.5em] text-11" bar="h-2.5 w-20" />
                <Line className="h-[1.25em] text-20" bar="h-4.5 w-14" />
                <Line className="h-[1.5em] text-11" bar="h-2.5 w-24" />
              </div>
            ))}
          </div>
          <div className={cn(companyPanelClass, "mt-3")}>
            <div className={companyPlotClass}>
              <span className="skeleton-block block h-full rounded-8" />
            </div>
            <div className="h-5" />
            <Line className="mt-3 h-[1.5em] text-11" bar="h-2.5 w-48" />
            {/* As tall as the table's summary row: the line and the 8px
                over a 32px button (40px under a finger). */}
            <div className="mt-3 border-t border-line pt-2">
              <span className="flex h-8 items-center pointer-coarse:h-10">
                <span className="skeleton-block h-3 w-28 rounded-4" />
              </span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * A rail card waiting: the title's line, the note's, and the rows of a
 * breakdown (the name, the bar, the count) at their 28px.
 */
export function PublisherCardSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className={companyRailCardClass} aria-hidden>
      <Line className="h-[1.5em] text-15" bar="h-3.5 w-28" />
      <Line className="mt-0.5 h-[1.5em] text-11" bar="h-2.5 w-36" />
      <div className="mt-3 grid gap-0.5">
        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className={cn(
              companyBreakdownRowClass,
              "min-h-7 pointer-coarse:min-h-10",
            )}
          >
            <span className="skeleton-block h-3 w-[80%] rounded-4" />
            <span
              className="skeleton-block h-2.5 rounded-r-4"
              style={{ width: `${Math.max(18, 92 - index * 12)}%` }}
            />
            <span className="skeleton-block h-3 w-5 rounded-4" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The whole page waiting, in the order the page draws it: the hero (the
 * logo beside the eyebrow and the name, the facts, two lines of the
 * description, the counters), the two shelves and the sections that stream
 * in after them, and the rail. `signedIn` is the route's guess at the
 * reader (`useSignedInSkeleton`): signed in, the hero counts what is in
 * their library as well.
 */
export function CompanyPageSkeleton({
  signedIn = false,
}: {
  signedIn?: boolean;
}) {
  return (
    <main className={workspacePageClass} aria-busy="true" data-company-page>
      <div className={heroFrameClass} aria-hidden="true">
        <div className={heroContentClass}>
          <div className={companyIdentityClass}>
            <span className="skeleton-block block aspect-square w-full rounded-12 sm:row-span-2" />
            <div className="min-w-0">
              <div className="flex min-h-5 items-center gap-2">
                <span className="skeleton-block h-2.5 w-20 rounded-4" />
                <span className="skeleton-block h-5 w-12 rounded-full" />
              </div>
              {/* The title's line, 32px and then 36px. */}
              <div className="mt-1.5 flex h-8 items-center sm:h-9">
                <span className="skeleton-block h-6.5 w-[min(18rem,85%)] rounded-8 sm:h-7.5" />
              </div>
            </div>
            <div className={companyMetaClass}>
              <span className="flex h-5 items-center">
                <span className="skeleton-block h-3 w-20 rounded-4" />
              </span>
              <span className="flex h-5 items-center">
                <span className="skeleton-block h-3 w-24 rounded-4" />
              </span>
            </div>
            {/* Two lines of the description, three on a phone. */}
            <div className={companyLeadClass}>
              <div className="flex h-[1.65em] items-center">
                <div className="skeleton-block h-3 w-full rounded-4" />
              </div>
              <div className="flex h-[1.65em] items-center max-sm:hidden">
                <div className="skeleton-block h-3 w-[62%] rounded-4" />
              </div>
              <div className="flex h-[1.65em] items-center sm:hidden">
                <div className="skeleton-block h-3 w-full rounded-4" />
              </div>
              <div className="flex h-[1.65em] items-center sm:hidden">
                <div className="skeleton-block h-3 w-[55%] rounded-4" />
              </div>
            </div>
          </div>
          <div className={heroAsideClass}>
            <dl className={cn(heroStatsClass, "max-sm:auto-cols-auto")}>
              {Array.from({ length: signedIn ? 3 : 2 }, (_, index) => (
                <div
                  key={index}
                  className={cn(heroStatClass, companyStatClass)}
                >
                  <dt
                    className={cn(
                      heroStatLabelClass,
                      companyStatLabelClass,
                      "h-[1.5em]",
                    )}
                  >
                    <span className="skeleton-block h-3 w-16 rounded-4" />
                  </dt>
                  <dd
                    className={cn(
                      heroStatValueClass,
                      "flex h-[1.5em] items-center",
                    )}
                  >
                    <span className="skeleton-block h-5.5 w-9 rounded-6" />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
      <div className={workspaceBodyClass}>
        <div className={companyLayoutClass(true)}>
          <div className={companyMainClass}>
            {/* Both shelves say their order under the title. */}
            <PublisherSectionSkeleton kind="covers" lead="short" />
            <PublisherSectionSkeleton kind="covers" lead="short" />
            <PublisherSectionSkeleton kind="upcoming" />
            <PublisherSectionSkeleton kind="rhythm" lead="long" />
          </div>
          <div className={companyRailClass}>
            <PublisherCardSkeleton rows={3} />
            <PublisherCardSkeleton rows={6} />
            <PublisherCardSkeleton rows={8} />
          </div>
        </div>
      </div>
    </main>
  );
}
