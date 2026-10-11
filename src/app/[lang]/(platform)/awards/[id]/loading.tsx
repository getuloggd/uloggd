"use client";

import { useParams } from "next/navigation";
import { contentKey } from "@/shared/utils/public-id";
import ShelfLoading from "@/app/[lang]/(platform)/lists/loading";
import { AwardDetailSkeleton } from "@/features/awards/components/award-skeleton";

/**
 * A username is a shelf; a public id is an edition. Each waits in its shape
 * (`AwardDetailSkeleton` says what an edition's draws). Coming from outside
 * /awards, the awards segment's boundary shows first, and it draws the same
 * edition for a public id, so the hand-over between the two cannot be seen.
 */
export default function Loading() {
  const { id } = useParams<{ id: string }>();
  if (!contentKey(id)) return <ShelfLoading />;
  return <AwardDetailSkeleton />;
}
