"use client";

import { useParams } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import ListsLoading from "@/app/[lang]/lists/loading";

export default function Loading() {
  const { id } = useParams<{ id: string }>();
  if (!contentKey(id)) return <ListsLoading />;
  return (
    <main
      className="social-page social-skeleton list-detail-loading"
      aria-busy="true"
    >
      <header className="list-detail-loading-header" aria-hidden="true">
        <span className="skeleton-block" />
        <span className="skeleton-block" />
        <div>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </div>
        <div>
          <span className="skeleton-block" />
          <span className="skeleton-block" />
          <span className="skeleton-block" />
        </div>
      </header>
      {/* The body is left to the page's own skeleton. The route cannot know
          whether this is a list or a tier list, and drawing a grid of covers
          here meant a tier list showed one skeleton, then another, then its
          tiers. Reserved space only, so nothing below jumps. */}
      <div className="list-detail-loading-body" aria-hidden="true" />
    </main>
  );
}
