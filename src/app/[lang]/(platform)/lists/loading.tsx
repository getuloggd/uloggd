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
import type { ReactNode } from "react";
import { sectionRowClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import { ListCardsSkeleton } from "@/features/lists/components/list-cards-skeleton";
import {
  collectionFiltersClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";
import { AwardDetailSkeleton } from "@/features/awards/components/award-skeleton";

/**
 * A filter in a shelf's toolbar (`FilterSelect`): one 40px trigger with its
 * name inside, at about the width its words take (`className`), growing
 * into the row below 768px as the trigger does and a row of its own on a
 * phone, so the placeholders wrap where the selects will.
 */
function FilterSkeleton({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "skeleton-block h-10 flex-auto rounded-8 max-sm:basis-full md:flex-none",
        className,
      )}
    />
  );
}

/**
 * A shelf's panel of filters (`collectionToolbarClass`), waiting: the panel
 * itself, the 44px search and the selects after it, in the rows the page
 * puts them in.
 */
function ToolbarSkeleton({
  children,
  browser,
}: {
  children: ReactNode;
  /**
   * The lists' file browser: grid or list (40px), and the owner's two
   * actions (44px) at the row's end, sharing a phone's row in equal parts.
   */
  browser?: { actions: boolean };
}) {
  return (
    <div className={collectionToolbarClass}>
      <span className="skeleton-block h-11 min-w-0 rounded-9 lg:min-w-60 lg:flex-[1_1_260px]" />
      <div className={collectionFiltersClass}>{children}</div>
      {browser && (
        <div className="flex min-w-0 items-center gap-2 lg:ml-auto">
          <span className="skeleton-block h-10 w-19 flex-none rounded-8" />
          {browser.actions && (
            // "Nova pasta" (its icon alone on a phone) and "Nova lista".
            <span className="ml-auto flex gap-2">
              <span className="skeleton-block h-11 w-11 rounded-10 sm:w-34" />
              <span className="skeleton-block h-11 w-31 rounded-10" />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The lists workspace, waiting, in the order `ListsCollection` draws it: the
 * own and shared tabs, the panel with the search and its pickers (kind, then
 * visibility for the owner, then order), grid or list and the owner's "Nova
 * pasta" and "Nova lista", then the path ("Todas as listas") with the count,
 * then the cards. It drew a heading the collection does not have, then three
 * tabs above the controls, so the rows swapped places when the page arrived.
 */
export function ListsIndexSkeleton({ owner = false }: { owner?: boolean }) {
  return (
    <main
      className={cn(workspacePageClass, "lists-page lists-loading")}
      aria-busy="true"
    >
      {/* The owner's hero says "Suas listas"; anybody else's names its
          owner. */}
      {/* No action under the owner's title: "Nova lista" is in the
          toolbar, beside "Nova pasta". */}
      <WorkspaceHeroSkeleton stats={owner ? 3 : 2} named={!owner} />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        <section className="lists-collection grid gap-5.5" aria-hidden="true">
          <div className="grid gap-3.5">
            <TabBarSkeleton count={2} />
            <ToolbarSkeleton browser={{ actions: owner }}>
              {/* "Tipo: Todos", "Visibilidade: Todos", "Ordenar:
                  Atualizadas recentes". */}
              <FilterSkeleton className="w-36" />
              {owner && <FilterSkeleton className="w-44" />}
              <FilterSkeleton className="w-62" />
            </ToolbarSkeleton>
          </div>
          {/* The path and the count, at the path's 17px and 19px lines. */}
          <div className="flex items-center justify-between gap-6">
            <span className="flex h-[25.5px] items-center sm:h-[28.5px]">
              <span className="skeleton-block h-5.5 w-36 rounded-6" />
            </span>
            <span className="skeleton-block h-3 w-14 rounded-4" />
          </div>
          <ListCardsSkeleton />
        </section>
      </div>
    </main>
  );
}

/**
 * An awards shelf, waiting: the same page frame, with the collection's panel
 * (the search, then the order) and its heading over the cards.
 */
function AwardsShelfSkeleton({ owner }: { owner: boolean }) {
  return (
    <main className={cn(workspacePageClass, "lists-page")} aria-busy="true">
      {/* "Suas premiações" for the owner; anybody else's names its owner. */}
      <WorkspaceHeroSkeleton action={owner} named={!owner} />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        <section className="lists-collection grid gap-5.5" aria-hidden="true">
          <ToolbarSkeleton>
            {/* "Ordenar: Atualizadas recentes". */}
            <FilterSkeleton className="w-62" />
          </ToolbarSkeleton>
          {/* "Premiações" on its line (sectionTitleClass), and "1 no
              total", with the cards 14px under it, in the group the page
              draws (28px under the panel, 22px on a phone). */}
          <div className="grid gap-3.5 sm:mt-1.5">
            <div className={sectionRowClass}>
              <span className="flex h-[1.5em] items-center text-17 sm:text-18">
                <span className="skeleton-block h-4 w-28 rounded-6" />
              </span>
              <span className="skeleton-block h-3 w-16 rounded-4" />
            </div>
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
