/**
 * What counts as an inline spoiler, for the renderer and for the editor's
 * highlight alike, so the editor never marks text the page will show in the
 * clear (or the other way round).
 *
 * Code spans and fences are shielded from every transform: `||x||` typed
 * inside backticks is code, not a spoiler. A code span is read as Markdown
 * reads one: a run of backticks, not escaped, closed by the next run of the
 * same length, across line breaks but not across a blank line. Read on one
 * line only, a span that opened before a spoiler and closed inside it was
 * not code here but was code on the page, which drew the spoiler's tags and
 * words in it, in the clear. A spoiler is two pipes, anything (line breaks
 * included), two pipes.
 */
export const CODE_PATTERN =
  /```[\s\S]*?```|(?<!`|(?:^|[^\\])(?:\\\\)*\\)(`+)(?!`)(?:(?!\n[^\S\n]*\n)[\s\S])*?(?<!`)\1(?!`)/g;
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
      // A code span over several lines goes on one: Markdown reads its line
      // breaks as spaces, so it reads the same, and the tags each line gets
      // stay out of it. Only a fence starts with three backticks.
      if (!piece.startsWith("```"))
        return piece
          .split(/\r\n|\r|\n/)
          .map((line, number) =>
            number === 0
              ? line
              : line
                  .slice(quotePrefix(line, quotes).length)
                  .replace(/^[ \t]+/, ""),
          )
          .join(" ");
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

// The author's HTML a covered line can hold: the phrasing the two sanitize
// schemas let through (and the tags the renderer writes for mentions, spoiler
// images, game cards and language blocks), which the HTML parser keeps inside
// an inline element as long as it closes there. `a` is left out: a link
// opened inside another link closes the outer one, and the mark with it, and
// from here a Markdown link around the pipes cannot be seen. A Markdown link
// inside a spoiler is a link as before.
const INLINE_HTML = new Set([
  "abbr",
  "b",
  "br",
  "cite",
  "code",
  "del",
  "em",
  "en",
  "es",
  "game-card",
  "game-grid",
  "i",
  "img",
  "input",
  "ins",
  "kbd",
  "mark",
  "mention",
  "picture",
  "pt",
  "q",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "small",
  "source",
  "span",
  "spoilerimg",
  "strike",
  "strong",
  "sub",
  "sup",
  "tt",
  "u",
  "var",
]);
const VOID_HTML = new Set(["br", "img", "input", "source"]);
// A tag as Markdown reads raw HTML: a name, attributes with their values
// quoted or not, and an optional slash; and where a tag could start. Neither
// after a backslash that escapes the `<` (one not itself escaped): `\<em>`
// is text. A comment (`<!--`) or a `<?...?>` opens nothing the parser could
// end the mark with, and the page drops it as before.
const HTML_TAG =
  /(?<!(?:^|[^\\])(?:\\\\)*\\)<(\/?)([A-Za-z][A-Za-z0-9-]*)(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>/g;
const HTML_START = /(?<!(?:^|[^\\])(?:\\\\)*\\)<(?=[A-Za-z/])/g;
// `<https://...>` and `<nome@exemplo.com>` are links, not HTML.
const AUTOLINK =
  /<(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*)>/y;

/**
 * One covered line with every piece of HTML it cannot hold written as text.
 * The parser ends an inline element at the first tag that opens a block (a
 * `<div>`, a `<p>`, a `<details>`), a table cell or a list item, and at a
 * closing tag for something opened before the spoiler: the rest of the line
 * was drawn after the mark, in the clear. Kept as `&lt;`, such a tag reads
 * as it was typed, under the mark. Inline tags stay HTML only when they close
 * on the same line; a `<` that starts no HTML reads the same either way.
 */
function inlineHtmlOnly(line: string) {
  const kept = new Set<number>();
  const open: Array<{ name: string; at: number }> = [];
  for (const tag of line.matchAll(HTML_TAG)) {
    const name = tag[2].toLowerCase();
    if (!INLINE_HTML.has(name)) continue;
    if (VOID_HTML.has(name)) {
      if (!tag[1]) kept.add(tag.index);
    } else if (!tag[1]) open.push({ name, at: tag.index });
    else if (open.at(-1)?.name === name) {
      kept.add(open.pop()!.at);
      kept.add(tag.index);
    }
  }
  return line.replace(HTML_START, (lt, at: number) => {
    AUTOLINK.lastIndex = at;
    return kept.has(at) || AUTOLINK.test(line) ? lt : "&lt;";
  });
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
 * placeholders stand for. The author's HTML on each line is checked while
 * the code is still set aside (`inlineHtmlOnly`), so code keeps its `<`.
 */
export function wrapSpoiler(
  body: string,
  group?: number,
  { quotes = 0, code = [] }: { quotes?: number; code?: readonly string[] } = {},
) {
  const open = group === undefined ? "<spoiler>" : `<spoiler group="${group}">`;
  const held = body
    .split(/(\r\n|\r|\n)/)
    .map((line, index) => (index % 2 ? line : inlineHtmlOnly(line)))
    .join("");
  // Every line ending Markdown knows, kept as it was written.
  return codeLines(held, code, quotes)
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

type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

// The two tags `wrapSpoiler` writes around a covered line, each a raw node of
// its own once Markdown has read the text.
const OPEN_TAG = /^<spoiler group="(\d+)">$/;
const CLOSE_TAG = "</spoiler>";
const TAGS_IN_TEXT = /(<spoiler group="\d+">|<\/spoiler>)/;
// What a mark may hold whole. Anything else on a covered line (a table cell
// the line runs across, a link inside a link) is entered, and what it holds
// is covered inside it.
const PHRASING = new Set([...INLINE_HTML, "a"]);

// A tag in reading order: a raw node, or one that a piece of code took in as
// text (`code`), placed as a raw node only if the code gives it back.
type Tag = { node: HastNode; open: boolean; code?: HastNode };

/** A code element's text, when text is all it holds. */
function codeText(node: HastNode) {
  return node.tagName === "code" &&
    node.children?.every((child) => child.type === "text")
    ? node.children.map((child) => child.value).join("")
    : "";
}

/** Every tag under `parent`, raw or in code, in reading order. */
function readTags(parent: HastNode, tags: Tag[] = []) {
  for (const child of parent.children ?? []) {
    const raw = child.type === "raw" ? (child.value ?? "") : "";
    if (OPEN_TAG.test(raw) || raw === CLOSE_TAG)
      tags.push({ node: child, open: raw !== CLOSE_TAG });
    codeText(child)
      .split(TAGS_IN_TEXT)
      .forEach((value, at) => {
        if (at % 2)
          tags.push({
            node: { type: "raw", value },
            open: value !== CLOSE_TAG,
            code: child,
          });
      });
    readTags(child, tags);
  }
  return tags;
}

/**
 * Which tag closes which: a line's own two raw tags first, then the tags
 * code took in, only where a line lacks one. The shield reads code as
 * Markdown does where it can, but a block indented by four spaces or fenced
 * with tildes, or backticks that pair otherwise once a list item breaks the
 * paragraph, are code to the renderer and not to the shield: a line's tags
 * landed in the code, drawn as text with the spoiler's words beside them.
 * So a tag in code pairs with the raw one next to it that lacks its partner,
 * or with the next tag in the same code (a whole line in one block or span),
 * outside any line that already has both. Code that only shows a tag
 * (`</spoiler>` written as an example) keeps it.
 */
function pairTags(tags: Tag[]) {
  const pairs: Array<[Tag, Tag]> = [];
  const paired = new Set<Tag>();
  const pair = (open: Tag, close: Tag) => {
    pairs.push([open, close]);
    paired.add(open).add(close);
  };
  const raw = tags.filter((tag) => !tag.code);
  raw.forEach((tag, index) => {
    const next = raw[index + 1];
    if (tag.open && next && !next.open) pair(tag, next);
  });
  let inside = false;
  tags.forEach((tag, index) => {
    if (!tag.code && paired.has(tag)) {
      inside = tag.open;
      return;
    }
    const next = tags[index + 1];
    if (inside || !tag.open || !next || next.open || paired.has(next)) return;
    if (!tag.code !== !next.code || (tag.code && tag.code === next.code))
      pair(tag, next);
  });
  return pairs;
}

/**
 * The tags code gives back (`given`, in the order of its text, with a gap for
 * each it keeps), put where they stood: a code block keeps them inside it
 * (each of its lines holds both), a code span is cut at them, since it cannot
 * hold a mark that closes outside it.
 */
function giveBack(
  parent: HastNode,
  given: Map<HastNode, Array<Tag | undefined>>,
) {
  const children = parent.children ?? [];
  for (let index = 0; index < children.length; index++) {
    const child = children[index];
    const tags = given.get(child);
    if (!tags) {
      giveBack(child, given);
      continue;
    }
    const pieces: HastNode[] = [];
    let text = "";
    codeText(child)
      .split(TAGS_IN_TEXT)
      .forEach((value, at) => {
        const tag = at % 2 ? tags[(at - 1) / 2] : undefined;
        if (!tag) {
          text += value;
          return;
        }
        if (text) pieces.push({ type: "text", value: text });
        pieces.push(tag.node);
        text = "";
      });
    if (text) pieces.push({ type: "text", value: text });
    if (parent.tagName === "pre") {
      child.children = pieces;
      continue;
    }
    const spans = pieces.map((piece) =>
      piece.type === "raw" ? piece : { ...child, children: [piece] },
    );
    children.splice(index, 1, ...spans);
    index += spans.length - 1;
  }
}

/**
 * The renderer's half of `wrapSpoiler`, run before the HTML is parsed: each
 * covered line's two tags become one mark around what lies between them,
 * cut where Markdown put the two at different depths. Emphasis, a link or a
 * table cell that crosses a `||` (`*a ||b* c||`) took one tag and not the
 * other, and the parser closed the mark where the emphasis ended: " c" was
 * drawn in the clear. Cut, each piece is covered where it stands, in the
 * same group, so one reveal still shows them all.
 *
 * A link inside a link the author opened as HTML is the other way the parser
 * closes a mark early (it closes the outer link, and everything open inside
 * it): such a link keeps its mark inside it instead.
 */
export function rehypeSpoilerMarks() {
  return (tree: unknown) => {
    const root = tree as HastNode;
    const tags = readTags(root);
    const pairs = pairTags(tags);
    if (!pairs.length) return;
    const used = new Set(pairs.flat());
    const given = new Map<HastNode, Array<Tag | undefined>>();
    for (const tag of tags)
      if (tag.code)
        given.set(tag.code, [
          ...(given.get(tag.code) ?? []),
          used.has(tag) ? tag : undefined,
        ]);
    for (const [code, kept] of given)
      if (!kept.some(Boolean)) given.delete(code);
    giveBack(root, given);
    // Each node's place in reading order, and the last place its content
    // reaches.
    const place = new Map<HastNode, [number, number]>();
    const nested = new Set<HastNode>();
    let count = 0;
    let anchors = 0;
    const number = (node: HastNode) => {
      const start = count++;
      const raw = node.type === "raw" ? (node.value ?? "") : "";
      const opened = raw.match(/<a\b[^>]*>/gi)?.length ?? 0;
      const closed = raw.match(/<\/a\s*>/gi)?.length ?? 0;
      anchors = Math.max(0, anchors + opened - closed);
      if (node.tagName === "a" && anchors > 0) nested.add(node);
      node.children?.forEach(number);
      place.set(node, [start, count - 1]);
    };
    number(root);
    const lines = pairs
      .map(([open, close]) => ({
        from: place.get(open.node)?.[0] ?? -1,
        to: place.get(close.node)?.[0] ?? -1,
        group: OPEN_TAG.exec(open.node.value ?? "")?.[1] ?? "",
      }))
      .sort((one, other) => one.from - other.from);
    const marks = new Set([...used].map((tag) => tag.node));
    const lineOf = (node: HastNode) => {
      const [start, end] = place.get(node) ?? [-1, -1];
      return lines.find(({ from, to }) => from < start && end < to);
    };
    const cover = (parent: HastNode) => {
      const children: HastNode[] = [];
      let run: { line: (typeof lines)[number]; nodes: HastNode[] } | undefined;
      const flush = () => {
        if (!run) return;
        // Only the line breaks between table cells: nothing to cover.
        if (
          run.nodes.some((node) => node.type !== "text" || node.value?.trim())
        )
          children.push({
            type: "element",
            tagName: "spoiler",
            properties: { group: run.line.group },
            children: run.nodes,
          });
        else children.push(...run.nodes);
        run = undefined;
      };
      for (const child of parent.children ?? []) {
        if (marks.has(child)) {
          flush();
          continue;
        }
        const whole =
          child.type !== "element" ||
          (PHRASING.has(child.tagName ?? "") && !nested.has(child));
        const line = whole ? lineOf(child) : undefined;
        if (line) {
          if (run?.line !== line) flush();
          (run ??= { line, nodes: [] }).nodes.push(child);
          continue;
        }
        flush();
        if (child.children) cover(child);
        children.push(child);
      }
      flush();
      parent.children = children;
    };
    cover(root);
  };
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
