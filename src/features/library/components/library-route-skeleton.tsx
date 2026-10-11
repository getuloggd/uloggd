"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useOwnPageSkeleton } from "@/components/shared/skeleton-viewer";
import { LibrarySkeleton } from "./library-skeleton";

export function LibraryRouteSkeleton() {
  const params = useSearchParams();
  // The owner's library has the "who can see it" row in its hero.
  const owner = useOwnPageSkeleton(usePathname() ?? "");
  return (
    <LibrarySkeleton
      series={params.get("shelf") === "series"}
      copies={params.get("shelf") === "copies"}
      view={params.get("view") === "list" ? "list" : "grid"}
      owner={owner}
    />
  );
}
