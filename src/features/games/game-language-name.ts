import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A game's language in the reader's language: "Portuguese (Brazil)" reads
 * "Português (Brasil)" in pt-BR and "Portugués (Brasil)" in Spanish.
 *
 * IGDB names every language in English and gives each a locale with a
 * region even where it names none ("English" is `en-US`, "French" is
 * `fr-FR`). The region is named only where IGDB tells two variants apart,
 * which is where its English name carries one in brackets; Chinese is told
 * apart by script, which IGDB's locales (`zh-CN`, `zh-TW`) do not say.
 * The standard display keeps IGDB's shape ("Spanish (Mexico)", not
 * "Mexican Spanish"). A locale the runtime cannot name keeps IGDB's name.
 */
export function gameLanguageName(
  language: { name: string; locale: string | null },
  lang: UiLang,
) {
  const locale = language.locale?.replace(/_/g, "-") ?? null;
  const tag = /simplified/i.test(language.name)
    ? "zh-Hans"
    : /traditional/i.test(language.name)
      ? "zh-Hant"
      : language.name.includes("(")
        ? locale
        : (locale?.split("-")[0] ?? null);
  if (!tag) return language.name;
  try {
    const name = new Intl.DisplayNames([lang], {
      type: "language",
      languageDisplay: "standard",
    }).of(tag);
    if (!name || name.toLowerCase() === tag.toLowerCase()) return language.name;
    return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
  } catch {
    return language.name;
  }
}
