/**
 * Text as a library search compares it: accents folded and case ignored, so
 * "pokemon" finds "Pokémon" the way the catalogue search already does.
 */
export function foldSearchText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}

/** The same text with only its letters and digits, for "spiderman". */
function compact(value: string) {
  return foldSearchText(value).replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Whether a game on a shelf answers what somebody typed, by title or genre.
 *
 * Folded, and also compared with spaces and punctuation taken out, because
 * "spiderman" and "Spider-Man" are the same game to whoever is looking for
 * it. An empty query matches everything.
 */
export function matchesLibraryQuery(
  game: { name: string; genres: readonly string[] },
  query: string,
) {
  const folded = foldSearchText(query).trim();
  if (!folded) return true;
  const squeezed = compact(query);
  return [game.name, ...game.genres].some((text) => {
    if (foldSearchText(text).includes(folded)) return true;
    return squeezed.length > 0 && compact(text).includes(squeezed);
  });
}
