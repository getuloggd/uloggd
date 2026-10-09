"use client";

import { useParams } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import ShelfLoading from "@/app/[lang]/(platform)/lists/loading";
import { AwardCategoriesSkeleton } from "@/features/awards/components/award-skeleton";

/** A username is a shelf; a public id is an edition. Each waits in its shape. */
export default function Loading() {
  const { id } = useParams<{ id: string }>();
  if (!contentKey(id)) return <ShelfLoading />;
  return (
    <main
      className="social-page social-skeleton list-detail-loading awards-page"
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
      <AwardCategoriesSkeleton />
    </main>
  );
}
