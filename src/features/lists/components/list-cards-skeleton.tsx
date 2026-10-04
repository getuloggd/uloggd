const covers = Array.from({ length: 5 });

/**
 * A shelf of preview cards, waiting: a fan of covers and three lines each.
 *
 * Drawn by the route's `loading.tsx` and again by the collection when a
 * filter is asked for with nothing on screen yet, so the two moments show
 * the same placeholder. Lists and awards share the card, so they share this.
 */
export function ListCardsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="lists-row" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <article className="lists-loading-card" key={index}>
          <div className="lists-loading-stack">
            {covers.map((__, coverIndex) => (
              <span className="skeleton-block" key={coverIndex} />
            ))}
          </div>
          <div className="lists-loading-copy">
            <span className="skeleton-block" />
            <span className="skeleton-block" />
            <span className="skeleton-block" />
          </div>
        </article>
      ))}
    </div>
  );
}
