import { markdownPlainText } from "@/shared/text/markdown/plain-text";

/**
 * A run that can open bold, italic, code or a spoiler: asterisks, an
 * underscore that does not sit inside a word (`snake_case` opens nothing),
 * backticks, two bars.
 */
const MARKER = /\*+|(?<![\p{L}\p{N}])_+|`+|\|\|/gu;

/** The last marker that opens something and that nothing after it closes. */
function lastOpenMarker(text: string) {
  const runs = [...text.matchAll(MARKER)];
  for (let index = runs.length - 1; index >= 0; index--) {
    const run = runs[index];
    const after = text.slice(run.index + run[0].length);
    if (/^\S/.test(after) && !after.includes(run[0]))
      return { at: run.index, marker: run[0] };
  }
  return null;
}

/**
 * A comment's words as one line of plain text, for what cannot draw it: a
 * notification's title in the inbox and on a lock screen, a moderation
 * case's title. The comment dialect read as the thread draws it
 * (`markdownPlainText`), so `**x**` is its words, each spoiler an ellipsis
 * and a code block left out (docs/architecture/rich-text.md, section 6).
 * The console's evidence is drawn instead (`RichText` with `showSpoilers`),
 * since an ellipsis would hide covered words that can be what was reported.
 *
 * `cut` is the length the database cut the text to before it came here
 * (`left(body, 80)` for a notification). A bold, code or a spoiler that the
 * cut left open is read as its marker and its words, so the line ends
 * before the marker instead, with an ellipsis.
 */
export function commentPlainText(
  text: string | null | undefined,
  cut?: number,
) {
  const words = markdownPlainText(text, "comment");
  if (!text || cut === undefined || Array.from(text).length < cut) return words;
  const open = lastOpenMarker(text);
  if (!open || !words.includes(open.marker)) return words;
  const before = markdownPlainText(text.slice(0, open.at), "comment");
  return before ? `${before} …` : "";
}
