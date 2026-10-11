/**
 * The suspension screen before its data, in its own card: the mark and the
 * title, the countdown, two facts, three effects, the appeal and the
 * actions. It borrowed the lists' form placeholder, a 420px card of four
 * bars, so the takeover changed shape when it arrived.
 */
export default function Loading() {
  return (
    <main
      className="fixed inset-0 z-(--layer-takeover) grid place-items-start justify-center overflow-y-auto bg-canvas px-4 py-6 sm:place-items-center"
      aria-busy="true"
    >
      <div
        className="grid w-[min(560px,100%)] min-w-0 gap-3.5 rounded-16 border border-edge bg-panel px-4.5 py-5.5 sm:p-7"
        aria-hidden
      >
        <span className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-3.5">
          <span className="skeleton-block size-12 rounded-14" />
          <span className="grid gap-2">
            <span className="skeleton-block h-2.5 w-28" />
            <span className="skeleton-block h-5 w-full max-w-80" />
          </span>
        </span>
        <span className="skeleton-block block h-[86px] w-full rounded-12" />
        <span className="grid gap-2.5 sm:grid-cols-2">
          <span className="skeleton-block block h-15 rounded-10" />
          <span className="skeleton-block block h-15 rounded-10" />
        </span>
        <span className="grid gap-2.5">
          {Array.from({ length: 3 }, (_, index) => (
            <span key={index} className="skeleton-block block h-4 w-full" />
          ))}
        </span>
        <span className="skeleton-block block h-24 w-full rounded-12" />
        <span className="flex flex-wrap gap-2.5">
          <span className="skeleton-block h-10 flex-1 rounded-9 sm:w-44 sm:flex-none" />
          <span className="skeleton-block h-10 flex-1 rounded-9 sm:w-48 sm:flex-none" />
        </span>
      </div>
    </main>
  );
}
