// Words a title keeps lowercase unless they open it.
const MINOR = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "de",
  "do",
  "da",
  "e",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "vs",
  "with",
]);
const ROMAN = /^(?:i{1,3}|iv|v|vi{1,3}|ix|x|xi{1,3})$/;

/**
 * A readable name from a game's slug, for when the catalogue cannot name the
 * game any more: "super-mario-odyssey" reads "Super Mario Odyssey". Only a
 * last resort, since the slug has lost the real punctuation, but a person
 * should never be shown a URL fragment where a title belongs.
 */
export function slugTitle(slug: string | null | undefined) {
  const words = String(slug ?? "")
    .trim()
    // A trailing "--1" style suffix is a disambiguation, not part of the name.
    .replace(/--\d+$/, "")
    .split(/[-_\s]+/)
    .filter(Boolean);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ROMAN.test(lower) && index > 0) return lower.toUpperCase();
      if (index > 0 && MINOR.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}
