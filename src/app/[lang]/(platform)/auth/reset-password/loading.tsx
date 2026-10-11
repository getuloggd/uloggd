/** The page's own single-column frame, so the card waits where it will land
 *  instead of in the sign-in page's wide left column. */
export default function Loading() {
  return (
    <main className="login-shell auth-single" aria-busy="true">
      <div className="form-loading-card">
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <span className="skeleton-block" />
      </div>
    </main>
  );
}
