"use client";

import { usePathname } from "next/navigation";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import {
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { ShotsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import { useOwnPageSkeleton } from "@/components/shared/skeleton-viewer";
import { cn } from "@/shared/utils/utils";

/**
 * The Galeria, waiting.
 *
 * Without this file the router had nothing to show while the page resolved, so
 * navigating here left the previous page on screen with no sign anything was
 * happening. The shapes mirror `page.tsx`: the same hero (the owner's "Sua
 * galeria" on one line with "Publicar na galeria" under it, or anybody else's
 * named title on two lines on a phone), the same Shots and Clips tabs, then
 * the grid.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  // A bare /gallery is the viewer's own gallery (it redirects there).
  const own = useOwnPageSkeleton(pathname);
  const owner = own || /^\/[^/]+\/gallery\/?$/.test(pathname);
  return (
    <main
      className={cn(workspacePageClass, "social-skeleton reviews-page")}
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton named={!owner} action={owner} />
      <div
        className={cn(
          workspaceBodyClass,
          "workspace-page-body reviews-workspace",
        )}
      >
        <ShotsBodySkeleton owner={owner} />
      </div>
    </main>
  );
}
