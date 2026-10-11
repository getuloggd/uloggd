import "@/features/auth/styles/mfa.css";

/** The challenge's own centred frame, so the card waits where it will land
 *  instead of in the sign-in page's wide left column. */
export default function Loading() {
  return (
    <main className="mfa-challenge-page" aria-busy="true">
      <div className="form-loading-card">
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <span className="skeleton-block" />
      </div>
    </main>
  );
}
