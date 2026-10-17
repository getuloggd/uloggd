"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useOwnPageSkeleton } from "@/components/shared/skeleton-viewer";
import { LibrarySkeleton } from "./library-skeleton";

export function LibraryRouteSkeleton() {
  const params = useSearchParams();
  const pathname = usePathname() ?? "";
  // The owner's library has the "who can see it" row in its hero and a title
  // of one line. A bare /library is the viewer's own (it redirects there).
  const owner =
    useOwnPageSkeleton(pathname) || /^\/[^/]+\/library\/?$/.test(pathname);
  return (
    <LibrarySkeleton
      series={params.get("shelf") === "series"}
      copies={params.get("shelf") === "copies"}
      view={params.get("view") === "list" ? "list" : "grid"}
      owner={owner}
    />
  );
}
