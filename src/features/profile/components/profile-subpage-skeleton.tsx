import { PageHeaderSkeleton } from "@/components/shared/page-sections";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { ConnectionsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import { cn } from "@/shared/utils/utils";

/**
 * The pages under a profile, waiting, in the page's own frame: the page's
 * header (the site's `PageHeader` for the connections, the recaps' own for
 * the other two), then what that page draws under it.
 *
 * - `connections`: the followers and following tabs, the search field and
 *   the grid of people, which the grid used to wait without, so it dropped
 *   by both rows when they arrived.
 * - `numbers` (the stats page) and `year` (a year recap): the headline card,
 *   the row of figures and the panels, in the same `year-*` classes the
 *   pages use, so their spacing is the pages'. Numbers has a line under its
 *   title; a year has its step-through toolbar.
 */
export function ProfileSubpageSkeleton({
  variant,
}: {
  variant: "connections" | "numbers" | "year";
}) {
  const recap = variant === "numbers" || variant === "year";
  return (
    // No name: a landmark named in English was read to every locale, and the
    // page names itself when it arrives.
    <main
      className={cn(
        "social-page profile-subpage social-skeleton",
        recap && "year-wrapped",
      )}
      aria-busy="true"
    >
      {variant === "connections" ? (
        <>
          <PageHeaderSkeleton className="mb-6" />
          <TabBarSkeleton count={2} className="mt-3.5 max-sm:-mx-0.5" />
          <div
            className="skeleton-block mt-4 mb-4.5 h-11 max-w-155 rounded-10"
            aria-hidden
          />
          <ConnectionsBodySkeleton />
        </>
      ) : (
        <>
          <header className="profile-subpage-header" aria-hidden>
            <div className="skeleton-block mt-2 h-9 w-[min(420px,80%)] rounded-8" />
            {variant === "numbers" && (
              <div className="skeleton-block mt-2.5 h-3 w-[min(520px,95%)] rounded-4" />
            )}
          </header>
          <div className="year-loading-body" aria-hidden>
            {variant === "year" && (
              <div className="year-toolbar">
                <span className="skeleton-block size-8.5 rounded-9" />
                <span className="skeleton-block h-4 w-11.5 rounded-4" />
                <span className="skeleton-block size-8.5 rounded-9" />
                <span className="skeleton-block ml-auto h-8.5 w-28 rounded-8" />
              </div>
            )}
            <div className="year-hero-card skeleton-block" />
            <div className="year-stat-grid">
              {Array.from(
                { length: variant === "year" ? 6 : 8 },
                (_, index) => (
                  <span className="year-stat skeleton-block" key={index} />
                ),
              )}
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
