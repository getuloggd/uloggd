"use client";

import { useEffect, useState } from "react";

/** How often the clock reads the time while bytes go. */
const TICK_MS = 1_000;

/**
 * The time, read once a second while `running` (an item's bytes are going
 * out), and null otherwise.
 *
 * The browser sends no progress at all while no bytes move, so during a
 * stall nothing else would draw the upload again: its time left would stay
 * frozen on the last estimate. This clock is what lets the screen notice
 * (`transferQuiet`). It runs only while something is being sent, so a page
 * with nothing going keeps no timer.
 */
export function useUploadClock(running: boolean) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [running]);
  return running ? now : null;
}
