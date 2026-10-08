/** The sign-in page's shape while it loads: the panel, then the highlights. */
export default function Loading() {
  return (
    <main
      className="mx-auto grid w-full max-w-[1180px] items-start gap-10 px-4 py-8 sm:px-6 md:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(400px,460px)] lg:gap-16 lg:px-8 lg:py-16"
      aria-busy="true"
    >
      <div className="flex flex-col gap-5 rounded-16 border border-line bg-panel p-5 sm:p-8 lg:order-last">
        <span className="skeleton-block h-10 w-full rounded-8" />
        <span className="skeleton-block h-8 w-1/2 rounded-8" />
        <span className="skeleton-block h-12 w-full rounded-10" />
        <span className="skeleton-block h-11 w-full rounded-10" />
        <span className="skeleton-block h-11 w-full rounded-10" />
        <span className="skeleton-block h-11 w-full rounded-10" />
      </div>
      <div className="flex flex-col gap-6 lg:pt-4">
        <span className="skeleton-block h-12 w-4/5 rounded-10" />
        <span className="skeleton-block h-5 w-3/5 rounded-6" />
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className="skeleton-block h-24 rounded-14" />
          ))}
        </div>
      </div>
    </main>
  );
}
