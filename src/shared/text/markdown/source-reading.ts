import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified, type Processor } from "unified";
import { findEmoji } from "@/shared/text/emoji-match";
import { remarkBlockDirectives } from "./block-directives";
import { markOffset, remarkDisable } from "./compact-syntax";
import { DIALECTS, dialectHas, type DialectName } from "./dialects";
import { mentionPattern } from "./mentions";
import { CODE_PATTERN, SPOILER_PATTERN, wrapSpoiler } from "./spoiler-syntax";

/**
 * The compact field's live formatting (docs/architecture/rich-text.md,
 * section 3, "Compact field", the owner's decision of 2026-10-24): the field
 * holds the Markdown as typed, every marker in it, and this reads the text
 * as the page will, so the field draws what the page draws, on the very
 * characters that ask for it.
 *
 * Pure code with no DOM: the editor turns the answer into decorations
 * (`extensions/source-formatting.ts`), and the tests read it in Node, beside
 * the page's own reading of the same texts (`source-reading-parity`).
 *
 * The reading is the dialect's own:
 *
 * - a compact dialect (comment, caption, bio, thought) is read as
 *   `compact.ts` reads it, with the dialect's constructs switched off. The
 *   renderer writes the author's `<` as `&lt;` so it is never HTML; here
 *   the HTML construct is switched off instead, which reads the same and
 *   keeps the offsets the text's own;
 * - a dialect drawn by a full renderer (the journal note) is read as
 *   `pipeline.ts` reads it: GitHub Flavored Markdown and the block
 *   directives, and what the review renderer's sanitizer keeps (no table;
 *   the author's `<strong>` and `<em>`);
 * - spoilers are found as the renderers find them (`coverSpoilers`, outside
 *   the code the shield knows), and read as the page reads them: the page
 *   parses the text with each spoiler's bars turned into its tags and every
 *   line of it after the first starting with the tag (`wrapSpoiler`), so no
 *   such line starts a list item, a quote, a heading, a fence or a table.
 *   The text is parsed with a punctuation character in each tag's place,
 *   and the offsets mapped back to the text's;
 * - mentions are found as the renderers find them: in a compact text in
 *   the parsed words (`&#64;ana` is one, `x\@ana` is not), in a note in the
 *   text with its code set aside (`processContent`).
 *
 * Every offset is a UTF-16 index into the text, end exclusive.
 */

/** How a run of characters looks. */
export type InlineLook =
  /** Syntax the page does not show: `**`, `_`, `||`, `#`, `>`, `- `... */
  | "marker"
  | "strong"
  | "emphasis"
  | "strike"
  /** Inline code: its opening backticks, its text, its closing ones. */
  | "codeOpen"
  | "code"
  | "codeClose"
  /** A spoiler: its opening `||`, what it covers, its closing `||`. */
  | "spoilerOpen"
  | "spoiler"
  | "spoilerClose"
  | "mention"
  /** A link's words (or an image's description, or a bare address). */
  | "link"
  /** A link's address, in its parentheses. */
  | "url";

/** How a whole line looks. */
export type LineLook =
  /** A code block's line; its first and last lines round its corners. */
  | "code"
  | "codeStart"
  | "codeEnd"
  | "heading"
  | "quote"
  | "table"
  | "tableHead";

export type InlineMark = { from: number; to: number; look: InlineLook };

/** What the shortcuts wrap with (`**`, `*`, `~~`, a backtick, `||`). */
export type SpanFormat = "strong" | "emphasis" | "strike" | "code" | "spoiler";

/** A formatted run: its whole range and the range inside its markers. */
export type FormatSpan = {
  format: SpanFormat;
  from: number;
  to: number;
  innerFrom: number;
  innerTo: number;
};

/** A list item, for Enter to continue the list. */
export type ListItemReading = {
  from: number;
  to: number;
  /** What is before the marker on its line (indent, a quote's `>`). */
  prefix: string;
  /** The marker as typed: `-`, `*`, `+`, `3.`, `1)`. */
  bullet: string;
  /** Where the item's words start, after the marker and its box. */
  contentFrom: number;
  /** A checklist item (`- [ ]`). */
  task: boolean;
};

/** A code block's line of code, where the code's own text starts. */
export type CodeLine = { from: number; text: string };

export type CodeBlockReading = {
  from: number;
  to: number;
  /** The fence's language, when it names one. */
  language: string | null;
  /** The code, line by line, where each line's code stands in the text. */
  lines: Array<CodeLine | null>;
  /** The line (index) that closes the fence, when one does. */
  closingLine: number | null;
};

export type EmojiReading = { from: number; to: number; src: string };

export type SourceReading = {
  text: string;
  /** Where each line starts. */
  lineStarts: number[];
  marks: InlineMark[];
  /** The looks of whole lines, by line index. */
  lines: Map<number, Set<LineLook>>;
  spans: FormatSpan[];
  /** Where code is (inline and blocks): no mention, no emoji there. */
  code: Array<[number, number]>;
  codeBlocks: CodeBlockReading[];
  listItems: ListItemReading[];
  emoji: EmojiReading[];
};

type MdNode = {
  type: string;
  value?: string;
  lang?: string | null;
  checked?: boolean | null;
  identifier?: string;
  data?: { directiveLabel?: boolean };
  children?: MdNode[];
  position?: { start?: { offset?: number }; end?: { offset?: number } };
};

/** Whether the page draws `||spoilers||` for this dialect. */
export function readsSpoilers(dialect: DialectName) {
  return (
    DIALECTS[dialect].renderer !== "compact" || dialectHas(dialect, "spoiler")
  );
}

/** Which format a shortcut may write in this dialect, as the page reads. */
export function writesFormat(dialect: DialectName, format: SpanFormat) {
  const disabled = DIALECTS[dialect].disabledConstructs as readonly string[];
  const full = DIALECTS[dialect].renderer !== "compact";
  switch (format) {
    case "strong":
    case "emphasis":
      return !disabled.includes("attention");
    case "strike":
      return full && DIALECTS[dialect].gfm;
    case "code":
      return !disabled.includes("codeText");
    case "spoiler":
      return readsSpoilers(dialect);
  }
}

/**
 * The author's HTML the note's page draws (the tags the review renderer's
 * sanitizer keeps, `reviewSanitizeSchema`): a pair of these tags gives what
 * it holds the look its Markdown would. Named here rather than read from the
 * schema, which would bring the sanitizer into the field's chunk; a test
 * holds the three lists to the schema.
 */
export const NOTE_HTML_INLINE: Readonly<Record<string, InlineLook>> = {
  a: "link",
  code: "code",
  del: "strike",
  em: "emphasis",
  mention: "mention",
  spoiler: "spoiler",
  strong: "strong",
};
/** The note's block tags that give their lines a look. */
export const NOTE_HTML_LINES: Readonly<Record<string, LineLook>> = {
  blockquote: "quote",
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  pre: "code",
};
/**
 * The note's tags that draw no words of their own a look could go on
 * (structure, a rule, a picture): their tags are dimmed, as every tag is.
 */
export const NOTE_HTML_PLAIN: readonly string[] = [
  "br",
  "hr",
  "img",
  "li",
  "ol",
  "p",
  "spoilerimg",
  "ul",
];

const readers = new Map<string, Processor>();

/**
 * The parser for a dialect's source: remark-parse with the dialect's syntax
 * and nothing that transforms the tree, so every node keeps its offsets.
 */
export function sourceReader(dialect: DialectName) {
  const full = DIALECTS[dialect].renderer !== "compact";
  const key = full ? "full" : dialect;
  let reader = readers.get(key);
  if (!reader) {
    reader = (full
      ? unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkBlockDirectives as never)
      : unified()
          .use(remarkParse)
          .use(remarkDisable, DIALECTS[dialect].disabledConstructs)
    ).freeze() as unknown as Processor;
    readers.set(key, reader);
  }
  return reader;
}

/** A punctuation character the text does not hold, after `after`. */
function unusedPunctuation(text: string, after = "") {
  for (let code = 0x2e18; ; code++) {
    const character = String.fromCharCode(code);
    if (
      /\p{P}/u.test(character) &&
      character !== after &&
      !text.includes(character)
    )
      return character;
  }
}

// A list item's marker, and a checklist's box after it.
const BULLET = /^(?:[*+-]|\d{1,9}[.)])/;
const TASK_BOX = /^[ \t]+(\[[ xX]\])/;
// A backslash escape, and a character reference (`&amp;`, `&#35;`).
const ESCAPE = /\\[!-/:-@[-`{-~]/g;
const ESCAPABLE = /^[!-/:-@[-`{-~]$/;
const REFERENCE =
  /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/g;
const REFERENCE_AT = new RegExp(REFERENCE.source, "y");
// An HTML tag, in a note (the page reads HTML there), and a tag's name; and
// what the page's HTML parser drops whole, closed or running to the end of
// its node: a comment, a declaration (`<!DOCTYPE>`), a CDATA section and a
// processing instruction (`<?php`).
const HTML_TAG =
  /<\/?[A-Za-z][^<>]*>|<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![A-Za-z][^>]*(?:>|$)|<\?[^>]*(?:>|$)/g;
const TAG_NAME = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)/;
// A pipe that ends a table cell: one not escaped.
const CELL_PIPE = /(?<!\\)\|/g;
// A quote marker as the spoiler cover reads one (`spoiler-syntax.ts`).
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

/**
 * Where the page writes the author's `<` on a covered line as text, its own
 * cover (`wrapSpoiler`) asked: what the HTML parser would end the spoiler at
 * (a block's tag, one closing what opened before it, one not closed on the
 * line). A spoiler picture written `<spoilerimg ... />` is made a pair
 * before (`processContent`), so it is kept.
 */
function textedTags(line: string) {
  const plain = line.replace(/<spoilerimg\b[^>]*?\s*\/>/gi, (picture) =>
    " ".repeat(picture.length),
  );
  if (!plain.includes("<")) return [];
  const wrapped = wrapSpoiler(plain);
  const inner = wrapped.slice(
    wrapped.indexOf(">") + 1,
    wrapped.lastIndexOf("</spoiler>"),
  );
  const found: number[] = [];
  for (let at = 0, out = 0; at < plain.length; at++, out++)
    if (plain[at] === "<" && inner.startsWith("&lt;", out)) {
      found.push(at);
      out += 3;
    }
  return found;
}

/** Whether the character at `at` follows a backslash that escapes it. */
function escapedAt(text: string, at: number) {
  let backslashes = 0;
  while (text[at - 1 - backslashes] === "\\") backslashes++;
  return backslashes % 2 === 1;
}

/** A node's words, its children's included. */
const wordsOf = (node: MdNode): string =>
  node.value ?? (node.children ?? []).map(wordsOf).join("");

const references = new Map<string, string>();

/** A character reference as Markdown reads it (`&#64;` is `@`). */
function decodeReference(raw: string, reader: Processor) {
  let value = references.get(raw);
  if (value === undefined) {
    value = wordsOf(reader.parse(raw) as unknown as MdNode);
    references.set(raw, value);
  }
  return value;
}

/**
 * Where each character of a text node's words stands in its source: the
 * words lose the backslash of an escape and read a reference as its
 * character, so `@ana\_bob` holds the name `ana_bob`.
 */
function wordOffsets(
  slice: string,
  words: string,
  from: number,
  reader: Processor,
) {
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (let index = 0; index < words.length;) {
    if (at >= slice.length) {
      starts[index] = ends[index] = from + slice.length;
      index++;
      continue;
    }
    if (
      slice[at] === "\\" &&
      ESCAPABLE.test(slice[at + 1] ?? "") &&
      slice[at + 1] === words[index]
    ) {
      starts[index] = from + at;
      ends[index] = from + at + 2;
      at += 2;
      index++;
      continue;
    }
    if (slice[at] === "&") {
      REFERENCE_AT.lastIndex = at;
      const reference = REFERENCE_AT.exec(slice)?.[0];
      const decoded = reference ? decodeReference(reference, reader) : "";
      if (
        reference &&
        decoded !== reference &&
        words.startsWith(decoded, index)
      ) {
        for (let unit = 0; unit < decoded.length; unit++) {
          starts[index + unit] = from + at;
          ends[index + unit] = from + at + reference.length;
        }
        at += reference.length;
        index += decoded.length;
        continue;
      }
    }
    if (slice[at] === words[index]) {
      starts[index] = from + at;
      ends[index] = from + at + 1;
      index++;
    }
    // Anything else is the source's alone: a quote's `>`, an indent.
    at++;
  }
  return { starts, ends };
}

/** Reads a text as the dialect's page does (see the module comment). */
export function readSource(text: string, dialect: DialectName): SourceReading {
  const lineStarts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1))
    lineStarts.push(at + 1);
  const lineOf = (offset: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const lineEnd = (line: number) =>
    line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : text.length;
  const lineText = (line: number) =>
    text.slice(lineStarts[line], lineEnd(line));
  // The line a node ends on: its last character's.
  const lastLine = (from: number, to: number) => lineOf(Math.max(from, to - 1));

  const marks: InlineMark[] = [];
  const lines = new Map<number, Set<LineLook>>();
  const spans: FormatSpan[] = [];
  const code: Array<[number, number]> = [];
  const codeBlocks: CodeBlockReading[] = [];
  const listItems: ListItemReading[] = [];
  const tables: Array<[number, number]> = [];
  // Each text node where the parsed text has it: its start there, its
  // source there, and its words.
  const textRuns: Array<[number, string, string]> = [];

  const mark = (from: number, to: number, look: InlineLook) => {
    if (to > from) marks.push({ from, to, look });
  };
  const lineLook = (from: number, to: number, look: LineLook) => {
    for (let line = from; line <= to; line++) {
      const looks = lines.get(line) ?? new Set<LineLook>();
      looks.add(look);
      lines.set(line, looks);
    }
  };

  const { renderer } = DIALECTS[dialect];
  const full = renderer !== "compact";
  const shift = markOffset(text);
  const reader = sourceReader(dialect);
  const parse = (source: string) => reader.parse(source) as unknown as MdNode;

  // The spoilers, as the page finds them (`coverSpoilers`): pairs of bars
  // outside the code the shield's pattern knows. Bars in a fence of tildes
  // are a spoiler on the page (how the full editor covers a code block), and
  // so they are here.
  const spoilers: Array<[number, number]> = [];
  const shielded = text.replace(CODE_PATTERN, (piece) =>
    "\u0000".repeat(piece.length),
  );
  if (readsSpoilers(dialect))
    for (const match of shielded.matchAll(SPOILER_PATTERN))
      spoilers.push([match.index, match.index + match[0].length]);

  // The text the page parses differs from the text where a spoiler is
  // (`coverSpoilers`), and is parsed as the page has it, offsets mapped
  // back: its bars are the spoiler's tags (punctuation, as the tags' `<` and
  // `>` are, and no table's pipe), or nothing beside a blank line; each line
  // after its first starts with the tag, after the quote markers the
  // spoiler opened in, so it starts no list item, quote, heading, fence or
  // table; and in a note the author's HTML a covered line cannot hold is
  // text (`inlineHtmlOnly`). Two punctuation characters the text does not
  // hold stand for the bars and for the rest.
  const bar = spoilers.length ? unusedPunctuation(text) : "";
  const tag = spoilers.length ? unusedPunctuation(text, bar) : "";
  const covered: number[] = [];
  const swapped = new Map<number, string>();
  /** A covered line's words: the band, and the HTML the page leaves text. */
  const cover = (from: number, to: number) => {
    mark(from, to, "spoiler");
    if (full)
      for (const at of textedTags(shielded.slice(from, to)))
        swapped.set(from + at, tag);
  };
  for (const [from, to] of spoilers) {
    const innerFrom = from + 2;
    const innerTo = to - 2;
    mark(from, innerFrom, "spoilerOpen");
    mark(innerTo, to, "spoilerClose");
    spans.push({ format: "spoiler", from, to, innerFrom, innerTo });
    const lineBefore = shielded.slice(lineStarts[lineOf(from)], from);
    const quotes = quotePrefix(lineBefore).match(/>/g)?.length ?? 0;
    let line = lineOf(innerFrom);
    const firstEnd = Math.min(lineEnd(line), innerTo);
    const opens = Boolean(text.slice(innerFrom, firstEnd).trim());
    if (opens) cover(innerFrom, firstEnd);
    let closes = opens && lineOf(innerTo) === lineOf(innerFrom);
    for (
      line++;
      line < lineStarts.length && lineStarts[line] <= innerTo;
      line++
    ) {
      const begin = lineStarts[line];
      const words = text.slice(begin, Math.min(lineEnd(line), innerTo));
      const prefix = quotePrefix(words, quotes).length;
      closes = Boolean(words.slice(prefix).trim());
      if (!closes) continue;
      covered.push(begin + prefix);
      cover(begin + prefix, begin + words.length);
    }
    for (const [at, kept] of [
      [from, opens],
      [innerTo, closes],
    ] as const) {
      swapped.set(at, kept ? bar : " ");
      swapped.set(at + 1, kept ? bar : " ");
    }
  }

  let tree: MdNode;
  let parsed = text;
  if (spoilers.length) {
    let next = covered.length ? 0 : -1;
    parsed = "";
    for (let at = 0; at < text.length; at++) {
      if (next !== -1 && covered[next] === at) {
        parsed += tag;
        next = next + 1 < covered.length ? next + 1 : -1;
      }
      parsed += swapped.get(at) ?? text[at];
    }
    tree = parse(parsed);
  } else tree = parse(text);
  /** An offset in the parsed text as one in the text. */
  const toText = (offset: number) => {
    let low = 0;
    let high = covered.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (covered[middle] + middle < offset) low = middle + 1;
      else high = middle;
    }
    return offset - low;
  };
  /** Code as the text has it: the bars back, the tags gone. */
  const codeIn = (value: string) =>
    spoilers.length ? value.replaceAll(bar, "|").replaceAll(tag, "") : value;
  const parsedStart = (node: MdNode) =>
    (node.position?.start?.offset ?? 0) + shift;
  const parsedEnd = (node: MdNode) => (node.position?.end?.offset ?? 0) + shift;
  const start = (node: MdNode) => toText(parsedStart(node));
  const end = (node: MdNode) => toText(parsedEnd(node));

  /** Markers around the children, the children in `look`. */
  function wrapped(node: MdNode, look: InlineLook, format?: SpanFormat) {
    const from = start(node);
    const to = end(node);
    const first = node.children?.[0];
    const last = node.children?.at(-1);
    if (!first || !last) {
      mark(from, to, "marker");
      return;
    }
    const innerFrom = start(first);
    const innerTo = end(last);
    mark(from, innerFrom, "marker");
    mark(innerTo, to, "marker");
    mark(innerFrom, innerTo, look);
    if (format) spans.push({ format, from, to, innerFrom, innerTo });
  }

  /** `[words]` then what follows (an address, a reference): a link. */
  function bracketed(node: MdNode, look: InlineLook) {
    const from = start(node);
    const to = end(node);
    const first = node.children?.[0];
    const last = node.children?.at(-1);
    const open = text[from] === "!" ? from + 2 : from + 1;
    const bracket = text.indexOf("]", open);
    const close =
      first && last ? end(last) : bracket === -1 || bracket > to ? to : bracket;
    mark(from, open, "marker");
    mark(open, close, look);
    tail(close, to);
  }

  /** `](address "title")` or `][reference]`: markers, the address dimmed. */
  function tail(from: number, to: number) {
    if (text.startsWith("](", from) && text[to - 1] === ")") {
      mark(from, from + 2, "marker");
      mark(from + 2, to - 1, "url");
      mark(to - 1, to, "marker");
    } else mark(from, to, "marker");
  }

  /**
   * The note's HTML among a node's children: each tag dimmed, and what a
   * pair of the tags its page keeps holds drawn as their Markdown would be.
   */
  function html(children: MdNode[], parentEnd: number) {
    const open: Array<{ name: string; from: number; to: number }> = [];
    for (const child of children) {
      if (child.type !== "html") continue;
      // Read where it was parsed: a `<` the page leaves text is no tag.
      const at = parsedStart(child);
      for (const found of parsed
        .slice(at, parsedEnd(child))
        .matchAll(HTML_TAG)) {
        const from = toText(at + found.index);
        const to = toText(at + found.index + found[0].length);
        mark(from, to, "marker");
        const [, closing, rawName] = TAG_NAME.exec(found[0]) ?? [];
        const name = rawName?.toLowerCase() ?? "";
        if (renderer !== "review") continue;
        if (!(name in NOTE_HTML_INLINE) && !(name in NOTE_HTML_LINES)) continue;
        // `<spoiler/>` opens a spoiler: HTML reads the slash of an element
        // that is not void as nothing.
        if (!closing) {
          open.push({ name, from, to });
          continue;
        }
        const index = open.findLastIndex((each) => each.name === name);
        if (index === -1) continue;
        const [opened] = open.splice(index);
        if (name in NOTE_HTML_INLINE)
          mark(opened.to, from, NOTE_HTML_INLINE[name]);
        else {
          const look = NOTE_HTML_LINES[name];
          const first = lineOf(opened.from);
          const last = lastLine(from, to);
          lineLook(first, last, look);
          if (look === "code") {
            lineLook(first, first, "codeStart");
            lineLook(last, last, "codeEnd");
          }
        }
      }
    }
    // A phrasing tag never closed holds the rest of its paragraph, where the
    // HTML parser closes it.
    for (const opened of open)
      if (opened.name in NOTE_HTML_INLINE)
        mark(opened.to, parentEnd, NOTE_HTML_INLINE[opened.name]);
  }

  function visit(node: MdNode) {
    const from = start(node);
    const to = end(node);
    switch (node.type) {
      case "strong":
        wrapped(node, "strong", "strong");
        break;
      case "emphasis":
        wrapped(node, "emphasis", "emphasis");
        break;
      case "delete":
        wrapped(node, "strike", "strike");
        break;
      case "inlineCode": {
        const ticks = /^`+/.exec(text.slice(from))?.[0].length ?? 1;
        // A fence inside a spoiler is code spans on the page, a line each,
        // and the line that opens it (its language) is left out there
        // (`codeLines`): here it is one span, its first line the fence's.
        const head = text.slice(lineStarts[lineOf(from)], from);
        const opening =
          ticks >= 3 &&
          lastLine(from, to) > lineOf(from) &&
          /^(?:[ \t]*>)*[ \t]*$/.test(head)
            ? lineEnd(lineOf(from))
            : from + ticks;
        mark(from, opening, "codeOpen");
        mark(opening, to - ticks, "code");
        mark(to - ticks, to, "codeClose");
        code.push([from, to]);
        spans.push({
          format: "code",
          from,
          to,
          innerFrom: from + ticks,
          innerTo: to - ticks,
        });
        return;
      }
      case "code":
        codeBlock(node, from, to);
        return;
      case "heading": {
        const first = lineOf(from);
        const last = lastLine(from, to);
        lineLook(first, last, "heading");
        if (text[from] === "#") {
          const hashes = /^#{1,6}/.exec(text.slice(from))?.[0].length ?? 1;
          mark(from, from + hashes, "marker");
          // A closing run of `#`, when the heading has one.
          const closing = /[ \t]#+[ \t]*$/.exec(text.slice(from, to));
          if (closing && node.children?.length)
            mark(from + closing.index + 1, to, "marker");
          else if (!node.children?.length) mark(from, to, "marker");
        } else if (last > first)
          // A setext heading: its underline.
          mark(lineStarts[last], lineEnd(last), "marker");
        break;
      }
      case "blockquote": {
        const first = lineOf(from);
        const last = lastLine(from, to);
        lineLook(first, last, "quote");
        for (let line = first; line <= last; line++) {
          const at = line === first ? from : lineStarts[line];
          // On a spoiler's line, a `>` after its tag is its words.
          const tagged = covered.find(
            (each) => each >= at && each <= lineEnd(line),
          );
          const markers = /^[ \t]*((?:>[ \t]?)+)/.exec(
            text.slice(at, tagged ?? lineEnd(line)),
          );
          if (markers) {
            const begin = at + markers[0].length - markers[1].length;
            mark(begin, at + markers[0].length, "marker");
          }
        }
        break;
      }
      case "listItem": {
        const bullet = BULLET.exec(text.slice(from))?.[0] ?? "";
        mark(from, from + bullet.length, "marker");
        let contentFrom = from + bullet.length;
        const box =
          node.checked != null ? TASK_BOX.exec(text.slice(contentFrom)) : null;
        if (box) {
          const boxFrom = contentFrom + box[0].length - box[1].length;
          mark(boxFrom, boxFrom + box[1].length, "marker");
          contentFrom += box[0].length;
        }
        const spaces = /^[ \t]*/.exec(text.slice(contentFrom))?.[0] ?? "";
        listItems.push({
          from,
          to,
          prefix: text.slice(lineStarts[lineOf(from)], from),
          bullet,
          contentFrom: Math.min(
            contentFrom + spaces.length,
            lineEnd(lineOf(from)),
          ),
          task: Boolean(box),
        });
        break;
      }
      case "link":
        if (text[from] === "[") bracketed(node, "link");
        else if (text[from] === "<") {
          mark(from, from + 1, "marker");
          mark(from + 1, to - 1, "link");
          mark(to - 1, to, "marker");
        } else mark(from, to, "link");
        break;
      case "linkReference":
        bracketed(node, "link");
        break;
      case "image":
      case "imageReference": {
        const close = text.indexOf("]", from + 2);
        mark(from, from + 2, "marker");
        if (close !== -1 && close < to) {
          mark(from + 2, close, "link");
          tail(close, to);
        } else mark(from + 2, to, "marker");
        return;
      }
      case "definition":
        mark(from, to, "marker");
        return;
      case "footnoteReference":
        mark(from, from + 2, "marker");
        mark(from + 2, to - 1, "link");
        mark(to - 1, to, "marker");
        return;
      case "footnoteDefinition": {
        // A note no call names is not drawn on the page.
        if (!called.has(node.identifier ?? "")) {
          mark(from, to, "marker");
          return;
        }
        const label = /^\[\^[^\]]*\]:/.exec(text.slice(from))?.[0].length ?? 0;
        mark(from, from + label, "marker");
        break;
      }
      case "thematicBreak":
        mark(from, to, "marker");
        return;
      case "break":
        if (text[from] === "\\") mark(from, from + 1, "marker");
        return;
      case "table": {
        // The review renderer's sanitizer keeps no table: a note's page
        // draws the cells' words one after the other, so only the pipes and
        // the row under the head are the table's here.
        const first = lineOf(from);
        const last = lastLine(from, to);
        if (renderer !== "review") {
          lineLook(first, last, "table");
          lineLook(first, first, "tableHead");
        }
        // The row under the head (`|---|:---:|`) is all syntax.
        if (last > first)
          mark(lineStarts[first + 1], lineEnd(first + 1), "marker");
        tables.push([from, to]);
        // A row's cells past the head's are not drawn on the page (a `|`
        // in code splits a cell there too): dimmed, as syntax.
        const columns = node.children?.[0]?.children?.length ?? 0;
        for (const row of node.children ?? [])
          row.children?.forEach((cell, index) => {
            if (index < columns) visit(cell);
            else mark(start(cell), end(cell), "marker");
          });
        return;
      }
      case "containerDirective":
      case "leafDirective": {
        const first = lineOf(from);
        const last = lastLine(from, to);
        // Its label (`::tip[Dica]`) is words on the page; the rest of its
        // first line is syntax.
        const label =
          node.type === "leafDirective"
            ? node.children
            : node.children?.[0]?.data?.directiveLabel
              ? node.children[0].children
              : undefined;
        const head = label?.[0];
        const tail = label?.at(-1);
        if (head && tail && start(head) < lineEnd(first)) {
          mark(from, start(head), "marker");
          mark(end(tail), lineEnd(first), "marker");
        } else mark(from, lineEnd(first), "marker");
        if (
          node.type === "containerDirective" &&
          last > first &&
          /^[ \t]*:{3,}[ \t]*$/.test(lineText(last))
        )
          mark(lineStarts[last], lineEnd(last), "marker");
        break;
      }
      case "text": {
        const slice = text.slice(from, to);
        const words = node.value ?? "";
        const at = parsedStart(node);
        textRuns.push([at, parsed.slice(at, parsedEnd(node)), words]);
        if (parsed.slice(at, parsedEnd(node)) !== words) {
          for (const escape of slice.matchAll(ESCAPE))
            mark(from + escape.index, from + escape.index + 1, "marker");
          for (const reference of slice.matchAll(REFERENCE))
            mark(
              from + reference.index,
              from + reference.index + reference[0].length,
              "marker",
            );
        }
        return;
      }
    }
    if (node.children) {
      html(node.children, to);
      node.children.forEach(visit);
    }
  }

  function codeBlock(node: MdNode, from: number, to: number) {
    const first = lineOf(from);
    const last = lastLine(from, to);
    const fence = /^(`{3,}|~{3,})/.exec(text.slice(from))?.[0];
    const value = codeIn(node.value ?? "");
    const values = value.split("\n");
    let contentFirst = first;
    let contentLast = last;
    let closingLine: number | null = null;
    if (fence) {
      mark(from, lineEnd(first), "marker");
      contentFirst = first + 1;
      // A closed fence holds one line fewer than the lines after its
      // opening one: the last is the fence that closes it. Read from the
      // code, not from the line's look: a line of backticks indented four
      // spaces past the fence's own indent is code, not its end.
      const closing = new RegExp(
        `^(?:[ \\t]*>)*[ \\t]*\\${fence[0]}{${fence.length},}[ \\t]*$`,
      );
      const closed =
        last > first &&
        (value === ""
          ? closing.test(lineText(last))
          : values.length === last - first - 1);
      if (closed) {
        closingLine = last;
        contentLast = last - 1;
        mark(lineStarts[last], lineEnd(last), "marker");
      }
    }
    lineLook(first, last, "code");
    lineLook(first, first, "codeStart");
    lineLook(last, last, "codeEnd");
    code.push([lineStarts[first], lineEnd(last)]);
    // Each line of the code where it stands: the code's line is the end of
    // the source line, after the indent and the containers' markers.
    const sourceLines: number[] = [];
    for (let line = contentFirst; line <= contentLast; line++)
      sourceLines.push(line);
    const codeLines =
      sourceLines.length === values.length
        ? values.map((each, index) => {
            const line = sourceLines[index];
            const source = lineText(line);
            return source.endsWith(each)
              ? {
                  from: lineStarts[line] + source.length - each.length,
                  text: each,
                }
              : null;
          })
        : [];
    codeBlocks.push({
      from,
      to,
      language: fence ? (node.lang ?? null) : null,
      lines: codeLines,
      closingLine,
    });
  }

  // The footnotes a call names.
  const called = new Set<string>();
  const calls = (node: MdNode) => {
    if (node.type === "footnoteReference") called.add(node.identifier ?? "");
    node.children?.forEach(calls);
  };
  calls(tree);
  if (tree.children) {
    html(tree.children, text.length);
    tree.children.forEach(visit);
  }

  const inCode = (from: number, to = from + 1) =>
    code.some(([begin, finish]) => from < finish && to > begin);

  // A table's pipes, outside its inline code.
  for (const [from, to] of tables)
    for (const pipe of text.slice(from, to).matchAll(CELL_PIPE)) {
      const at = from + pipe.index;
      if (!inCode(at)) mark(at, at + 1, "marker");
    }

  // Mentions. A compact page finds them in the parsed words of each text
  // (`remarkMentions`), so an escape or a reference in a name is read as
  // its character. A note's page finds them in the text with its code set
  // aside (`processContent`), never after a backslash that escapes the `@`.
  if (full) {
    const searched = text.replace(CODE_PATTERN, (piece) =>
      "\u0000".repeat(piece.length),
    );
    for (const match of searched.matchAll(mentionPattern()))
      if (!escapedAt(text, match.index) && !inCode(match.index))
        mark(match.index, match.index + match[0].length, "mention");
  } else
    for (const [from, slice, words] of textRuns) {
      const found = [...words.matchAll(mentionPattern())];
      if (!found.length) continue;
      const offsets =
        slice === words ? null : wordOffsets(slice, words, from, reader);
      for (const match of found) {
        const last = match.index + match[0].length - 1;
        mark(
          toText(offsets ? offsets.starts[match.index] : from + match.index),
          toText(offsets ? offsets.ends[last] : from + last + 1),
          "mention",
        );
      }
    }

  const emoji: EmojiReading[] = [];
  for (const match of findEmoji(text)) {
    const from = match.offset;
    const to = from + match.raw.length;
    if (!inCode(from, to)) emoji.push({ from, to, src: match.src });
  }

  // One mark per range and look (a quote inside a quote marks its line's
  // `>` twice), in reading order.
  const seen = new Set<string>();
  const unique = marks.filter(({ from, to, look }) => {
    const key = `${from}:${to}:${look}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  unique.sort((one, other) => one.from - other.from || other.to - one.to);
  return {
    text,
    lineStarts,
    marks: unique,
    lines,
    spans,
    code,
    codeBlocks,
    listItems,
    emoji,
  };
}
