import { cn } from "@/shared/utils/utils";

/**
 * A journey's page, as class strings, read by the page and by its
 * placeholder (`JourneyPageSkeleton`), so the two cannot drift apart. The
 * frame, the hero's frame and its content are the workspaces' own
 * (`workspace-hero.tsx`): the game's art where a workspace has its owner's
 * banner, and the same gutters, top and title.
 */

/**
 * The cover beside the words, then the words; the facts and the actions
 * under the words from 621px, and across the whole row on a phone, where
 * the column beside an 88px cover is too narrow for a row of chips.
 */
export const journeyIdentityClass =
  "grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3.5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-x-5";

/**
 * The game's cover, 3:4 at the column's width, a control's 10px corners.
 * From 621px it spans the words' rows and the two under them, so the facts
 * follow the byline rather than waiting under the cover.
 */
export const journeyCoverClass =
  "relative grid aspect-3/4 w-full sm:row-span-3 place-items-center overflow-hidden rounded-10 border border-control bg-raised text-muted shadow-[0_12px_28px_var(--shadow-raised)]";

/** What sits under the words: the run's facts, then the owner's actions. */
export const journeyHeroRowClass =
  "col-span-full mt-4 flex min-w-0 flex-wrap items-center gap-2 sm:col-start-2";

/**
 * The counters, in the workspaces' frosted block. Three across on a phone
 * with the period under them, the whole row; four across from 621px, the
 * period the widest; and from 1024px, beside the words, three over the
 * period again, each as wide as its number, so the span is read on one
 * line and a long time is never cut.
 */
export const journeyStatsClass =
  "m-0 grid min-w-0 grid-cols-3 overflow-hidden rounded-12 border border-control bg-panel/82 backdrop-blur-md sm:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.7fr)] lg:min-w-[20rem] lg:grid-cols-[repeat(3,minmax(5.5rem,auto))]";

/** One counter; each after the first has the line before it. */
export const journeyStatClass =
  "min-w-0 p-3 sm:p-3.25 not-first:border-l border-line";

/** The period's counter: a row of its own on a phone and from 1024px. */
export const journeyPeriodStatClass =
  "col-span-3 min-w-0 border-t border-line p-3 sm:col-span-1 sm:border-t-0 sm:border-l sm:p-3.25 lg:col-span-3 lg:border-t lg:border-l-0";

/**
 * The page under the hero: the timeline, and the rail beside it from 1024px
 * (the journey's moments, its reviews and the index of its months). Without
 * a rail the timeline keeps a reading width rather than the whole row.
 */
export function journeyLayoutClass(rail: boolean) {
  return cn(
    "grid min-w-0 items-start gap-6 lg:gap-8",
    rail
      ? "lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]"
      : "max-w-[52rem]",
  );
}

/**
 * The rail: what it holds scrolls with the page, then the index stays. As
 * tall as the timeline beside it, and a column of flex items rather than a
 * grid, since a grid item can only stick inside its own row, which is as
 * tall as itself.
 */
export const journeyRailClass = "flex min-w-0 flex-col gap-4 lg:self-stretch";

/** A card in the rail, at the cards' 12px. */
export const journeyRailCardClass =
  "min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-4";

/** A day: its date in a column of its own, its sessions beside it. */
export const journeyDayClass =
  "grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-x-3 sm:grid-cols-[3.25rem_minmax(0,1fr)] sm:gap-x-4";

/** The date of a day: its number over its weekday, on the raised step. */
export const journeyDateClass =
  "grid justify-items-center rounded-10 border border-line bg-raised px-1 pt-1.5 pb-1.25 text-center";

/** A session, at the cards' 12px: compact, its facts first. */
export const journeySessionClass =
  "min-w-0 scroll-mt-24 rounded-12 border border-edge bg-panel px-3 py-2.5 sm:px-3.5 sm:py-3";
