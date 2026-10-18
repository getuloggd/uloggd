import {
  PageHeaderSkeleton,
  pageColumnClass,
} from "@/components/shared/page-sections";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";
import { cn } from "@/shared/utils/utils";

/**
 * The game's logs, waiting: the page's own header, its title's line and the
 * line of totals under it in the page's column, then the stream. The page
 * is reached from the game's "Ver registros", there only when there are
 * some, so it waits with the totals. No name on the landmark: one in
 * English was read to every locale, and the page names itself when it
 * arrives.
 */
export default function Loading() {
  return (
    <main
      className={cn(
        pageColumnClass,
        "social-skeleton min-w-0 flex-1 gap-0 md:gap-0",
      )}
      aria-busy="true"
    >
      <PageHeaderSkeleton lead={1} className="mb-7 sm:mb-9" />
      <ArchiveStreamSkeleton />
    </main>
  );
}
