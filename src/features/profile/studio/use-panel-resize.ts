"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  PANEL_WIDTH,
  choosePanelWidth,
  clampPanelWidth,
  defaultPanelWidth,
  readDefaultPanelWidth,
  stepPanelWidth,
  subscribePanelBreakpoint,
  type PanelSide,
} from "./studio-panels";

/**
 * The handle on a side panel's canvas-facing edge. A drag follows the
 * pointer on the window (the pointer is captured, so leaving the handle
 * does not end it) and writes the width straight to the panel's custom
 * property while it lasts, as the site's sidebar handle does: React draws
 * the panels once, on the drop, when the width is stored. The keys step
 * the width (`stepPanelWidth`) and store at once; Enter and a double-click
 * forget it, back to the stylesheet's measure.
 *
 * With nothing stored, the width it announces and steps from is the one the
 * stylesheet draws at this window's breakpoint (`readDefaultPanelWidth`):
 * the properties are narrower below xl, and a first arrow from 304px must
 * not land where a step from 320 would.
 */
export function usePanelResize({
  side,
  width,
  label,
}: {
  side: PanelSide;
  /** The width the owner stored, or undefined for the stylesheet's. */
  width: number | undefined;
  /** The handle's accessible name. */
  label: string;
}) {
  const drawnDefault = useSyncExternalStore(
    subscribePanelBreakpoint,
    () => readDefaultPanelWidth(side),
    () => defaultPanelWidth(side, { wide: true }),
  );
  const now = width ?? drawnDefault;
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    panel: HTMLElement;
    /** The inline property as React left it, to put back on a cancel. */
    initial: string;
    width: number;
    /** Whether the pointer went anywhere: a plain press stores nothing. */
    moved: boolean;
  } | null>(null);

  const endDrag = useCallback(() => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    delete current.panel.dataset.resizing;
  }, []);

  // A drag that outlives the handle (the panel folded under it) must not
  // leave the window's cursor behind.
  useEffect(() => endDrag, [endDrag]);

  return {
    /** The width now, stored or drawn by default, for the handle and whoever says it. */
    width: now,
    handleProps: {
      role: "separator" as const,
      tabIndex: 0,
      "aria-orientation": "vertical" as const,
      "aria-label": label,
      "aria-valuemin": PANEL_WIDTH.min,
      "aria-valuemax": PANEL_WIDTH.max,
      "aria-valuenow": now,
      "aria-valuetext": `${now}px`,
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const panel = event.currentTarget.parentElement;
        if (!panel) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startWidth: panel.getBoundingClientRect().width,
          panel,
          initial: panel.style.getPropertyValue("--panel-width"),
          width: now,
          moved: false,
        };
        panel.dataset.resizing = "true";
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        const dx = event.clientX - current.startX;
        if (!dx && !current.moved) return;
        current.moved = true;
        // The palette's handle is on its right edge, the properties' on
        // their left: the same drag widens one and narrows the other.
        const next = clampPanelWidth(
          current.startWidth + (side === "insert" ? dx : -dx),
        );
        current.width = next;
        current.panel.style.setProperty("--panel-width", `${next}px`);
      },
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        event.currentTarget.releasePointerCapture(event.pointerId);
        // The inline value stays: it is the width being stored, and React
        // writes the same property from the prefs on the next draw (or
        // leaves it, when the drop landed on the width already stored). A
        // press that never moved (a click to focus the handle before the
        // keys) keeps the stylesheet's width rather than pinning it.
        endDrag();
        if (current.moved) choosePanelWidth(side, current.width);
      },
      onLostPointerCapture: () => {
        // Capture lost without a drop (the window lost focus): back to the
        // width the panel had.
        const current = drag.current;
        if (!current) return;
        if (current.initial)
          current.panel.style.setProperty("--panel-width", current.initial);
        else current.panel.style.removeProperty("--panel-width");
        endDrag();
      },
      onDoubleClick: () => choosePanelWidth(side, null),
      onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
        const next = stepPanelWidth(side, now, event);
        if (next === undefined) return;
        event.preventDefault();
        choosePanelWidth(side, next);
      },
    },
  };
}
