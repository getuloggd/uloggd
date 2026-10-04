import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import { ListCardsSkeleton } from "@/features/lists/components/list-cards-skeleton";

export default function Loading() {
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
