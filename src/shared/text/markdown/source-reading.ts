import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified, type Processor } from "unified";
import { findEmoji } from "@/shared/text/emoji-match";
import { remarkBlockDirectives } from "./block-directives";
import { markOffset, remarkDisable } from "./compact-syntax";
import { DIALECTS, dialectHas, type DialectName } from "./dialects";
import { mentionPattern } from "./mentions";
import { CODE_PATTERN, spoilerRanges } from "./spoiler-syntax";

/**
 * The compact field's live formatting (docs/architecture/rich-text.md,
 * section 3, "Compact field", the owner's decision of 2026-10-24): the field
 * holds the Markdown as typed, every marker in it, and this reads the text
 * as the page will, so the field draws what the page draws, on the very
 * characters that ask for it.
 *
 * Pure code with no DOM: the editor turns the answer into decorations
 * (`extensions/source-formatting.ts`), and the tests read it in Node.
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
 *   directives;
 * - spoilers and mentions are found as the renderers find them
 *   (`spoilerRanges`, `mentionPattern`), outside code.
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

// A list item's marker, and a checklist's box after it.
const BULLET = /^(?:[*+-]|\d{1,9}[.)])/;
const TASK_BOX = /^[ \t]+(\[[ xX]\])/;
// A backslash escape, and a character reference (`&amp;`, `&#35;`).
const ESCAPE = /\\[!-/:-@[-`{-~]/g;
const REFERENCE =
  /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/g;
// An HTML tag or comment, in a note (the page reads HTML there).
const HTML_TAG = /<\/?[A-Za-z][^<>]*>|<!--[\s\S]*?-->/g;
// A pipe that ends a table cell: one not escaped.
const CELL_PIPE = /(?<!\\)\|/g;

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
  const textRuns: Array<[number, number]> = [];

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

  const full = DIALECTS[dialect].renderer !== "compact";
  const shift = markOffset(text);
  const tree = sourceReader(dialect).parse(text) as unknown as MdNode;
  const start = (node: MdNode) => (node.position?.start?.offset ?? 0) + shift;
  const end = (node: MdNode) => (node.position?.end?.offset ?? 0) + shift;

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
        mark(from, from + ticks, "codeOpen");
        mark(from + ticks, to - ticks, "code");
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
          const markers = /^[ \t]*((?:>[ \t]?)+)/.exec(
            text.slice(at, lineEnd(line)),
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
        const label = /^\[\^[^\]]*\]:/.exec(text.slice(from))?.[0].length ?? 0;
        mark(from, from + label, "marker");
        break;
      }
      case "html":
        for (const tag of text.slice(from, to).matchAll(HTML_TAG))
          mark(from + tag.index, from + tag.index + tag[0].length, "marker");
        return;
      case "thematicBreak":
        mark(from, to, "marker");
        return;
      case "break":
        if (text[from] === "\\") mark(from, from + 1, "marker");
        return;
      case "table": {
        const first = lineOf(from);
        const last = lastLine(from, to);
        lineLook(first, last, "table");
        lineLook(first, first, "tableHead");
        // The row under the head (`|---|:---:|`) is all syntax.
        if (last > first)
          mark(lineStarts[first + 1], lineEnd(first + 1), "marker");
        tables.push([from, to]);
        break;
      }
      case "containerDirective":
      case "leafDirective": {
        const first = lineOf(from);
        const last = lastLine(from, to);
        mark(from, lineEnd(first), "marker");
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
        textRuns.push([from, to]);
        if (slice !== node.value) {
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
    node.children?.forEach(visit);
  }

  function codeBlock(node: MdNode, from: number, to: number) {
    const first = lineOf(from);
    const last = lastLine(from, to);
    const fence = /^(`{3,}|~{3,})/.exec(text.slice(from))?.[0];
    let contentFirst = first;
    let contentLast = last;
    let closingLine: number | null = null;
    if (fence) {
      mark(from, lineEnd(first), "marker");
      contentFirst = first + 1;
      // The closing fence, after the containers' markers on its line.
      const closing = new RegExp(
        `^(?:[ \\t]*>)*[ \\t]*\\${fence[0]}{${fence.length},}[ \\t]*$`,
      );
      if (last > first && closing.test(lineText(last))) {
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
    const values = (node.value ?? "").split("\n");
    const sourceLines: number[] = [];
    for (let line = contentFirst; line <= contentLast; line++)
      sourceLines.push(line);
    const codeLines =
      sourceLines.length === values.length
        ? values.map((value, index) => {
            const line = sourceLines[index];
            const source = lineText(line);
            return source.endsWith(value)
              ? {
                  from: lineStarts[line] + source.length - value.length,
                  text: value,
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

  tree.children?.forEach(visit);

  const inCode = (from: number, to = from + 1) =>
    code.some(([begin, finish]) => from < finish && to > begin);

  // A table's pipes, outside its inline code.
  for (const [from, to] of tables)
    for (const pipe of text.slice(from, to).matchAll(CELL_PIPE)) {
      const at = from + pipe.index;
      if (!inCode(at)) mark(at, at + 1, "marker");
    }

  if (readsSpoilers(dialect))
    for (const [from, to] of spoilerRanges(text)) {
      mark(from, from + 2, "spoilerOpen");
      mark(from + 2, to - 2, "spoiler");
      mark(to - 2, to, "spoilerClose");
      spans.push({
        format: "spoiler",
        from,
        to,
        innerFrom: from + 2,
        innerTo: to - 2,
      });
    }

  // Mentions: in a compact text, as `remarkMentions` finds them in the
  // tree's text; a full renderer finds them in the text with its code set
  // aside (`processContent`).
  const mentionRuns: Array<[number, number, string]> = full
    ? [
        [
          0,
          text.length,
          text.replace(CODE_PATTERN, (piece) => "\u0000".repeat(piece.length)),
        ],
      ]
    : textRuns.map(([from, to]) => [from, to, text.slice(from, to)]);
  for (const [from, , value] of mentionRuns)
    for (const match of value.matchAll(mentionPattern()))
      mark(from + match.index, from + match.index + match[0].length, "mention");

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
