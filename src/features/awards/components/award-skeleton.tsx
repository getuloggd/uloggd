/** The categories of an edition, waiting: a heading and a row of covers each. */
export function AwardCategoriesSkeleton() {
  return (
    <div className="awards-categories" aria-hidden data-awards-skeleton>
      {Array.from({ length: 3 }, (_, i) => (
        <div className="awards-category awards-category-loading" key={i}>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
          <div className="awards-nominees">
            {Array.from({ length: 5 }, (_, j) => (
              <span className="skeleton-block awards-nominee-cover" key={j} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
