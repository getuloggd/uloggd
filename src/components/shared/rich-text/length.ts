import { measureText, type DialectName } from "@/shared/text/markdown/dialects";

/**
 * Whether a change may stand: under the limit, or no longer than what was
 * there, so a text loaded over the limit can still be cut down.
 */
export function allowsLength(
  before: number,
  after: number,
  max: number | null | undefined,
) {
  return max == null || after <= max || after <= before;
}

/**
 * The longest start of `text` that fits `max` as the dialect counts it,
 * cut between whole characters: what a plain text field keeps of a paste
 * past the limit (`limitCommentInput`'s rule, for any dialect).
 */
export function fitText(dialect: DialectName, text: string, max: number) {
  if (measureText(dialect, text) <= max) return text;
  const characters = Array.from(text);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measureText(dialect, characters.slice(0, middle).join("")) <= max)
      low = middle;
    else high = middle - 1;
  }
  return characters.slice(0, low).join("");
}
