export const THEME_STORAGE_KEY = "uloggd:theme";

/**
 * Where the removed "your colour" theme kept its derived palette.
 *
 * Only the boot script still names it, to clear it out of browsers that chose
 * that theme before it went away. It can go once those have all loaded a page
 * since.
 */
const LEGACY_CUSTOM_THEME_KEY = "uloggd:theme-custom";

export const themePreferences = [
  "auto",
  "light",
  "gray",
  "dark",
  "onyx",
] as const;

export type ThemePreference = (typeof themePreferences)[number];
/** What `data-theme` may actually be. */
export type ResolvedTheme = Exclude<ThemePreference, "auto">;

export function isThemePreference(value: unknown): value is ThemePreference {
  return themePreferences.includes(value as ThemePreference);
}

/** The palette a preference lands on. */
export function resolveTheme(
  preference: ThemePreference,
  prefersDark: boolean,
): ResolvedTheme {
  if (preference === "auto") return prefersDark ? "dark" : "light";
  return preference;
}

export const themeBootstrapScript = `(() => {
  const key = ${JSON.stringify(THEME_STORAGE_KEY)};
  const legacyKey = ${JSON.stringify(LEGACY_CUSTOM_THEME_KEY)};
  const valid = ${JSON.stringify(themePreferences)};
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const read = () => {
    try {
      const value = localStorage.getItem(key);
      if (valid.includes(value)) return value;
      // A theme that no longer exists (the old custom colour, or anything a
      // reader typed into devtools) becomes automatic, and is stored as such
      // so the settings screen agrees with what the page shows.
      if (value !== null) localStorage.setItem(key, 'auto');
    } catch {}
    return 'auto';
  };
  try { localStorage.removeItem(legacyKey); } catch {}
  const apply = (preference) => {
    const resolved = preference === 'auto'
      ? (media.matches ? 'dark' : 'light')
      : preference;
    root.dataset.themePreference = preference;
    root.dataset.theme = resolved;
    // One assignment, and colour-scheme rides inside it. Setting the property
    // and then replacing the attribute wipes the property, which is a flash of
    // the wrong scrollbars and form controls on every load. Replacing the
    // whole attribute also drops anything else written there before.
    root.setAttribute('style',
      'color-scheme:' + (resolved === 'light' ? 'light' : 'dark'));
  };
  apply(read());
})();`;
