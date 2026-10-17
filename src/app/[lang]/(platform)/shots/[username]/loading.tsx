"use client";

import { usePathname } from "next/navigation";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import { ShotsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import { useOwnPageSkeleton } from "@/components/shared/skeleton-viewer";

/**
 * The screenshot workspace, waiting.
 *
 * Without this file the router had nothing to show while the page resolved, so
 * navigating here left the previous page on screen with no sign anything was
 * happening. The shapes mirror `page.tsx`: the same hero (with the owner's
 * "Publicar captura" when it is the viewer's own gallery), the same scope
 * tabs, then the gallery grid.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  // A bare /shots is the viewer's own gallery (it redirects there).
  const own = useOwnPageSkeleton(pathname);
  const owner = own || /^\/[^/]+\/shots\/?$/.test(pathname);
  return (
    <main
      className="social-page social-skeleton workspace-layout-page reviews-page"
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton named action={owner} />
      <div className="workspace-page-body reviews-workspace">
        <ShotsBodySkeleton />
      </div>
    </main>
  );
}
