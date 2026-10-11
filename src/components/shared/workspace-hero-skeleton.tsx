import { cn } from "@/shared/utils/utils";

/**
 * `WorkspaceHero`, waiting, in its own frame and classes, so its size at each
 * width (and each page's override of it) is the hero's: the avatar, the title
 * and the line under it, the owner's action when the page has one, and the
 * counters in the same frosted block.
 *
 * The copy is drawn with divs: `.workspace-hero-copy > span` is the eyebrow
 * rule, and the hero has no eyebrow any more (the skeleton still drew one).
 *
 * Every line is drawn in a box of the line's own height (the title's 1, the
 * description's 1.65, the counters' 1.5, at their font sizes), with the bar
 * inside it, because on a phone those lines are what make the hero as tall
 * as it is. Bars as tall as their padding guessed it left the archive's hero
 * 38px short: one title line where a named one takes two, a description
 * 5px short and counters 9px short.
 */
export function WorkspaceHeroSkeleton({
  stats = 3,
  action = false,
  named = false,
}: {
  /** How many counters the page's hero shows. */
  stats?: number;
  /** The owner's main action under the copy (the lists' "Nova lista"). */
  action?: boolean;
  /**
   * A title that names somebody ("Avaliações de Ueslei Paim", "Listas de
   * ..."), which on a phone is two lines by construction: the page draws the
   * title's own words on one and the name on the other, cut with an ellipsis
   * when it is long and alone on its line when it is short (`WorkspaceHero`
   * with a `NamedTitle`, the page's side of this). A title of one word
   * ("Listas", "Premiações") stays on one.
   */
  named?: boolean;
}) {
  return (
    <div className="workspace-hero workspace-hero-skeleton" aria-hidden="true">
      <div className="workspace-hero-content">
        <span className="workspace-hero-avatar skeleton-block" />
        <div className="workspace-hero-copy">
          {/* The h1: 8px above it, a line as tall as its font (line-height
              1), 30px on a phone and up to 42px wide. Two lines on a phone
              are two 27px bars 6px apart, the 60px the title takes. */}
          <div className="mt-2 grid gap-1.5">
            <div
              className={cn(
                "skeleton-block h-[clamp(1.875rem,4vw,2.625rem)] w-[min(14rem,80%)] rounded-8",
                named && "max-sm:h-6.75",
              )}
            />
            {named && (
              <div className="skeleton-block h-6.75 w-[min(10rem,60%)] rounded-8 sm:hidden" />
            )}
          </div>
          {/* The description: 10px above it, 12px type on 1.65 lines, and
              two of them on a phone. */}
          <div className="mt-2.5 text-12">
            <div className="flex h-[1.65em] items-center">
              <div className="skeleton-block h-3 w-[min(440px,100%)] rounded-4" />
            </div>
            <div className="flex h-[1.65em] items-center sm:hidden">
              <div className="skeleton-block h-3 w-[70%] rounded-4" />
            </div>
          </div>
          {action && (
            <div className="skeleton-block mt-5 h-11 w-36 rounded-10 max-sm:w-full" />
          )}
        </div>
        <dl className="workspace-hero-stats">
          {Array.from({ length: stats }, (_, index) => (
            <div key={index}>
              {/* The label's line (10px on 1.5) and the number's (19px on
                  1.5), as the stats rules size them. */}
              <dt className="h-[1.5em]">
                <span className="skeleton-block h-3 w-14 rounded-4" />
              </dt>
              <dd className="flex h-[1.5em] items-center">
                <span className="skeleton-block h-5.5 w-8 rounded-6" />
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
