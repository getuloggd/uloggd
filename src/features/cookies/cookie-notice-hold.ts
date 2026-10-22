"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the cookie notice should wait, because something larger has the
 * visitor's attention: the welcome dialog a first visit opens with
 * (`features/auth/components/welcome-dialog.tsx`). The notice comes up as
 * the dialog closes rather than under its veil, or under its sheet on a
 * phone, where both want the bottom of the screen.
 *
 * Module state rather than an event: the dialog decides while the page
 * hydrates, before the notice has subscribed to anything, and an event sent
 * then would be lost.
 */
let held = false;
const listeners = new Set<() => void>();

export function holdCookieNotice(next: boolean) {
  if (held === next) return;
  held = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while the notice waits. The server has nothing to hold it. */
export function useCookieNoticeHeld() {
  return useSyncExternalStore(
    subscribe,
    () => held,
    () => false,
  );
}
