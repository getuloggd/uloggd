/**
 * The last onboarding step, waiting, in its own column: the eyebrow, the
 * title and the paragraph, the Backloggd import card (its header, then the
 * field in its inset box) and the two ways out. It is the first screen after
 * sign-up, and the generic title-and-bars drawing it fell back to was nothing
 * like the card that followed.
 */
export default function Loading() {
  return (
    <main className="onboarding-library" aria-busy="true">
      <header aria-hidden>
        <div className="skeleton-block h-3 w-24 rounded-4" />
        <div className="skeleton-block mt-2 h-7 w-[min(320px,80%)] rounded-8" />
        <div className="mt-3 grid max-w-[60ch] gap-2">
          <span className="skeleton-block h-3.5 w-full rounded-4" />
          <span className="skeleton-block h-3.5 w-full rounded-4" />
          <span className="skeleton-block h-3.5 w-2/3 rounded-4" />
        </div>
      </header>
      <div
        className="grid gap-5 rounded-11 border border-edge bg-panel p-5 max-sm:p-4"
        aria-hidden
      >
        <div className="grid grid-cols-[42px_minmax(0,1fr)] items-start gap-3.25">
          <span className="skeleton-block size-10.5 rounded-10" />
          <span className="grid gap-2 pt-0.5">
            <span className="skeleton-block h-4 w-56 max-w-full rounded-6" />
            <span className="skeleton-block h-3 w-full rounded-4" />
            <span className="skeleton-block h-3 w-3/4 rounded-4" />
          </span>
        </div>
        <div className="grid gap-2 rounded-10 border border-edge bg-inset p-4">
          <span className="skeleton-block h-3 w-40 rounded-4" />
          <span className="skeleton-block h-11 w-full rounded-9" />
          <span className="skeleton-block h-3 w-4/5 rounded-4" />
        </div>
      </div>
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        aria-hidden
      >
        <span className="skeleton-block h-10 w-60 rounded-9" />
        <span className="skeleton-block h-10 w-36 rounded-9" />
      </div>
    </main>
  );
}
