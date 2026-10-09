import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";

/**
 * The wallet, waiting: the next-draw bar, the collection's heading and its
 * six slots (a wallet always has six, full or empty), in the sizes the page
 * lands in, so nothing moves when it arrives.
 */
export default function Loading() {
  return (
    <main
      className="social-page social-skeleton wallet-page workspace-layout-page"
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton />
      <div className="workspace-page-body reviews-workspace">
        <div className="flex flex-col gap-8">
          <div className="flex items-center gap-4 rounded-14 border border-line bg-panel p-4 sm:p-5">
            <span className="skeleton-block size-10 flex-none rounded-10" />
            <span className="flex flex-1 flex-col gap-3">
              <span className="skeleton-block h-3.5 w-52 rounded-4" />
              <span className="skeleton-block h-2 w-full rounded-full" />
            </span>
          </div>
          <div className="flex flex-col gap-4">
            <span className="flex flex-col gap-2">
              <span className="skeleton-block h-4.5 w-28 rounded-4" />
              <span className="skeleton-block h-3 w-72 max-w-full rounded-4" />
            </span>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {Array.from({ length: 6 }, (_, index) => (
                <span
                  className="skeleton-block h-[198px] rounded-14"
                  key={index}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
