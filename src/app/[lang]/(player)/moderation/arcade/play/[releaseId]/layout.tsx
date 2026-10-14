import type { ReactNode } from "react";
import { arcadeReviewHref } from "@/features/arcade/arcade-links";
import { requirePlayerPath } from "@/features/arcade/components/player/player-page";

/**
 * Only the address check: here rather than in the page, because this
 * renders before the page's loading boundary, so an id outside the pattern
 * answers a real 404 before anything streams.
 */
export default async function ArcadeReviewPlayLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string; releaseId: string }>;
}) {
  const { lang, releaseId } = await params;
  requirePlayerPath("review", arcadeReviewHref(lang, releaseId));
  return children;
}
