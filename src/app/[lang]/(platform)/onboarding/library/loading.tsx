import { onboardingLibraryClass } from "@/features/auth/components/auth-ui";

/**
 * The last onboarding step, waiting, in its own column: the eyebrow, the
 * title and the paragraph, the Backloggd import card (its header over a
 * rule, then the field and its button, the note and the three promises) and
 * the two ways out. It is the first screen after sign-up, and the generic
 * title-and-bars drawing it fell back to was nothing like the card that
 * followed.
 */
export default function Loading() {
  return (
    <main className={onboardingLibraryClass} aria-busy="true">
      {/* The eyebrow (11px), the title's line (32px, then 36px) and the
          lead's (24px), as `eyebrowClass`, `pageHeadingClass` and
          `pageLeadClass` draw them. */}
      <header className="flex min-w-0 flex-col gap-2" aria-hidden>
        <span className="flex h-[1.5em] items-center text-11">
          <span className="skeleton-block h-2.5 w-20" />
        </span>
        <span className="flex h-8 items-center sm:h-9">
          <span className="skeleton-block h-6 w-[min(320px,80%)] sm:h-7" />
        </span>
        <span className="flex max-w-[640px] flex-col">
          {["w-full", "w-full", "w-2/3"].map((width, index) => (
            <span key={index} className="flex h-6 items-center">
              <span className={`skeleton-block h-3.5 ${width}`} />
            </span>
          ))}
        </span>
      </header>
      <div
        className="min-w-0 overflow-hidden rounded-12 border border-edge bg-panel"
        aria-hidden
      >
        <div className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-3 border-b border-line p-4 sm:p-5">
          <span className="skeleton-block size-10 rounded-10" />
          <span className="grid gap-2 pt-1">
            <span className="skeleton-block h-4.5 w-56 max-w-full" />
            <span className="skeleton-block h-3 w-full" />
            <span className="skeleton-block h-3 w-3/4" />
          </span>
        </div>
        <div className="grid gap-3 p-4 sm:p-5">
          <span className="grid gap-2">
            <span className="skeleton-block h-3 w-40" />
            <span className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <span className="skeleton-block h-11 rounded-8" />
              <span className="skeleton-block h-11 rounded-8 sm:w-36" />
            </span>
            <span className="skeleton-block h-3 w-4/5" />
          </span>
          <span className="grid gap-2 md:grid-cols-3">
            {[0, 1, 2].map((item) => (
              <span key={item} className="skeleton-block h-17 rounded-9" />
            ))}
          </span>
        </div>
      </div>
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        aria-hidden
      >
        <span className="skeleton-block h-10 w-60 rounded-8" />
        <span className="skeleton-block h-10 w-36 rounded-8" />
      </div>
    </main>
  );
}
