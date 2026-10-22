export const INTERFACE_PREFERENCES_KEY = "uloggd:interface-preferences";
export const INTERFACE_PREFERENCES_EVENT =
  "uloggd:interface-preferences-change";

export type InterfaceFont =
  "inter" | "system" | "source-sans" | "readable" | "serif";
export type ReadingSize = "standard" | "large" | "extra-large";

export type InterfacePreferences = {
  font: InterfaceFont;
  readingSize: ReadingSize;
  reduceMotion: boolean;
  /**
   * Whether a new mineral raises a notice in the corner.
   *
   * On by default: somebody has to see the thing once to know it exists and
   * decide they would rather not. Turning it off silences the notice only,
   * not the earning; the minerals keep coming either way.
   */
  mineralNotices: boolean;
};

export const DEFAULT_INTERFACE_PREFERENCES: InterfacePreferences = {
  font: "inter",
  readingSize: "standard",
  reduceMotion: false,
  mineralNotices: true,
};

export function normalizeInterfacePreferences(
  value: unknown,
): InterfacePreferences {
  const input =
    value && typeof value === "object"
      ? (value as Partial<InterfacePreferences> & { xpNotices?: unknown })
      : {};
  return {
    font:
      input.font === "system" ||
      input.font === "source-sans" ||
      input.font === "readable" ||
      input.font === "serif"
        ? input.font
        : "inter",
    readingSize:
      input.readingSize === "large" || input.readingSize === "extra-large"
        ? input.readingSize
        : "standard",
    reduceMotion: input.reduceMotion === true,
    // Absent means on, unlike the others, so an existing browser that has
    // never seen this setting does not silently lose the notice. Until the
    // levels left (2026-10-21) it was the XP card's, stored as `xpNotices`:
    // somebody who had silenced that card stays silenced, and the next save
    // keeps only the new name.
    mineralNotices: (input.mineralNotices ?? input.xpNotices) !== false,
  };
}

/**
 * The choice made in this tab when the browser refused to store it.
 *
 * With storage blocked (a private window on some browsers, a strict privacy
 * setting) the write used to throw inside the click handler, so the font or
 * the motion switch did nothing at all. The theme already survived this; now
 * these do too, for the rest of the visit.
 */
let unsaved: InterfacePreferences | null = null;

export function readInterfacePreferences(): InterfacePreferences {
  if (typeof window === "undefined") return DEFAULT_INTERFACE_PREFERENCES;
  if (unsaved) return unsaved;
  try {
    return normalizeInterfacePreferences(
      JSON.parse(
        window.localStorage.getItem(INTERFACE_PREFERENCES_KEY) ?? "{}",
      ),
    );
  } catch {
    return DEFAULT_INTERFACE_PREFERENCES;
  }
}

export function applyInterfacePreferences(preferences: InterfacePreferences) {
  const root = document.documentElement;
  root.dataset.interfaceFont = preferences.font;
  root.dataset.readingSize = preferences.readingSize;
  root.dataset.reduceMotion = String(preferences.reduceMotion);
}

export function saveInterfacePreferences(preferences: InterfacePreferences) {
  const normalized = normalizeInterfacePreferences(preferences);
  try {
    window.localStorage.setItem(
      INTERFACE_PREFERENCES_KEY,
      JSON.stringify(normalized),
    );
    unsaved = null;
  } catch {
    // Still applied, and remembered in memory for this visit.
    unsaved = normalized;
  }
  applyInterfacePreferences(normalized);
  window.dispatchEvent(new Event(INTERFACE_PREFERENCES_EVENT));
}

export const interfacePreferencesBootstrapScript = `(()=>{try{const k="${INTERFACE_PREFERENCES_KEY}",d=document.documentElement,p=JSON.parse(localStorage.getItem(k)||"{}"),f=["system","source-sans","readable","serif"].includes(p.font)?p.font:"inter";d.dataset.interfaceFont=f;d.dataset.readingSize=p.readingSize==="large"||p.readingSize==="extra-large"?p.readingSize:"standard";d.dataset.reduceMotion=String(p.reduceMotion===true)}catch{}})()`;
