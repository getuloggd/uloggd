import type { ReactNode } from "react";
import { cn } from "@/shared/utils/utils";
import {
  heroActionRowClass,
  heroAsideClass,
  heroContentClass,
  heroFrameClass,
  heroIdentityClass,
  heroLeadClass,
  heroStatClass,
  heroStatLabelClass,
  heroStatsClass,
  heroStatValueClass,
} from "./workspace-hero";

/**
 * `WorkspaceHero`, waiting, in the hero's own frame and classes, so its size
 * at each width is the hero's: the round avatar beside the title and the
 * line under it, the owner's action when the page has one, what the page
 * puts above the counters, and the counters in the same frosted block.
 *
 * Every line is drawn at the line's own height (the title's 32px and then
 * 36px, the description's 1.65, the counters' 1.5, at their font sizes),
 * because those lines are what make the hero as tall as it is. Bars as tall as their padding guessed it left the archive's hero
 * 38px short: one title line where a named one takes two, a description
 * 5px short and counters 9px short.
 */
export function WorkspaceHeroSkeleton({
  stats = 3,
  statsClassName,
  action = false,
  named = false,
  side,
}: {
  /** How many counters the page's hero shows; 0 for none. */
  stats?: number;
  /** The page's hooks on the counters, as its own drawing of them has. */
  statsClassName?: string;
  /** The owner's main action under the copy (the lists' "Nova lista"). */
  action?: boolean;
  /**
   * A title that names somebody ("Avaliações de Ueslei Paim", "Listas de
   * ..."), which on a phone is two lines by construction: the page draws the
   * title's own words on one and the name on the other, cut with an ellipsis
   * when it is long and alone on its line when it is short (`WorkspaceHero`
   * with a `NamedTitle`, the page's side of this). The owner's own title
   * ("Suas listas", "Sua carteira") stays on one.
   */
  named?: boolean;
  /** What the page puts above the counters (the library's privacy row). */
  side?: ReactNode;
}) {
  return (
    <div className={heroFrameClass} aria-hidden="true">
      <div className={heroContentClass}>
        <div className={heroIdentityClass}>
          <span className="skeleton-block size-16 rounded-full max-sm:size-12" />
          <div className="min-w-0">
            {/* The h1, the page title's lines (`pageHeadingClass`): 32px on
                a phone and 36px from 621px, as `PageHeaderSkeleton` draws
                them. Two lines on a phone are two 29px bars 6px apart, the
                64px the title takes. */}
            <div className="grid gap-1.5">
              <div
                className={cn(
                  "skeleton-block h-8 w-[min(14rem,80%)] rounded-8 sm:h-9",
                  named && "max-sm:h-7.25",
                )}
              />
              {named && (
                <div className="skeleton-block h-7.25 w-[min(10rem,60%)] rounded-8 sm:hidden" />
              )}
            </div>
            {/* The description: 10px above it, 12px type on 1.65 lines, and
                two of them on a phone. */}
            <div className={heroLeadClass}>
              <div className="flex h-[1.65em] items-center">
                <div className="skeleton-block h-3 w-[min(440px,100%)] rounded-4" />
              </div>
              <div className="flex h-[1.65em] items-center sm:hidden">
                <div className="skeleton-block h-3 w-[70%] rounded-4" />
              </div>
            </div>
          </div>
          {action && (
            <div className={heroActionRowClass}>
              <div className="skeleton-block h-11 w-36 rounded-10 max-sm:w-full" />
            </div>
          )}
        </div>
        {(side || stats > 0) && (
          <div className={heroAsideClass}>
            {side}
            {stats > 0 && (
              <WorkspaceHeroStatsSkeleton
                count={stats}
                className={statsClassName}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The counters, waiting: the label's line (10px on 1.5) and the number's
 * (19px on 1.5), in the counters' own classes.
 */
export function WorkspaceHeroStatsSkeleton({
  count = 3,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <dl
      className={cn(heroStatsClass, className)}
      aria-hidden="true"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={heroStatClass}>
          <dt className={cn(heroStatLabelClass, "h-[1.5em]")}>
            <span className="skeleton-block h-3 w-14 rounded-4" />
          </dt>
          <dd className={cn(heroStatValueClass, "flex h-[1.5em] items-center")}>
            <span className="skeleton-block h-5.5 w-8 rounded-6" />
          </dd>
        </div>
      ))}
    </dl>
  );
}
