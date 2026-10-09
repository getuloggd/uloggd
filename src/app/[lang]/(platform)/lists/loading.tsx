"use client";

import { usePathname } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import { ListDetailSkeleton } from "@/features/lists/components/list-detail-skeleton";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import { ListCardsSkeleton } from "@/features/lists/components/list-cards-skeleton";

export function ListsIndexSkeleton() {
  return (
    <main
      className="social-page lists-page lists-loading workspace-layout-page"
      aria-busy="true"
    >
      <WorkspaceHeroSkeleton />
      <div className="workspace-page-body">
        <section className="lists-loading-workspace" aria-hidden="true">
          <header className="lists-loading-toolbar">
            <div className="lists-loading-heading">
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </div>
            <div className="lists-loading-tabs">
              {Array.from({ length: 3 }, (_, index) => (
                <span className="skeleton-block" key={index} />
              ))}
            </div>
            <div className="lists-loading-controls">
              <span className="skeleton-block" />
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </div>
          </header>
          <ListCardsSkeleton />
        </section>
      </div>
    </main>
  );
}

/**
 * Coming from outside /lists, Next shows this boundary before the detail
 * page's own. Heading for a single list it draws that page's skeleton, so the
 * two boundaries look the same and the hand-over is invisible, instead of an
 * index of cards that is then replaced by a list header.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  // Only /<lang>/lists/<id>: awards and profile lists reuse this boundary.
  const [, section, id] = pathname.split("/").filter(Boolean);
  return section === "lists" && id && contentKey(id) ? (
    <ListDetailSkeleton />
  ) : (
    <ListsIndexSkeleton />
  );
}
