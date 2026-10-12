/**
 * The canvas aids in the editor's bar, the snapping guides and the grid,
 * kept on this device the way the panels are (`studio-panels.ts`): until
 * the owner toggles one, the guides are on and the grid is off, and once
 * they do, that choice comes back on the next visit.
 */

export type CanvasAidChoices = { snapping: boolean; grid: boolean };

export const DEFAULT_CANVAS_AIDS: CanvasAidChoices = {
  snapping: true,
  grid: false,
};

export const AIDS_KEY = "uloggd:studio-aids";
/** Said in this tab when a choice changes; other tabs hear `storage`. */
const AIDS_EVENT = "uloggd:studio-aids";

/** The stored choices over the defaults; anything unreadable is the defaults. */
export function parseCanvasAids(raw: string | null): CanvasAidChoices {
  if (!raw) return DEFAULT_CANVAS_AIDS;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULT_CANVAS_AIDS;
    const record = value as Record<string, unknown>;
    return {
      snapping:
        typeof record.snapping === "boolean"
          ? record.snapping
          : DEFAULT_CANVAS_AIDS.snapping,
      grid:
        typeof record.grid === "boolean"
          ? record.grid
          : DEFAULT_CANVAS_AIDS.grid,
    };
  } catch {
    return DEFAULT_CANVAS_AIDS;
  }
}

/** Where the choice lives when the browser refuses storage, for this page. */
let memory: string | null = null;

/** The stored choices as written, for `useSyncExternalStore`. */
export function readCanvasAids(): string | null {
  try {
    return window.localStorage.getItem(AIDS_KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function subscribeCanvasAids(change: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === AIDS_KEY) change();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(AIDS_EVENT, change);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(AIDS_EVENT, change);
  };
}

/** Keeps the owner's choice for one aid; without storage it lasts the page. */
export function chooseCanvasAid(aid: keyof CanvasAidChoices, on: boolean) {
  const next = JSON.stringify({
    ...parseCanvasAids(readCanvasAids()),
    [aid]: on,
  });
  try {
    window.localStorage.setItem(AIDS_KEY, next);
  } catch {
    memory = next;
  }
  window.dispatchEvent(new Event(AIDS_EVENT));
}
