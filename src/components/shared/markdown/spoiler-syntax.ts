/**
 * What counts as an inline spoiler, for the renderer and for the editor's
 * highlight alike, so the editor never marks text the page will show in the
 * clear (or the other way round).
 *
 * Code spans and fences are shielded from every transform: `||x||` typed
 * inside backticks is code, not a spoiler. A spoiler is two pipes, anything
 * (line breaks included), two pipes.
 */
export const CODE_PATTERN = /```[\s\S]*?```|`[^`\n]+`/g;
export const SPOILER_PATTERN = /\|\|([\s\S]+?)\|\|/g;

/**
 * A spoiler's body as one `<spoiler>` per line. Markdown closes an inline
 * element where its block ends, and a block can end at any line break, not
 * only at a blank line: a line starting a list item, a quote, a heading or a
 * fence ends the paragraph above it, and a heading ends with its own line.
 * One `<spoiler>` across such a break covered what came before it and left
 * the rest in the clear (`||Plot:\n- Aerith dies||` drew the list item
 * uncovered). Wrapped line by line, every line of the spoiler
 * starts with `<spoiler>`, which opens no block. Blank lines and the spacers
 * the renderer adds (`<br />` alone between blank lines) stay outside: there
 * is nothing in them to cover.
 *
 * `group` names the spoiler the lines belong to (its place in the text), so
 * the renderer reveals all of them at once: the reader asked for one spoiler,
 * not for one line of it.
 */
export function wrapSpoiler(body: string, group?: number) {
  const open = group === undefined ? "<spoiler>" : `<spoiler group="${group}">`;
  // Every line ending Markdown knows, kept as it was written.
  return body
    .split(/(\r\n|\r|\n)/)
    .map((line) =>
      /^\s*$/.test(line) || /^\s*<br \/>\s*$/.test(line)
        ? line
        : `${open}${line}</spoiler>`,
    )
    .join("");
}

/** Where the spoilers are in a source text, as [from, to) offsets. */
export function spoilerRanges(text: string): Array<[number, number]> {
  // Code is masked rather than removed, so offsets stay the source's.
  const masked = text.replace(CODE_PATTERN, (code) =>
    "\u0000".repeat(code.length),
  );
  return [...masked.matchAll(SPOILER_PATTERN)].map((match) => [
    match.index,
    match.index + match[0].length,
  ]);
}
