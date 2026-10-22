/**
 * SQL that turns folded text into a `like` pattern matching only itself: the
 * backslash, `%` and `_` escaped with the backslash `like` reads by default,
 * so a term a person typed never decides what else matches ("_" listing every
 * name, "a_b" finding "axb"). The caller adds its own wildcards around it.
 *
 * It wraps text the fold has already run on: escaping before the fold is not
 * enough, because `unaccent` makes "%" of the fullwidth "％", "_" of "＿" and
 * a backslash of "＼" and "∖", so an escaped term could fold back into a
 * wildcard. `replace` is immutable like the fold, so a pattern built from a
 * bound term is still a constant to the planner and the trigram index still
 * answers it. `folded` is SQL written here, never a value from a request.
 */
export const likeLiteral = (folded: string) =>
  String.raw`replace(replace(replace(${folded}, '\', '\\'), '%', '\%'), '_', '\_')`;
