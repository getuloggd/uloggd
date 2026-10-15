import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { arcadeOverridePlayHref } from "@/features/arcade/arcade-links";
import {
  readTestApp,
  requirePlayerPath,
  requirePlayerSession,
} from "@/features/arcade/components/player/player-page";
import { isReadAccessFailure } from "@/shared/api/api-client";

/**
 * The address check and the owner check of the development URL's player,
 * as the owner's test does them: here rather than in the page, because this
 * renders before the page's loading boundary, so an id outside the pattern,
 * or an app that is not the reader's, answers a real 404 before anything
 * streams (`arcade.md` 4.1 and 7). The session comes first, so a session
 * the proxy could not read is sent to sign in rather than told the app does
 * not exist.
 */
export default async function ArcadeOverridePlayLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  const path = arcadeOverridePlayHref(lang, id);
  requirePlayerPath("override", path);
  await requirePlayerSession(lang, path);
  // Any other failure is left to the launch, which refuses a non-owner too.
  const app = await readTestApp(id);
  if (!app.data && isReadAccessFailure(app.error)) notFound();
  return children;
}
