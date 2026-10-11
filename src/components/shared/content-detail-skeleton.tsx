export function ContentDetailSkeleton({
  kind = "review",
}: {
  kind?: "review" | "entry" | "screenshot" | "journal";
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

  // A screenshot is the picture across the width, with who posted it, the
  // game and what was said beside it from 1100px up and under it below that.
  // The page's own frame classes, so the columns and the shared corner are
  // the ones it lands in; it fell through to the 780px review card before.
  return (
    <main
      className="social-page social-skeleton screenshot-page content-detail-skeleton content-detail-skeleton-screenshot"
      aria-busy="true"
    >
      <div className="screenshot-layout" aria-hidden>
        <div className="screenshot-post">
          <span className="skeleton-block aspect-video w-full rounded-none" />
        </div>
        <div className="screenshot-post-body">
          <div className="flex items-center gap-2.5">
            <span className="skeleton-block size-9 flex-none rounded-full" />
            <span className="grid flex-1 gap-1.5">
              <span className="skeleton-block h-3.5 w-36 max-w-full rounded-4" />
              <span className="skeleton-block h-3 w-24 rounded-4" />
            </span>
          </div>
          <div className="flex gap-2">
            <span className="skeleton-block h-8.5 w-24 rounded-8" />
            <span className="skeleton-block size-8.5 rounded-8" />
          </div>
          <div className="flex items-center gap-3">
            <span className="skeleton-block h-16 w-12 flex-none rounded-6" />
            <span className="grid flex-1 gap-1.5">
              <span className="skeleton-block h-3.5 w-40 max-w-full rounded-4" />
              <span className="skeleton-block h-3 w-20 rounded-4" />
            </span>
          </div>
          <span className="grid gap-2">
            <span className="skeleton-block h-3 w-full rounded-4" />
            <span className="skeleton-block h-3 w-3/4 rounded-4" />
          </span>
          <div className="flex gap-2">
            <span className="skeleton-block h-8.5 w-16 rounded-8" />
            <span className="skeleton-block h-8.5 w-16 rounded-8" />
          </div>
        </div>
      </div>
    </main>
  );
}
