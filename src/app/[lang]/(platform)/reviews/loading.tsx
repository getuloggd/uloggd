import { TabBarSkeleton } from "@/components/ui/tabs";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";

/**
 * The archive, waiting: the hero, the row of four filters (all, reviews,
 * sessions, runs) and the stream, which is all `ProfileArchive` draws. It
 * used to add a filter workbench and a results heading the page had stopped
 * rendering, so the stream jumped up by about 200px when it arrived.
 */
export default function Loading() {
  return (
    <main
      className="social-page social-skeleton workspace-layout-page reviews-page"
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton named />
      <div className="workspace-page-body reviews-workspace">
        <TabBarSkeleton count={4} className="mb-3.5" />
        <ArchiveStreamSkeleton />
      </div>
    </main>
  );
}
