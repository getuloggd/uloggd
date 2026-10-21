import {
  restoreCode,
  shieldCode,
  SPOILER_PATTERN,
} from "@/components/shared/markdown/spoiler-syntax";

/** A run of a review's words on a card: in the clear, or a spoiler to cover. */
export type ExcerptPart = { text: string; spoiler: boolean };

/** About two lines of a card's note at its widest, and then some. */
const EXCERPT_LENGTH = 220;

// Whole lines that say nothing on a card: a rule, a table's line of dashes.
// Neither can hold `||` or a tag, so leaving them out cannot change which
// words a spoiler covers. A directive's fence (`:::warning`) is not dropped
// whole: its line can carry the pipes of a spoiler, and only its name goes
// (`plainLine`).
const DROPPED_LINE =
  /^\s*(?:(?:[-*_]\s*){3,}|\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?)$/;

/**
 * What a line starts with in Markdown, and is not words: quotes, alerts,
 * headings, list marks, a directive's fence and its name. None of them holds
 * a `|` or a `<`, so the spoilers are paired as the page pairs them.
 */
function plainLine(line: string) {
  return line
    .replace(/^\s{0,3}(?:>\s?)+/, "")
    .replace(/^\s*\[!(?:note|tip|important|warning|caution)\]\s*/i, "")
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
    .replace(/^\s*:{3,}[\w-]*/, "");
}

/**
 * Every `<spoiler>` the author typed, as the reaches of text it covers. The
 * page keeps the tag (the review's sanitize schema allows it) and draws what
 * is inside covered; an HTML parser nests a tag it does not know, closes it
 * at its matching `</spoiler>` and, unclosed, at the end of its block. Here
 * an opening tag reaches its matching close, or the end of the text when
 * there is none, so the card covers at least what the page covers and never
 * less: a tag in any case, with attributes, written `<spoiler/>` (which HTML
 * reads as an opening tag), or never finished with a `>`. `<spoilerimg>` is
 * a picture, not this.
 */
const SPOILER_TAG = /<(\/?)spoiler\b[^>]*>?/gi;

function spoilerTagRanges(text: string) {
  const ranges: Array<[number, number]> = [];
  let depth = 0;
  let start = 0;
  for (const tag of text.matchAll(SPOILER_TAG)) {
    if (!tag[1]) {
      if (depth++ === 0) start = tag.index;
    } else if (depth > 0 && --depth === 0)
      ranges.push([start, tag.index + tag[0].length]);
  }
  if (depth > 0) ranges.push([start, text.length]);
  return ranges;
}

/**
 * One run's words without their Markdown: what the page draws, as text. The
 * run's code is still set aside while the marks go, so a `*` or a `|` typed
 * in code stays; then a block of code goes (a card cannot quote one) and a
 * span is put back as its words.
 */
function plainRun(run: string, code: readonly string[]) {
  const words = run
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!game:[\w-]+\([^)\n]*\)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<https?:[^>\s]*>/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\*+|~~/g, "")
    // An underscore that opens or closes emphasis, not one inside a name.
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")
    .replace(/\|/g, " ");
  return restoreCode(
    words,
    code.map((piece) =>
      piece.startsWith("```") ? " " : piece.replace(/^(`+)([\s\S]*)\1$/, "$2"),
    ),
  ).replace(/\s+/g, " ");
}

// What each letter of the text is: words in the clear, words of a spoiler,
// or the pipes that open and close one, which are not words.
const CLEAR = 0;
const COVERED = 1;
const PIPES = 2;

/**
 * The first words of a review, for a card: its Markdown read as the page
 * reads it (`MarkdownContent`) and given back as text, in runs, so the words
 * of a spoiler stay apart for the card to cover (`SpoilerMark`). A spoiler
 * is what the page covers: every `||...||`, paired on the text as the page
 * pairs them (code set aside first, `spoiler-syntax.ts`, so pipes typed in
 * code are not a spoiler, and nothing with a `|` taken away before the
 * pairing), and everything inside a `<spoiler>` the author typed
 * (`spoilerTagRanges`). Pictures, embeds and addresses are left out, a link
 * keeps its words. Cut at a space past `length` letters, with an ellipsis, so
 * a long review is not sent whole into a two-line note. Empty when the review
 * has no words of its own (a rating, a picture).
 */
export function reviewExcerpt(
  markdown: string | null | undefined,
  length = EXCERPT_LENGTH,
): ExcerptPart[] {
  if (!markdown?.trim()) return [];
  const { shielded, code } = shieldCode(markdown);
  const text = shielded
    .split(/\r\n|\r|\n/)
    .filter((line) => !DROPPED_LINE.test(line))
    .map(plainLine)
    .join("\n");

  const kind = new Uint8Array(text.length);
  for (const match of text.matchAll(SPOILER_PATTERN)) {
    const end = match.index + match[0].length;
    kind.fill(COVERED, match.index, end);
    kind.fill(PIPES, match.index, match.index + 2);
    kind.fill(PIPES, end - 2, end);
  }
  for (const [start, end] of spoilerTagRanges(text))
    for (let at = start; at < end; at++)
      if (kind[at] === CLEAR) kind[at] = COVERED;

  // The runs, split wherever the kind changes; a spoiler's pipes end a run
  // and are dropped.
  const runs: ExcerptPart[] = [];
  let from = 0;
  for (let at = 0; at <= text.length; at++) {
    if (at < text.length && kind[at] === kind[from]) continue;
    if (kind[from] !== PIPES)
      runs.push({
        text: text.slice(from, at),
        spoiler: kind[from] === COVERED,
      });
    from = at;
  }

  const parts: ExcerptPart[] = [];
  for (const run of runs) {
    const words = plainRun(run.text, code);
    if (run.spoiler ? !words.trim() : !words) continue;
    const last = parts.at(-1);
    if (last && last.spoiler === run.spoiler)
      last.text = (last.text + words).replace(/\s+/g, " ");
    else
      parts.push({
        text: run.spoiler ? words.trim() : words,
        spoiler: run.spoiler,
      });
  }
  if (parts[0] && !parts[0].spoiler) parts[0].text = parts[0].text.trimStart();
  const end = parts.at(-1);
  if (end && !end.spoiler) end.text = end.text.trimEnd();
  const kept = parts.filter((part) => part.text);

  // The cut, at the last space before the length, inside whichever run it
  // falls in: a spoiler cut short is still covered.
  let used = 0;
  for (const [index, part] of kept.entries()) {
    if (used + part.text.length <= length) {
      used += part.text.length;
      continue;
    }
    const room = length - used;
    const space = part.text.lastIndexOf(" ", room);
    const cut = part.text.slice(0, space > 0 ? space : room).trimEnd();
    const head = kept.slice(0, index);
    if (cut) head.push({ text: cut, spoiler: part.spoiler });
    const tail = head.at(-1);
    if (tail && !tail.spoiler) tail.text = tail.text.trimEnd() + "…";
    else head.push({ text: "…", spoiler: false });
    return head;
  }
  return kept;
}

/**
 * A review's words as one line of plain text, for what cannot cover a
 * spoiler: its page's description, its share card and its structured data.
 * The Markdown read as words, each spoiler left out with an ellipsis in its
 * place. Empty when no letter or digit is left (a review that is all
 * spoiler), so the caller's own sentence takes its place rather than a lone
 * ellipsis. The page used to put the raw Markdown, `||spoilers||` and all,
 * into all three.
 */
export function reviewPlainText(
  markdown: string | null | undefined,
  length = Number.POSITIVE_INFINITY,
) {
  const text = reviewExcerpt(markdown, length)
    .map((part) => (part.spoiler ? "…" : part.text))
    .join("")
    .replace(/…(?:\s*…)+/g, "…")
    .replace(/\s+/g, " ")
    .trim();
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}
