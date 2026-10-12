/**
 * The two side panels of the desktop editor, open or folded to a slim rail,
 * and how wide each one is.
 *
 * At 1024px the panels took two thirds of the window and the profile was
 * drawn at about a third of its size, so each can fold away. Until the owner
 * chooses, the palette is open from xl (1280px) up and folded below it, and
 * the properties are open from xl up and, below it, while something is
 * selected (with nothing selected they only hold the page's two settings).
 * Once the owner opens or folds a panel, that choice is kept on this device
 * and wins over the defaults.
 *
 * A panel's width is kept the same way, beside the open choice, from a drag
 * of the handle on its canvas-facing edge or the keys on that handle. Until
 * the owner drags, the width is the stylesheet's (`PANEL_WIDTH_CLASS`, from
 * `DEFAULT_PANEL_REM`), so a device that never resized keeps today's
 * measures. A stored width is drawn as the `--panel-width` custom property
 * on the panel, which the width classes read with the stylesheet's measure
 * as the fallback.
 */

import type { CSSProperties } from "react";

export type PanelSide = "insert" | "properties";

/** The owner's own choices, per panel; a missing one follows the default. */
export type PanelPrefs = Partial<Record<PanelSide, boolean>> & {
  /** Widths in px, only the panels the owner resized. */
  widths?: Partial<Record<PanelSide, number>>;
};

export const PANELS_KEY = "uloggd:studio-panels";
/** Said in this tab when the choice changes; other tabs hear `storage`. */
const PANELS_EVENT = "uloggd:studio-panels";

/** How narrow and how wide a panel may be dragged, in px. */
export const PANEL_WIDTH = { min: 240, max: 560 } as const;

/**
 * The width a panel has until the owner resizes it, in rem, below xl and
 * from it (1280px): the palette is 17rem everywhere, the properties 19rem
 * below xl and 20rem from it. The one place these measures are written:
 * `PANEL_WIDTH_CLASS` spells them for the stylesheet (a unit test holds the
 * two together), and the handle announces, steps from and resets to the same
 * number (`defaultPanelWidth`), so what it says is what is drawn.
 */
export const DEFAULT_PANEL_REM: Record<
  PanelSide,
  { base: number; wide: number }
> = {
  insert: { base: 17, wide: 17 },
  properties: { base: 19, wide: 20 },
};

/** Tailwind's xl, the breakpoint `wide` in `DEFAULT_PANEL_REM` starts at. */
export const PANEL_WIDE_QUERY = "(min-width: 80rem)";

/**
 * A panel's default width in px, as drawn: the rem measure for the window
 * (`wide` from xl) at the root's font size, which the reading size setting
 * raises (16px is the browser's default).
 */
export function defaultPanelWidth(
  side: PanelSide,
  { wide, rootPx = 16 }: { wide: boolean; rootPx?: number },
) {
  const rem = DEFAULT_PANEL_REM[side][wide ? "wide" : "base"];
  return Math.round(rem * rootPx);
}

/**
 * The width classes of an open panel, reading `--panel-width` with the
 * stylesheet's measure as the fallback, so the same markup draws both a
 * device that never resized and one with a stored width. `auto` is the
 * first paint, before the script knows the window: folded below xl (`w-12`
 * beside it) and open from it. Literal strings, because Tailwind only
 * generates the classes it can see; the numbers are `DEFAULT_PANEL_REM`'s.
 */
export const PANEL_WIDTH_CLASS: Record<
  PanelSide,
  { open: string; auto: string }
> = {
  insert: {
    open: "w-[var(--panel-width,17rem)]",
    auto: "xl:w-[var(--panel-width,17rem)]",
  },
  properties: {
    open: "w-[var(--panel-width,19rem)] xl:w-[var(--panel-width,20rem)]",
    auto: "xl:w-[var(--panel-width,20rem)]",
  },
};

/** The default width of a panel as this window draws it, for the handle. */
export function readDefaultPanelWidth(side: PanelSide) {
  const rootPx = Number.parseFloat(
    window.getComputedStyle(document.documentElement).fontSize,
  );
  return defaultPanelWidth(side, {
    wide: window.matchMedia(PANEL_WIDE_QUERY).matches,
    rootPx: Number.isFinite(rootPx) && rootPx > 0 ? rootPx : 16,
  });
}

/** Crossing xl changes the default width; the handle listens for it. */
export function subscribePanelBreakpoint(change: () => void) {
  const query = window.matchMedia(PANEL_WIDE_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/** A width kept inside the handle's range, whole pixels. */
export function clampPanelWidth(width: number) {
  return Math.round(
    Math.min(PANEL_WIDTH.max, Math.max(PANEL_WIDTH.min, width)),
  );
}

export function parsePanelPrefs(raw: string | null): PanelPrefs {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return {};
    const record = value as Record<string, unknown>;
    const prefs: PanelPrefs = {};
    for (const side of ["insert", "properties"] as const) {
      const chosen = record[side];
      if (typeof chosen === "boolean") prefs[side] = chosen;
    }
    const widths = record.widths;
    if (widths && typeof widths === "object") {
      for (const side of ["insert", "properties"] as const) {
        const width = (widths as Record<string, unknown>)[side];
        // A width outside the range is from another build's limits, or
        // hand-written: the stylesheet's default is safer than clamping it.
        if (
          typeof width === "number" &&
          Number.isFinite(width) &&
          width >= PANEL_WIDTH.min &&
          width <= PANEL_WIDTH.max
        )
          (prefs.widths ??= {})[side] = Math.round(width);
      }
    }
    return prefs;
  } catch {
    return {};
  }
}

/** Whether a panel is open, from the owner's choice or the defaults. */
export function panelOpen(
  side: PanelSide,
  {
    prefs,
    wide,
    selected,
  }: {
    prefs: PanelPrefs;
    /** The window is xl (1280px) or wider. */
    wide: boolean;
    /** A block or a section is selected. */
    selected: boolean;
  },
) {
  const chosen = prefs[side];
  if (chosen !== undefined) return chosen;
  if (wide) return true;
  return side === "properties" && selected;
}

/** The width the owner stored for a panel, or undefined for the stylesheet's. */
export function panelWidth(side: PanelSide, prefs: PanelPrefs) {
  return prefs.widths?.[side];
}

/**
 * The inline style that carries a stored width to the panel's width classes;
 * nothing when there is none, so the stylesheet's measure applies.
 */
export function panelWidthStyle(width: number | undefined) {
  return width === undefined
    ? undefined
    : ({ "--panel-width": `${width}px` } as CSSProperties);
}

/** Arrow keys move the handle 16px; with Shift, 64px. */
export const PANEL_STEP = { key: 16, shift: 64 } as const;

/**
 * What a key on the focused handle does: a new width, `null` for "back to
 * the default" (Enter), or undefined for a key the handle does not take.
 * The arrows move the handle, not the number: the palette's handle is on
 * its right edge, so Right widens it; the properties' handle is on its left
 * edge, so Right narrows them. Home and End go to the narrowest and widest.
 */
export function stepPanelWidth(
  side: PanelSide,
  current: number,
  key: { key: string; shiftKey?: boolean },
): number | null | undefined {
  const step = key.shiftKey ? PANEL_STEP.shift : PANEL_STEP.key;
  const toward = side === "insert" ? 1 : -1;
  switch (key.key) {
    case "ArrowRight":
      return clampPanelWidth(current + step * toward);
    case "ArrowLeft":
      return clampPanelWidth(current - step * toward);
    case "ArrowUp":
      return clampPanelWidth(current + step);
    case "ArrowDown":
      return clampPanelWidth(current - step);
    case "Home":
      return PANEL_WIDTH.min;
    case "End":
      return PANEL_WIDTH.max;
    case "Enter":
      return null;
    default:
      return undefined;
  }
}

/**
 * Where the choice lives when the browser refuses storage (a private window
 * with storage blocked), so folding a panel still works for this page.
 */
let memory: string | null = null;

/** The stored choices as written, for `useSyncExternalStore`. */
export function readPanelPrefs(): string | null {
  try {
    return window.localStorage.getItem(PANELS_KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function subscribePanelPrefs(change: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === PANELS_KEY) change();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(PANELS_EVENT, change);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(PANELS_EVENT, change);
  };
}

function writePanelPrefs(next: PanelPrefs) {
  try {
    window.localStorage.setItem(PANELS_KEY, JSON.stringify(next));
  } catch {
    memory = JSON.stringify(next);
  }
  window.dispatchEvent(new Event(PANELS_EVENT));
}

/** Keeps the owner's choice for one panel; without storage it lasts the page. */
export function choosePanel(side: PanelSide, open: boolean) {
  writePanelPrefs({ ...parsePanelPrefs(readPanelPrefs()), [side]: open });
}

/**
 * Keeps the width the owner dragged or stepped a panel to; `null` forgets it
 * (the handle's reset), so the stylesheet's measure is back.
 */
export function choosePanelWidth(side: PanelSide, width: number | null) {
  writePanelPrefs(
    withPanelWidth(parsePanelPrefs(readPanelPrefs()), side, width),
  );
}

/** The prefs with one width set or forgotten; pure, for the tests. */
export function withPanelWidth(
  prefs: PanelPrefs,
  side: PanelSide,
  width: number | null,
): PanelPrefs {
  const widths = { ...prefs.widths };
  if (width === null) delete widths[side];
  else widths[side] = clampPanelWidth(width);
  const next: PanelPrefs = { ...prefs };
  if (Object.keys(widths).length) next.widths = widths;
  else delete next.widths;
  return next;
}
