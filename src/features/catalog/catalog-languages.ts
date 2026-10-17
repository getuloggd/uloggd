/**
 * Language tags, as the catalogue stores a game's supported languages
 * (`catalog.games.interface_locales`, `audio_locales`, `subtitle_locales`)
 * and as the search filters take them.
 *
 * IGDB names a language by locale ("pt-BR", "zh-TW", "ar"). A game is stored
 * under each of its locales and under the language alone, so "pt" finds a
 * game in Brazilian or European Portuguese and "pt-BR" only the first.
 */

/**
 * One tag in its stored form: the language in lower case and a region or
 * script in upper case ("pt-BR", "ar"). Null for anything else, so a link
 * cannot put arbitrary text into the query.
 */
export function languageTag(value: string): string | null {
  const match = /^([A-Za-z]{2,3})(?:[-_]([A-Za-z0-9]{2,4}))?$/.exec(
    value.trim(),
  );
  if (!match) return null;
  const language = match[1].toLowerCase();
  return match[2] ? `${language}-${match[2].toUpperCase()}` : language;
}

/** The tags a locale is stored under: itself and its language alone. */
export function languageTagsOf(locale: string): string[] {
  const tag = languageTag(locale);
  if (!tag) return [];
  const language = tag.split("-")[0];
  return tag === language ? [tag] : [tag, language];
}

/**
 * The languages the search offers, most asked for first: the language alone
 * where its variants matter little, and the variants people do pick between.
 * The interface names them in the reader's language (Intl.DisplayNames).
 * Any other tag still works in a link or through the API.
 */
export const CATALOG_LANGUAGE_OPTIONS = [
  "pt",
  "pt-BR",
  "pt-PT",
  "en",
  "es",
  "es-MX",
  "fr",
  "de",
  "it",
  "ja",
  "ko",
  "zh",
  "zh-CN",
  "zh-TW",
  "ru",
  "pl",
  "tr",
  "nl",
  "uk",
  "cs",
  "ar",
  "th",
  "sv",
  "hu",
  "da",
  "fi",
  "nb",
  "vi",
  "he",
] as const;
