"use client";

import { usePathname } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import { TabBarSkeleton } from "@/components/ui/tabs";
import {
  useOwnPageSkeleton,
  useSignedInSkeleton,
} from "@/components/shared/skeleton-viewer";
import { ListDetailSkeleton } from "@/features/lists/components/list-detail-skeleton";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import {
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { cn } from "@/shared/utils/utils";
import { ListCardsSkeleton } from "@/features/lists/components/list-cards-skeleton";
import { AwardDetailSkeleton } from "@/features/awards/components/award-skeleton";

/**
 * A filter in a shelf's toolbar (`FilterSelect`): one 40px trigger with its
 * name inside, at about the width its words take (`className`), growing
 * into the row below 768px as the trigger does, so the placeholders wrap
 * where the selects will.
 */
function FilterSkeleton({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "skeleton-block h-10 flex-auto rounded-8 md:flex-none",
        className,
      )}
    />
  );
}

/**
 * The lists workspace, waiting, in the order `ListsCollection` draws it: the
 * search with its pickers (kind, then visibility for the owner, then order),
 * the own and shared tabs, the owner's folder chips, then the cards. It drew a
 * heading the collection does not have, then three tabs above the controls,
 * so the rows swapped places when the page arrived.
 */
export function ListsIndexSkeleton({ owner = false }: { owner?: boolean }) {
  return (
    <main
      className={cn(workspacePageClass, "lists-page lists-loading")}
      aria-busy="true"
    >
      {/* The owner's hero says "Suas listas"; anybody else's names its
          owner. */}
      <WorkspaceHeroSkeleton
        stats={owner ? 3 : 2}
        action={owner}
        named={!owner}
      />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        <section className="lists-collection" aria-hidden="true">
          <div className="lists-toolbar">
            <div className="lists-toolbar-controls">
              <span className="skeleton-block min-h-11 min-w-60 flex-[1_1_260px] rounded-9 max-sm:basis-full max-sm:min-w-0" />
              {/* "Tipo: Todos", "Visibilidade: Todos", "Ordenar:
                  Atualizadas recentes". */}
              <FilterSkeleton className="w-36" />
              {owner && <FilterSkeleton className="w-44" />}
              <FilterSkeleton className="w-62" />
            </div>
          </div>
          <TabBarSkeleton count={2} className="mt-4.5 mb-4" />
          {owner && (
            <div className="mb-5 flex items-center gap-2.5">
              <span className="skeleton-block h-7.5 w-16 rounded-full" />
              <span className="skeleton-block size-7.5 rounded-full" />
            </div>
          )}
          <ListCardsSkeleton />
        </section>
      </div>
    </main>
  );
}

/**
 * An awards shelf, waiting: the same page frame, with the collection's heading
 * and its filters (status for the owner, then order) over the cards.
 */
function AwardsShelfSkeleton({ owner }: { owner: boolean }) {
  return (
    <main className={cn(workspacePageClass, "lists-page")} aria-busy="true">
      {/* "Suas premiações" for the owner; anybody else's names its owner. */}
      <WorkspaceHeroSkeleton action={owner} named={!owner} />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        <section className="lists-collection" aria-hidden="true">
          <div className="lists-toolbar">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <span className="skeleton-block h-5 w-40 rounded-6" />
              <span className="skeleton-block h-3 w-16 rounded-4" />
            </div>
            <div className="lists-toolbar-controls">
              {/* "Status: Todos", "Ordenar: Atualizadas recentes". */}
              {owner && <FilterSkeleton className="w-37" />}
              <FilterSkeleton className="w-62" />
            </div>
          </div>
          <div className="mt-4.5">
            <ListCardsSkeleton count={4} />
          </div>
        </section>
      </div>
    </main>
  );
}

/**
 * Coming from outside /lists, Next shows this boundary before the detail
 * page's own: the router's prefetch of a dynamic page stops at the first
 * loading boundary on its way, and this is it. Heading for a single list it
 * draws that page's skeleton, so the two boundaries look the same and the
 * hand-over is invisible, instead of an index of cards that is then replaced
 * by a list header. Awards reuse the boundary (awards/loading.tsx) the same
 * way: a shelf for a username, the edition's header for a public id. It drew
 * the shelf for every awards address, so opening an edition from anywhere
 * else showed a hero and cards that the edition's header then replaced.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  const [, section, id] = pathname.split("/").filter(Boolean);
  // A bare /lists or /awards is the viewer's own shelf (it redirects there).
  const own = useOwnPageSkeleton(pathname);
  const signedIn = useSignedInSkeleton();
  const owner = own || !id;
  const item = Boolean(id && contentKey(id));
  if (section === "lists" && item)
    return <ListDetailSkeleton signedIn={signedIn} />;
  if (section === "awards")
    return item ? (
      <AwardDetailSkeleton />
    ) : (
      <AwardsShelfSkeleton owner={owner} />
    );
  return <ListsIndexSkeleton owner={owner} />;
}
