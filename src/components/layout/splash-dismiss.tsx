"use client";

import { useEffect } from "react";

/** The least time the splash stays, from the start of the page load. */
const MINIMUM_MS = 550;
/** How long its fade lasts (the duration on the screen in splash-screen.tsx). */
const FADE_MS = 300;

/**
 * Takes the splash screen away once the page has hydrated: React runs this
 * effect only then, which is when the page under it can be used.
 */
export function SplashDismiss() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.splash !== "show") return;
    let fade: number | undefined;
    const leave = window.setTimeout(
      () => {
        root.dataset.splash = "leaving";
        fade = window.setTimeout(() => {
          delete root.dataset.splash;
        }, FADE_MS);
      },
      Math.max(0, MINIMUM_MS - performance.now()),
    );
    return () => {
      window.clearTimeout(leave);
      window.clearTimeout(fade);
    };
  }, []);
  return null;
}
