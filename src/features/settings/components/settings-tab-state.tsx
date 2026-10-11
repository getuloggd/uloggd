"use client";

import { createContext, useContext, useEffect } from "react";

/**
 * How a settings panel tells the tab row that it holds unsaved edits.
 *
 * Panels stay mounted once opened, so switching tabs no longer throws a draft
 * away; the dot on the tab is what says where that draft is. Each panel is
 * wrapped in a provider for its own tab, so a card only says "dirty" and
 * never needs to know which tab it sits in.
 */
export const SettingsTabDirtyContext = createContext<
  ((dirty: boolean) => void) | null
>(null);

/** Call from a panel with whether it has edits that are not saved yet. */
export function useSettingsTabDirty(dirty: boolean) {
  const report = useContext(SettingsTabDirtyContext);
  useEffect(() => {
    report?.(dirty);
  }, [report, dirty]);
  // A panel that goes away takes its draft with it.
  useEffect(() => () => report?.(false), [report]);
}
