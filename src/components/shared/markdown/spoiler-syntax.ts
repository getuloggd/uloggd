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
 * A spoiler's body as one `<spoiler>` per paragraph. Markdown closes an
 * inline element at a paragraph's end, so a single `<spoiler>` across a
 * blank line covered the first paragraph and left the rest in the clear.
 * The blank-line spacers the renderer adds (`<br />` alone between blank
 * lines) stay outside: there is nothing in them to cover.
 */
export function wrapSpoiler(body: string) {
  return body
    .split(/(\n{2,})/)
    .map((part) =>
      /^\s*$/.test(part) || /^\s*<br \/>\s*$/.test(part)
        ? part
        : `<spoiler>${part}</spoiler>`,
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
