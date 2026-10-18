import { PageHeaderSkeleton } from "@/components/shared/page-sections";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";

/**
 * The game's logs, waiting: the page's own header, its title's line and the
 * line of totals under it at the page's margins, then the stream. No name on
 * the landmark: one in English was read to every locale, and the page names
 * itself when it arrives.
 */
export default function Loading() {
  return (
    <main className="social-page social-skeleton" aria-busy="true">
      <PageHeaderSkeleton lead={1} className="mt-2.25 mb-7 sm:mb-9" />
      <ArchiveStreamSkeleton />
    </main>
  );
}
