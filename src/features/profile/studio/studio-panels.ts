/**
 * The two side panels of the desktop editor, open or folded to a slim rail.
 *
 * At 1024px the panels took two thirds of the window and the profile was
 * drawn at about a third of its size, so each can fold away. Until the owner
 * chooses, the palette is open from xl (1280px) up and folded below it, and
 * the properties are open from xl up and, below it, while something is
 * selected (with nothing selected they only hold the page's two settings).
 * Once the owner opens or folds a panel, that choice is kept on this device
 * and wins over the defaults.
 */

export type PanelSide = "insert" | "properties";

/** The owner's own choices, per panel; a missing one follows the default. */
export type PanelPrefs = Partial<Record<PanelSide, boolean>>;

export const PANELS_KEY = "uloggd:studio-panels";
/** Said in this tab when the choice changes; other tabs hear `storage`. */
const PANELS_EVENT = "uloggd:studio-panels";

export function parsePanelPrefs(raw: string | null): PanelPrefs {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return {};
    const prefs: PanelPrefs = {};
    for (const side of ["insert", "properties"] as const) {
      const chosen = (value as Record<string, unknown>)[side];
      if (typeof chosen === "boolean") prefs[side] = chosen;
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

/** Keeps the owner's choice for one panel; without storage it lasts the page. */
export function choosePanel(side: PanelSide, open: boolean) {
  const next = { ...parsePanelPrefs(readPanelPrefs()), [side]: open };
  try {
    window.localStorage.setItem(PANELS_KEY, JSON.stringify(next));
  } catch {
    memory = JSON.stringify(next);
  }
  window.dispatchEvent(new Event(PANELS_EVENT));
}
