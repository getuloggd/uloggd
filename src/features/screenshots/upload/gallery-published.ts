"use client";

import { useEffect, useRef } from "react";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";

/**
 * Said on `window` each time the upload queue publishes an item, wherever
 * the member is on the site: an open gallery of their own can show it
 * without a reload. The queue lives in this tab, so only this tab hears it.
 */
export const GALLERY_PUBLISHED_EVENT = "uloggd:gallery-published";

export type GalleryPublished = {
  id: string;
  kind: ScreenshotKind;
  game: { id: number; slug: string };
  /** The account it was published as. */
  viewer: string | null;
};

export function announceGalleryPublished(published: GalleryPublished) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<GalleryPublished>(GALLERY_PUBLISHED_EVENT, {
      detail: published,
    }),
  );
}

/**
 * Calls `onPublished` for every item the queue publishes while `listening`
 * (the gallery's owner on their own gallery). The latest function is used,
 * so an inline one does not subscribe again on every render.
 */
export function useGalleryPublished(
  listening: boolean,
  onPublished: (published: GalleryPublished) => void,
) {
  const handler = useRef(onPublished);
  useEffect(() => {
    handler.current = onPublished;
  });
  useEffect(() => {
    if (!listening) return;
    const heard = (event: Event) =>
      handler.current((event as CustomEvent<GalleryPublished>).detail);
    window.addEventListener(GALLERY_PUBLISHED_EVENT, heard);
    return () => window.removeEventListener(GALLERY_PUBLISHED_EVENT, heard);
  }, [listening]);
}
