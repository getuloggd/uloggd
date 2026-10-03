"use client";

import { useParams } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import ListsLoading from "@/app/[lang]/lists/loading";
import { CollectionGridSkeleton } from "@/features/lists/components/collection-grid-skeleton";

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
      <div
        className="list-detail-loading-add skeleton-block"
        aria-hidden="true"
      />
      <CollectionGridSkeleton />
    </main>
  );
}
