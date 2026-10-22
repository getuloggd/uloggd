/**
 * A term turned into an `ilike` pattern that finds it anywhere, as typed.
 *
 * The wildcards are ours, not the caller's: a `%` in the term would decide how
 * much of the index to walk, and a `_` would match a character nobody typed,
 * so both are escaped. So is the backslash, the escape character `ilike` reads
 * by default: left alone, it would turn the character after it into a literal
 * and vanish itself. Free of imports so the unit tests can hold it to the
 * rules `ilike` follows without a server around it.
 */
export function containsPattern(term: string) {
  return `%${term.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}
