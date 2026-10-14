import type { ReactNode } from "react";
import { arcadePlayHref } from "@/features/arcade/arcade-links";
import { requirePlayerPath } from "@/features/arcade/components/player/player-page";

/**
 * Only the address check: here rather than in the page, because this
 * renders before the page's loading boundary, so a slug outside the pattern
 * answers a real 404 before anything streams.
 */
export default async function ArcadePlayLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string; slug: string }>;
}) {
  const { lang, slug } = await params;
  requirePlayerPath("live", arcadePlayHref(lang, slug));
  return children;
}
