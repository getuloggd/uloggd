"use client";

import { useParams } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import { ListsIndexSkeleton } from "@/app/[lang]/(platform)/lists/loading";
import { ListDetailSkeleton } from "@/features/lists/components/list-detail-skeleton";

export default function Loading() {
  const { id } = useParams<{ id: string }>();
  return contentKey(id) ? <ListDetailSkeleton /> : <ListsIndexSkeleton />;
}
