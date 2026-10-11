"use client";

import { useParams, usePathname } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import {
  useOwnPageSkeleton,
  useSignedInSkeleton,
} from "@/components/shared/skeleton-viewer";
import { ListsIndexSkeleton } from "@/app/[lang]/(platform)/lists/loading";
import { ListDetailSkeleton } from "@/features/lists/components/list-detail-skeleton";

export default function Loading() {
  const { id } = useParams<{ id: string }>();
  // A username is a shelf, the owner's with their own controls.
  const owner = useOwnPageSkeleton(usePathname() ?? "");
  // A signed-in reader gets their progress over the list and a report button.
  const signedIn = useSignedInSkeleton();
  return contentKey(id) ? (
    <ListDetailSkeleton signedIn={signedIn} />
  ) : (
    <ListsIndexSkeleton owner={owner} />
  );
}
