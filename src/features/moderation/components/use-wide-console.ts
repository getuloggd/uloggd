"use client";

import { useSyncExternalStore } from "react";

/** `lg`: where the case sits beside the list rather than over it. */
const WIDE = "(min-width: 64rem)";

function subscribe(listener: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * Whether the console has room for the case beside the list. The server
 * draws the wide layout (the case in its pane, which CSS hides on a phone),
 * and a phone moves it into its sheet once it knows.
 */
export function useWideConsole() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}
