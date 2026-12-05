import { PageHeaderSkeleton } from "@/components/shared/page-sections";
import { profileSubpageClass } from "@/features/profile/subpage-classes";
import { badgeRowClass, badgeRowsClass } from "@/features/badges/badge-classes";

/**
 * The badges page waiting: its header and rows in the page's own columns,
 * each the art's circle and three lines, as many as a common page holds.
 */
export function BadgesPageSkeleton() {
  return (
    <main className={profileSubpageClass} aria-busy="true">
      <PageHeaderSkeleton lead={1} className="mb-6" />
      <ul className={badgeRowsClass} aria-hidden>
        {Array.from({ length: 9 }, (_, index) => (
          <li key={index} className={badgeRowClass}>
            <span className="skeleton-block size-14 flex-none rounded-full" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="skeleton-block h-3.5 w-2/5 rounded-4" />
              <span className="skeleton-block h-3 w-4/5 rounded-4" />
              <span className="skeleton-block h-2.5 w-1/3 rounded-4" />
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
