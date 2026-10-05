/**
 * A list page, waiting: the header every list and tier list share, and the
 * body left to the page's own skeleton (the route cannot tell the two kinds
 * apart, and a grid then tiers read as two skeletons in a row). Space is
 * reserved so nothing below jumps.
 */
export function ListDetailSkeleton() {
  return (
    <main
      className="social-page social-skeleton list-detail-loading"
      aria-busy="true"
    >
      <header className="list-detail-loading-header" aria-hidden="true">
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <div>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </div>
        <div>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </div>
      </header>
      <div className="list-detail-loading-body" aria-hidden="true" />
    </main>
  );
}
