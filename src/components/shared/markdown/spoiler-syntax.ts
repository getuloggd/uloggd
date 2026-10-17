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

// While shielded, `\u0000n\u0000` stands for the text's n-th piece of code.
const CODE_PLACEHOLDER = /\u0000(\d+)\u0000/g;

/** The text with its code set aside, so no transform reaches into it. */
export function shieldCode(text: string) {
  const code: string[] = [];
  const shielded = text.replace(CODE_PATTERN, (match) => {
    code.push(match);
    return `\u0000${code.length - 1}\u0000`;
  });
  return { shielded, code };
}

/** The shielded code put back where it was. */
export function restoreCode(text: string, code: readonly string[]) {
  return text.replace(CODE_PLACEHOLDER, (_, index: string) =>
    String(code[Number(index)] ?? ""),
  );
}

// A quote marker as Markdown reads one: up to three spaces, `>`, and the
// one space that belongs to the marker.
const QUOTE_MARKER = /^ {0,3}>[ \t]?/;

/** The quote markers a line starts with, `depth` of them at most. */
function quotePrefix(line: string, depth = Infinity) {
  let prefix = "";
  for (let level = 0; level < depth; level++) {
    const marker = QUOTE_MARKER.exec(line.slice(prefix.length));
    if (!marker) break;
    prefix += marker[0];
  }
  return prefix;
}

/** What comes before `offset` on its line. */
function lineBefore(text: string, offset: number) {
  const start =
    Math.max(
      text.lastIndexOf("\n", offset - 1),
      text.lastIndexOf("\r", offset - 1),
    ) + 1;
  return text.slice(start, offset);
}

/** One line of code as an inline code span that keeps it as written. */
function codeSpan(text: string) {
  const longest = Math.max(
    0,
    ...Array.from(text.matchAll(/`+/g), ([run]) => run.length),
  );
  const ticks = "`".repeat(longest + 1);
  // Markdown strips one space from each side of a span padded on both, so
  // a line that starts or ends with a backtick or a space comes out intact.
  return `${ticks} ${text} ${ticks}`;
}

/**
 * Code over several lines inside a spoiler, as one line of inline code per
 * line. Put back whole, a fence's lines after the first started with no
 * mark: its closing backticks, with the `</spoiler>` after them, opened a
 * code block that never closed and drew the rest of the text in it, the
 * spoiler's last words included. As code spans, the lines are covered like
 * any other and the reveal still reads as code. Blank lines at the edges and
 * a fence's language carry nothing to read and are left out.
 */
function codeLines(body: string, code: readonly string[], quotes: number) {
  return body.replace(
    CODE_PLACEHOLDER,
    (placeholder, index: string, offset: number) => {
      const piece = code[Number(index)];
      if (piece === undefined || !/[\r\n]/.test(piece)) return placeholder;
      const before = lineBefore(body, offset);
      const lines = piece
        .slice(3, -3)
        .split(/\r\n|\r|\n/)
        .map((line, number) => {
          // Inside a quote, the code's own lines carry the quote's markers.
          const prefix = number === 0 ? "" : quotePrefix(line, quotes);
          return { prefix, text: line.slice(prefix.length) };
        });
      // Backticks that open their line are a fence, and the rest of that
      // line names its language.
      if (!before.slice(quotePrefix(before, quotes).length).trim())
        lines.shift();
      while (lines.length && !lines[0].text.trim()) lines.shift();
      while (lines.length && !lines[lines.length - 1].text.trim()) lines.pop();
      return lines
        .map(({ prefix, text }, number) =>
          // The first line goes where the backticks were, after what came
          // before them on that line.
          number === 0
            ? codeSpan(text)
            : `${prefix}${text.trim() ? codeSpan(text) : ""}`,
        )
        .join("\n");
    },
  );
}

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
 *
 * `quotes` is how deep in quotes the spoiler opens. That many markers on its
 * other lines are the quote going on, not words of the spoiler: they stay
 * before the tag, or the reveal would show a `>` and the line would fall out
 * of the quote. Deeper markers stay inside, as text, so a spoiler opens no
 * quote of its own. `code` is the shielded code (`shieldCode`) the body's
 * placeholders stand for.
 */
export function wrapSpoiler(
  body: string,
  group?: number,
  { quotes = 0, code = [] }: { quotes?: number; code?: readonly string[] } = {},
) {
  const open = group === undefined ? "<spoiler>" : `<spoiler group="${group}">`;
  // Every line ending Markdown knows, kept as it was written.
  return codeLines(body, code, quotes)
    .split(/(\r\n|\r|\n)/)
    .map((line, index) => {
      // The first line's markers are before the `||`, outside the body.
      const prefix = index === 0 ? "" : quotePrefix(line, quotes);
      const text = line.slice(prefix.length);
      return /^\s*$/.test(text) || /^\s*<br \/>\s*$/.test(text)
        ? line
        : `${prefix}${open}${text}</spoiler>`;
    })
    .join("");
}

/**
 * Every `||...||` of a shielded text covered (`wrapSpoiler`), numbered in
 * order so the lines of one spoiler share a group.
 */
export function coverSpoilers(text: string, code: readonly string[] = []) {
  let group = 0;
  return text.replace(SPOILER_PATTERN, (_, body: string, offset: number) => {
    const quotes =
      quotePrefix(lineBefore(text, offset)).match(/>/g)?.length ?? 0;
    return wrapSpoiler(body, group++, { quotes, code });
  });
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
