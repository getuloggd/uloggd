"use client";

import { usePathname } from "next/navigation";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import {
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { useOwnPageSkeleton } from "@/components/shared/skeleton-viewer";
import { cn } from "@/shared/utils/utils";

/**
 * The wallet, waiting: the next-draw bar, the collection's heading and its
 * six slots (a wallet always has six, full or empty), in the sizes the page
 * lands in, so nothing moves when it arrives. The owner's hero says "Sua
 * carteira" on one line, anybody else's names its owner (two lines on a
 * phone); the header's wallet button says which, and a bare /wallet is the
 * viewer's own (it redirects there).
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  const owner =
    useOwnPageSkeleton(pathname) || /^\/[^/]+\/wallet\/?$/.test(pathname);
  return (
    <main
      className={cn(workspacePageClass, "social-skeleton wallet-page")}
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton named={!owner} />
      <div
        className={cn(
          workspaceBodyClass,
          "workspace-page-body reviews-workspace",
        )}
      >
        <div className="flex flex-col gap-8">
          <div className="flex items-center gap-4 rounded-12 border border-line bg-panel p-4 sm:p-5">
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
                  className="skeleton-block h-[198px] rounded-12"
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
