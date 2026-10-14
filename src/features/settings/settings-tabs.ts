import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The settings sections, in the order the tab row shows them.
 *
 * Shared by the page (its title and the sign-in return address), the loading
 * skeleton (which section's shape to draw) and the shell (the row itself), so
 * the three can never disagree about which sections exist.
 *
 * Data is last, after Security, on purpose: it holds the buttons that cannot
 * be undone (clearing data, deleting the account), and they should not sit
 * next to the sections people open by habit. Arcade sits beside Conexões:
 * both are about what an outside service knows of the account. The consent
 * dialog sends players to "Configurações > Arcade", so it is a tab of its
 * own with that name.
 */
export const SETTINGS_TABS = [
  "general",
  "profile",
  "preferences",
  "privacy",
  "appearance",
  "connections",
  "arcade",
  "import",
  "security",
  "data",
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function parseSettingsTab(value: string | null | undefined) {
  return SETTINGS_TABS.includes(value as SettingsTab)
    ? (value as SettingsTab)
    : "general";
}

export function settingsTabLabel(tab: SettingsTab, lang: UiLang) {
  const t = uiText(lang);
  switch (tab) {
    case "general":
      return tri(lang, "Geral", "General", "General");
    case "profile":
      return t.profile;
    case "preferences":
      return t.preferences;
    case "privacy":
      return t.privacy;
    case "appearance":
      return tri(lang, "Aparência", "Appearance", "Apariencia");
    case "connections":
      return t.connections;
    case "arcade":
      return "Arcade";
    case "import":
      return tri(lang, "Importar", "Import", "Importar");
    case "security":
      return tri(lang, "Segurança", "Security", "Seguridad");
    case "data":
      return tri(lang, "Dados", "Data", "Datos");
  }
}

export function settingsTitle(lang: UiLang) {
  return tri(lang, "Configurações", "Settings", "Ajustes");
}

/**
 * What the browser tab reads for a section, before the site's own suffix:
 * "Segurança · Configurações". The root layout adds " · uloggd".
 */
export function settingsDocumentTitle(tab: SettingsTab, lang: UiLang) {
  return `${settingsTabLabel(tab, lang)} · ${settingsTitle(lang)}`;
}

/**
 * Where a signed-out visitor is sent, with the section they asked for kept
 * in the return address. It was always the General tab, so a link to
 * Security landed somewhere else after signing in.
 */
export function settingsSignInPath(
  lang: UiLang,
  tab: string | null | undefined,
) {
  const next = `/${lang}/settings?tab=${parseSettingsTab(tab)}`;
  return `/${lang}/login?next=${encodeURIComponent(next)}`;
}

/**
 * The code step for a session that still owes its second factor, coming back
 * to the same section once the code is in. The proxy sends a page load there
 * on its own; this is for a refusal that arrives while settings is open.
 */
export function settingsSecondFactorPath(
  lang: UiLang,
  tab: string | null | undefined,
) {
  const next = `/${lang}/settings?tab=${parseSettingsTab(tab)}`;
  return `/${lang}/auth/mfa?next=${encodeURIComponent(next)}`;
}
