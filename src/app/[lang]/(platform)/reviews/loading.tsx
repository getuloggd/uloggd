"use client";

import { usePathname } from "next/navigation";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import {
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";
import { useOwnPageSkeleton } from "@/components/shared/skeleton-viewer";
import { cn } from "@/shared/utils/utils";

/**
 * The archive, waiting: the hero, the row of four filters (all, reviews,
 * sessions, runs) and the stream, which is all `ProfileArchive` draws. It
 * used to add a filter workbench and a results heading the page had stopped
 * rendering, so the stream jumped up by about 200px when it arrived.
 *
 * The owner's archive says "Suas avaliações" on one line; anybody else's
 * names its owner, on two lines on a phone. A bare /reviews is the viewer's
 * own (it redirects there).
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  const owner =
    useOwnPageSkeleton(pathname) || /^\/[^/]+\/reviews\/?$/.test(pathname);
  return (
    <main
      className={cn(workspacePageClass, "social-skeleton reviews-page")}
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton named={!owner} />
      <div
        className={cn(
          workspaceBodyClass,
          "workspace-page-body reviews-workspace",
        )}
      >
        <TabBarSkeleton count={4} className="mb-3.5" />
        <ArchiveStreamSkeleton />
      </div>
    </main>
  );
}
