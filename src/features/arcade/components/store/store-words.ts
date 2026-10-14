import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** Where a game runs, as its listing declares it. */
export function arcadePlatformLabel(platform: string, lang: UiLang) {
  switch (platform) {
    case "desktop":
      return tri(lang, "Computador", "Computer", "Ordenador");
    case "mobile":
      return tri(lang, "Celular", "Phone", "Móvil");
    default:
      return platform;
  }
}

/** How a game wants the screen held. */
export function arcadeOrientationLabel(orientation: string, lang: UiLang) {
  switch (orientation) {
    case "landscape":
      return tri(lang, "Na horizontal", "Landscape", "En horizontal");
    case "portrait":
      return tri(lang, "Na vertical", "Portrait", "En vertical");
    default:
      return tri(
        lang,
        "Qualquer orientação",
        "Any orientation",
        "Cualquier orientación",
      );
  }
}

/**
 * The description in the reader's language, or the one the developer wrote
 * first. Plain text: line breaks are kept by the page, nothing else is read
 * as markup.
 */
export function arcadeDescription(
  description: Record<string, string> & { default_locale: string },
  lang: UiLang,
) {
  const own = description[lang];
  if (typeof own === "string" && own.trim()) return own;
  const fallback = description[description.default_locale];
  return typeof fallback === "string" ? fallback : "";
}

/** One page of the directory: the server draws the first, the client the rest. */
export const DIRECTORY_PAGE_SIZE = 24;

/** "Arcade", the product's name in every language. */
export const ARCADE_NAME = "Arcade";
