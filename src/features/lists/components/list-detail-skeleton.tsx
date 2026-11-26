import { pageHeadingClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import { listDetailPageClass } from "@/features/lists/list-detail-classes";

/**
 * A list page, waiting: the header every list and tier list share, and the
 * body left to the page's own skeleton (the route cannot tell the two kinds
 * apart, and a grid then tiers read as two skeletons in a row). Space is
 * reserved so nothing below jumps.
 *
 * The header is drawn in the page's own elements and classes
 * (`list-detail-header` and its title, author, description, meta and social
 * rows), with bars where the words go, so each row lands at the page's line
 * heights and margins at every width. It used to be a grid of bars of its own
 * that had no author row, and once a signed-in reader got "Você jogou X de Y"
 * over the list it had no room for that either: the social row and the games
 * dropped by more than a hundred pixels when the page arrived.
 *
 * `signedIn` draws what a signed-in reader gets on somebody else's list: the
 * progress panel (with its row of shelves, the common case for somebody with
 * a library). The report is in the "..." every reader gets, so the social
 * row is the same for both. The route can tell who is signed in but not
 * whose list it is, so the owner's own controls are left to the page, and
 * so is the line crediting the list a copy came from, which only a copy
 * has.
 */
export function ListDetailSkeleton({
  signedIn = false,
}: {
  signedIn?: boolean;
}) {
  return (
    <main
      className={cn(listDetailPageClass, "social-skeleton list-detail-loading")}
      aria-busy="true"
    >
      <header className="list-detail-header" aria-hidden="true">
        <h1 className={pageHeadingClass}>
          <span className="skeleton-block inline-block h-[0.9em] w-[min(420px,72%)] rounded-8 align-[-0.1em]" />
        </h1>
        <span className="list-detail-author">
          <span className="skeleton-block size-7 rounded-full" />
          <span className="skeleton-block h-2.75 w-24 rounded-4" />
        </span>
        <p>
          <span className="skeleton-block inline-block h-[0.9em] w-[min(600px,92%)] rounded-4 align-[-0.1em]" />
        </p>
        <div className="list-detail-meta">
          <span className="skeleton-block h-5.25 w-23 rounded-full" />
          <span className="skeleton-block h-2.75 w-14 rounded-4" />
          <span className="skeleton-block h-2.75 w-24 rounded-4" />
        </div>
        {signedIn && (
          // ListPlayedStats' own frame: the sentence's line, the bar, and
          // the row of shelf chips.
          <div className="mt-4 grid w-full max-w-140 min-w-0 gap-2.5 rounded-10 border border-line bg-panel px-3.5 py-3">
            <div className="text-13">
              <span className="skeleton-block inline-block h-[0.9em] w-40 max-w-full rounded-4 align-[-0.1em]" />
            </div>
            <span className="skeleton-block h-1.5 rounded-full" />
            <div className="flex min-w-0 flex-wrap gap-1.5">
              <span className="skeleton-block h-4.75 w-20 rounded-full" />
              <span className="skeleton-block h-4.75 w-16 rounded-full" />
            </div>
          </div>
        )}
        {/* The like, the share and the "..." every reader gets
            (`ListMoreActions`, 32px square), on one line. "Baixar" is a
            tier list's and a bingo card's alone, so it is left to the
            page, as the kind is. */}
        <div className="list-detail-social">
          <span className="skeleton-block h-8 w-14 rounded-8" />
          <span className="skeleton-block h-8 w-28 rounded-8" />
          <span className="skeleton-block size-8 rounded-8" />
        </div>
      </header>
      <div className="list-detail-loading-body" aria-hidden="true" />
    </main>
  );
}
