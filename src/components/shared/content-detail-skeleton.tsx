import {
  shotBodyClass,
  shotGameClass,
  shotLayoutClass,
  shotPostClass,
} from "@/features/screenshots/screenshot-classes";

export function ContentDetailSkeleton({
  kind = "review",
}: {
  kind?: "review" | "entry" | "screenshot" | "clip" | "journal";
}) {
  if (kind === "review")
    return (
      <main
        className="social-page social-skeleton review-page content-detail-skeleton content-detail-skeleton-review"
        aria-busy="true"
      >
        <article className="review-page-card skeleton-review-detail">
          <header>
            <span className="skeleton-block" />
            <div>
              <span className="skeleton-block" />
              <div className="skeleton-review-byline">
                <span className="skeleton-block" />
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </div>
              <div className="skeleton-review-verdict">
                <span className="skeleton-block" />
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </div>
            </div>
          </header>
          <div className="skeleton-review-copy">
            {Array.from({ length: 5 }, (_, index) => (
              <span className="skeleton-block" key={index} />
            ))}
          </div>
          <div className="skeleton-review-aspects">
            <span className="skeleton-block" />
            <div>
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </div>
          </div>
          <footer>
            <span className="skeleton-block" />
            <span className="skeleton-block" />
          </footer>
        </article>
        <section className="skeleton-review-comments">
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </section>
      </main>
    );

  if (kind === "journal")
    return (
      <main
        className="social-page social-skeleton journal-page content-detail-skeleton content-detail-skeleton-journal"
        aria-busy="true"
      >
        <article className="journal-page-card skeleton-journal-detail">
          <header>
            <span className="skeleton-block" />
            <div>
              <span className="skeleton-block" />
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </div>
          </header>
          <div className="skeleton-journal-stats">
            {Array.from({ length: 4 }, (_, index) => (
              <span className="skeleton-block" key={index} />
            ))}
          </div>
          <div className="skeleton-journal-layout">
            <section>
              <span className="skeleton-block" />
              <div>
                {Array.from({ length: 3 }, (_, index) => (
                  <article key={index}>
                    <span className="skeleton-block" />
                    <div>
                      <span className="skeleton-block" />
                      <span className="skeleton-block" />
                      <span className="skeleton-block" />
                    </div>
                  </article>
                ))}
              </div>
            </section>
            <aside>
              <span className="skeleton-block" />
              {Array.from({ length: 4 }, (_, index) => (
                <span className="skeleton-block" key={index} />
              ))}
            </aside>
          </div>
        </article>
      </main>
    );

  // A journal entry is a cover, a byline, its play metadata, the note, and an
  // ordered gallery. The generic two-block placeholder collapsed all of that
  // into a stub, so the page jumped once the real entry arrived.
  if (kind === "entry")
    return (
      <main
        className="social-page social-skeleton diary-entry-page content-detail-skeleton content-detail-skeleton-entry"
        aria-busy="true"
      >
        <article className="review-page-card skeleton-review-detail">
          <header>
            <span className="skeleton-block" />
            <div>
              <span className="skeleton-block" />
              <div className="skeleton-review-byline">
                <span className="skeleton-block" />
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </div>
              <div className="skeleton-review-verdict">
                <span className="skeleton-block" />
                <span className="skeleton-block" />
              </div>
            </div>
          </header>
          <div className="skeleton-review-copy">
            {Array.from({ length: 3 }, (_, index) => (
              <span className="skeleton-block" key={index} />
            ))}
          </div>
          <div className="skeleton-entry-gallery">
            {Array.from({ length: 2 }, (_, index) => (
              <span className="skeleton-block" key={index} />
            ))}
          </div>
          <footer>
            <span className="skeleton-block" />
            <span className="skeleton-block" />
          </footer>
        </article>
        <section className="skeleton-review-comments">
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </section>
      </main>
    );

  // A shot is the picture across the width, with who posted it, the game
  // and what was said beside it from 1100px up and under it below that. A
  // clip is the same page with its player in the picture's place, a 16:9
  // frame whatever the clip, so the frame drawn here is the one it lands in.
  // The page's own frame classes, so the columns and the joined corner are
  // the ones it lands in, and the card's rows as the page draws them: the
  // author with the date and the menu at the row's end, the game, the
  // words, the reactions.
  return (
    <main
      className={`social-page social-skeleton screenshot-page content-detail-skeleton ${
        kind === "clip"
          ? "content-detail-skeleton-clip"
          : "content-detail-skeleton-screenshot"
      }`}
      aria-busy="true"
      data-kind={kind === "clip" ? "clip" : "shot"}
    >
      <div className={shotLayoutClass} aria-hidden>
        <div className={shotPostClass} data-shot-part="media">
          <span className="skeleton-block block aspect-video w-full rounded-none" />
        </div>
        <div className={shotBodyClass} data-shot-part="card">
          <div className="flex items-center gap-2">
            <span className="skeleton-block size-9 flex-none rounded-full" />
            <span className="grid min-w-0 flex-1 gap-1.5">
              <span className="skeleton-block h-3.5 w-32 max-w-full rounded-4" />
              <span className="skeleton-block h-2.5 w-24 max-w-full rounded-4" />
            </span>
            <span className="skeleton-block h-2.5 w-16 flex-none rounded-4" />
            <span className="skeleton-block size-10 flex-none rounded-8" />
          </div>
          <div className={shotGameClass}>
            <span className="skeleton-block aspect-3/4 w-13 rounded-8" />
            <span className="grid flex-1 gap-1.5">
              <span className="skeleton-block h-2.5 w-20 rounded-4" />
              <span className="skeleton-block h-3.5 w-40 max-w-full rounded-4" />
              <span className="skeleton-block h-2.5 w-24 rounded-4" />
            </span>
          </div>
          <span className="my-1 skeleton-block h-3 w-3/4 rounded-4" />
          {/* The like and the share, at the touch size the page gives them
              under a finger. */}
          <div className="flex gap-2">
            <span className="skeleton-block h-8 w-13 rounded-8 pointer-coarse:h-10" />
            <span className="skeleton-block h-8 w-28 rounded-8 pointer-coarse:h-10" />
          </div>
        </div>
      </div>
    </main>
  );
}
