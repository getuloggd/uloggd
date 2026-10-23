import { DIALECTS, type DialectName } from "../dialects";
import { mentionPattern } from "../mentions";
import { autolinkOf, autolinkSpans } from "./context";
import type { RichMark, RichNode } from "./document";
import { gameShortcode } from "./normalize";

/**
 * The writer (docs/architecture/rich-text.md, section 2, "Serializing" (c)):
 * the editor's blocks, in the written form (`normalize.ts`), as Markdown
 * that reads back as them. Text is written as typed unless its block is
 * marked for escaping, after a reading showed it reads differently; marks
 * use `**`, `*`, `~~`, `||` and links (`_` and `__` where two runs of
 * asterisks would touch), or HTML tags as the last resort where the dialect
 * reads HTML. Internal to the codec.
 */

export type WriteMode = {
  dialect: DialectName;
  /** The text blocks written with their text escaped. */
  escape: "none" | "all" | ReadonlySet<RichNode>;
  /** Whether one spoiler over neighbouring paragraphs stays one `||...||`. */
  join: boolean;
  /** Marks as HTML tags, where the dialect reads HTML. */
  htmlMarks: boolean;
};

const hasHtml = (dialect: DialectName) =>
  DIALECTS[dialect].renderer !== "compact";

const isEmptyParagraph = (node: RichNode) =>
  node.type === "paragraph" && !node.content?.length;

const escapes = (mode: WriteMode, block: RichNode) =>
  mode.escape === "all" || (mode.escape !== "none" && mode.escape.has(block));

const PUNCTUATION = /[\p{P}\p{S}]/u;
const SPACE = /\s/u;
const isWordChar = (char: string) =>
  Boolean(char) && !SPACE.test(char) && !PUNCTUATION.test(char);

const entity = (char: string) => `&#${char.codePointAt(0)};`;

/** What the page's own steps read in raw text, encoded away. */
const unread = (text: string) =>
  text
    .replace(/\|/g, "&#124;")
    .replace(/`/g, "&#96;")
    .replace(/@/g, "&#64;")
    .replace(/!(?=game)/g, "&#33;");

/** An attribute's value, with what the page would read into it encoded. */
export function attributeValue(value: string) {
  return unread(
    value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;"),
  );
}

/** HTML text, for a `<summary>` and the other raw HTML the writer makes. */
function htmlText(text: string) {
  return (
    text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      // A backslash before a tag reads, to the spoiler's own steps, as an
      // escape (`wrapSpoiler`).
      .replace(/\\/g, "&#92;")
  );
}

/** A link's or a picture's address as Markdown writes one. */
function destination(url: string) {
  const safe = url
    .replace(/&(?=#?[A-Za-z0-9]+;)/g, "&amp;")
    .replace(/\|/g, "&#124;")
    .replace(/`/g, "&#96;")
    .replace(/(?<![\p{L}\p{N}\p{M}_@/.])@/gu, "&#64;")
    .replace(/!(?=game)/g, "&#33;")
    // Percent-encoded as the page encodes them anyway: `<...>` around an
    // address would read as HTML inside a spoiler.
    .replace(/[\s<>]/g, (char) => encodeURIComponent(char));
  if (!safe) return "<>";
  return safe.replace(/[\\()]/g, "\\$&");
}

function title(value: unknown) {
  if (value == null || value === "") return "";
  return ` "${unread(String(value).replace(/[\\"]/g, "\\$&"))}"`;
}

/** A picture's text in a Markdown label. */
function labelText(text: string) {
  return unread(text.replace(/[\\[\]*_<>&!~#]/g, "\\$&"));
}

const size = (name: string, value: unknown) =>
  value == null || value === ""
    ? ""
    : ` ${name}="${attributeValue(String(value))}"`;

function imageSource(node: RichNode, html: boolean) {
  const attrs = node.attrs ?? {};
  const src = String(attrs.src ?? "");
  const alt = String(attrs.alt ?? "");
  const tag = node.type === "spoilerImage" ? "spoilerimg" : "img";
  if (node.type === "spoilerImage" || html || attrs.form === "html")
    return `<${tag} src="${attributeValue(src)}" alt="${attributeValue(alt)}"${size("width", attrs.width)}${size("height", attrs.height)} />`;
  return `![${labelText(alt)}](${destination(src)})`;
}

const GAME = /!game(?::mini|:grid-auto|:grid)?\([^)\n]+\)/g;
const ENTITY_AHEAD =
  /^&(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z][A-Za-z\d]{1,31});/;

/**
 * Where in a text nothing may be escaped, because the page reads it out of
 * the raw text the way it is written: a mention, a game shortcode, and an
 * address GitHub's autolink links with the text's neighbours beside it. The
 * compact renderer reads mentions after Markdown, so it protects nothing.
 */
function protectedSpans(text: string, dialect: DialectName, inLink = false) {
  const spans: Array<{ from: number; to: number; href?: string }> = [];
  if (!hasHtml(dialect)) return spans;
  for (const match of text.matchAll(mentionPattern()))
    spans.push({ from: match.index, to: match.index + match[0].length });
  if (dialect === "showcase")
    for (const match of text.matchAll(GAME))
      spans.push({ from: match.index, to: match.index + match[0].length });
  // Inside a link's text, nothing is linked again.
  if (DIALECTS[dialect].gfm && !inLink)
    for (const candidate of text.matchAll(ADDRESS))
      for (const [start, end] of autolinkSpans("", candidate[0], "")) {
        // A backslash the address ends with would escape what comes next.
        const from = candidate.index + start;
        let to = candidate.index + end;
        // The page reads `|` and the backtick before any address, so an
        // address ends before them here.
        const cut = text.slice(from, to).search(/[|`]/);
        if (cut >= 0) to = from + cut;
        while (to > from && text[to - 1] === "\\") to--;
        const href = autolinkOf("", text.slice(from, to), "");
        if (href !== null) spans.push({ from, to, href });
      }
  return spans;
}

// What could be an address GitHub's autolinks link. Which part of it they
// do is theirs to say (`autolinkSpans`).
const ADDRESS = /(?:https?:\/\/|www\.)[^\s<]*|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

const ADDRESS_BEFORE = /(?:(?:https?:\/\/|www\.)[^\s<]*|[\w.+-]+@[\w.-]*)$/i;

// A name that would be a mention if nothing kept it from being one.
const MENTION_AHEAD =
  /^@[a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9](?![\p{L}\p{N}\p{M}_])/u;

/** The named references for what an escape could be (no ASCII `~` has one). */
const NAMED: Record<string, string> = {
  "\\": "&bsol;",
  "*": "&ast;",
  "[": "&lsqb;",
  "]": "&rsqb;",
  _: "&lowbar;",
  "#": "&num;",
  "<": "&lt;",
  "&": "&amp;",
  "!": "&excl;",
};

/** An address's text as a Markdown link's text. */
const linkText = (text: string) =>
  text
    .replace(/[\\[\]*_~<>]/g, "\\$&")
    .replace(/&(?=#?[A-Za-z0-9]+;)/g, "\\&")
    .replace(/[|`]/g, entity);

/**
 * Text written so Markdown reads it as text: every character that could
 * start something escaped (a backslash, or a character reference where the
 * page reads the raw text before Markdown does: `|` for spoilers, the
 * backtick for code), and the spaces at a line's ends as references, which
 * Markdown would otherwise drop. What the page reads out of the text
 * (`protectedSpans`) is left, an address it links written as the link.
 */
export function escapeText(
  text: string,
  dialect: DialectName,
  {
    lineStart,
    lineEnd,
    heading,
    inLink = false,
  }: {
    lineStart: boolean;
    lineEnd: boolean;
    heading: boolean;
    /** Whether the text is a link's text. */
    inLink?: boolean;
  },
) {
  const spans = protectedSpans(text, dialect, inLink);
  let out = "";
  let at = 0;
  let start = lineStart;
  const end = lineEnd ? text.replace(/[ \t]+$/, "").length : text.length;
  while (at < text.length) {
    const char = text[at];
    if (at >= end || (start && (char === " " || char === "\t"))) {
      out += entity(char);
      at++;
      continue;
    }
    const span = spans.find(({ from, to }) => at >= from && at < to);
    if (span) {
      start = false;
      // Not before an `@`, which the link's `)` would make a mention, nor
      // over one, which the link's escapes would end early.
      if (
        span.href !== undefined &&
        at === span.from &&
        text[span.to] !== "@" &&
        !mentionPattern().test(text.slice(span.from, span.to))
      ) {
        // An address the page links: written as the link it is, so the
        // escapes around it cannot run into it.
        out += `[${linkText(text.slice(span.from, span.to))}](${destination(span.href)})`;
        at = span.to;
        continue;
      }
      out += char;
      at++;
      continue;
    }
    if (start) {
      start = false;
      if ("#>+-=:".includes(char)) {
        out += `\\${char}`;
        at++;
        continue;
      }
      const digits = /^\d{1,9}[.)]/.exec(text.slice(at));
      if (digits) {
        out += `${digits[0].slice(0, -1)}\\${digits[0].slice(-1)}`;
        at += digits[0].length;
        continue;
      }
    }
    const previous = text[at - 1] ?? "";
    const next = text[at + 1] ?? "";
    let written = char;
    if ("\\*[]~".includes(char) || (heading && char === "#"))
      written = `\\${char}`;
    else if (char === "|" || char === "`") written = entity(char);
    // An underscore after a name is what keeps `@name_` from being a
    // mention: escaped, the mention would start.
    // Before an `@name`, it is what keeps the mention from starting there.
    // (The compact renderer finds mentions after the escapes are undone.)
    else if (
      char === "_" &&
      !(isWordChar(previous) && isWordChar(next)) &&
      !(
        hasHtml(dialect) &&
        (MENTION_AHEAD.test(text.slice(at + 1)) ||
          /(?:^|[^\p{L}\p{N}\p{M}_@/.])@[a-zA-Z0-9_]+$/u.test(
            text.slice(0, at),
          ))
      )
    )
      written = "\\_";
    else if (char === "<" && /[A-Za-z/!?]/.test(next)) written = "\\<";
    else if (char === "&" && ENTITY_AHEAD.test(text.slice(at))) written = "\\&";
    // A `!` before a link (the next mark's, or an address written as one)
    // would make it a picture.
    else if (
      char === "!" &&
      (at === text.length - 1 ||
        spans.some(({ from, href }) => from === at + 1 && href !== undefined))
    )
      written = "\\!";
    // Right after something that could be an address, GitHub's autolinks
    // would take a backslash (and a numeric reference) as part of it; a
    // named reference at its end they leave out.
    if (written.startsWith("\\") && ADDRESS_BEFORE.test(text.slice(0, at)))
      written = NAMED[char] ?? char;
    out += written;
    at++;
  }
  return out;
}

/** Whether an inline node is written as an HTML tag. */
const startsWithTag = (node: RichNode) =>
  node.type === "spoilerImage" ||
  (node.type === "image" &&
    (node.attrs?.form === "html" ||
      node.attrs?.width != null ||
      node.attrs?.height != null)) ||
  (node.type === "sourceInline" &&
    String(node.attrs?.source ?? "").startsWith("<"));

/** Code inside raw HTML (`<code>`), as text the page reads as itself. */
function htmlCode(text: string) {
  return unread(htmlText(text));
}

/** A code span holding `text` exactly. */
function codeSpan(text: string) {
  const longest = Math.max(
    0,
    ...Array.from(text.matchAll(/`+/g), (run) => run[0].length),
  );
  const ticks = "`".repeat(longest + 1);
  const pad =
    /^`|`$/.test(text) ||
    (/^ /.test(text) && / $/.test(text) && /[^ ]/.test(text))
      ? " "
      : "";
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

type Token =
  | {
      kind: "text";
      value: string;
      /** The first and last characters may be written as references. */
      free: [boolean, boolean];
    }
  | {
      kind: "delim";
      value: string;
      char: string;
      open: boolean;
      /** The span an opening and its closing delimiter share. */
      span: number;
      mark: RichMark;
    }
  | { kind: "atom"; value: string };

type Delimiter = Extract<Token, { kind: "delim" }>;

const MARK_PRIORITY = ["link", "spoiler", "strike", "italic", "bold"];

const markKey = (mark: RichMark) =>
  mark.type === "link"
    ? `link\u0000${String(mark.attrs?.href ?? "")}\u0000${String(mark.attrs?.title ?? "")}`
    : mark.type === "spoiler"
      ? `spoiler\u0000${String(mark.attrs?.group ?? "")}`
      : mark.type;

const marksOf = (node: RichNode) =>
  (node.marks ?? []).filter((mark) => mark.type !== "code");

const isCode = (node: RichNode) =>
  node.type === "text" &&
  (node.marks ?? []).some((mark) => mark.type === "code");

/**
 * The spoiler group a paragraph starts or ends with, when that spoiler can
 * run on into the next paragraph or come from the one before: a spoiler
 * with a group, with no other mark on the text at that end (a mark opened
 * outside the spoiler would have to close first).
 */
export function edgeGroup(node: RichNode | undefined, last: boolean) {
  if (node?.type !== "paragraph" || !node.content?.length) return null;
  const item = last ? node.content[node.content.length - 1] : node.content[0];
  const marks = (item.marks ?? []).filter((mark) => mark.type !== "code");
  if (marks.length !== 1 || marks[0].type !== "spoiler") return null;
  const group = marks[0].attrs?.group;
  return typeof group === "string" && group ? group : null;
}

type Place = "paragraph" | "heading" | "summary" | "leaf";

type InlineOptions = {
  place: Place;
  /** A spoiler continued from the paragraph before (its group). */
  openStart?: string | null;
  /** Whether the last spoiler continues into the next paragraph. */
  openEnd?: boolean;
  /**
   * Whether the lines after the first are indented (inside a list item): a
   * spoiler then ends at each line break, or the page would cover the
   * indentation with the words.
   */
  indented?: boolean;
};

/** A text block's inline content. */
export function writeInline(
  block: RichNode,
  mode: WriteMode,
  { place, openStart = null, openEnd = false, indented = false }: InlineOptions,
) {
  const items = block.content ?? [];
  const dialect = mode.dialect;
  const summary = place === "summary";
  const html = summary || (mode.htmlMarks && hasHtml(dialect));
  const escape = escapes(mode, block);
  const tokens: Token[] = [];
  const stack: Array<{ mark: RichMark; span: number }> = [];
  let spans = 0;
  if (openStart)
    stack.push({
      mark: { type: "spoiler", attrs: { group: openStart } },
      span: spans++,
    });

  const opener = (mark: RichMark): string => {
    switch (mark.type) {
      case "bold":
        return html ? "<strong>" : "**";
      case "italic":
        return html ? "<em>" : "*";
      case "strike":
        return html ? "<del>" : "~~";
      case "spoiler":
        return "||";
      case "link":
        return summary
          ? `<a href="${attributeValue(String(mark.attrs?.href ?? ""))}"${
              mark.attrs?.title
                ? ` title="${attributeValue(String(mark.attrs.title))}"`
                : ""
            }>`
          : "[";
      default:
        return "";
    }
  };
  const closer = (mark: RichMark): string => {
    switch (mark.type) {
      case "bold":
        return html ? "</strong>" : "**";
      case "italic":
        return html ? "</em>" : "*";
      case "strike":
        return html ? "</del>" : "~~";
      case "spoiler":
        return "||";
      case "link":
        return summary
          ? "</a>"
          : `](${destination(String(mark.attrs?.href ?? ""))}${title(mark.attrs?.title)})`;
      default:
        return "";
    }
  };
  const delim = (mark: RichMark, open: boolean, span: number): Token => ({
    kind: "delim",
    value: open ? opener(mark) : closer(mark),
    char:
      html && mark.type !== "spoiler" && (mark.type !== "link" || summary)
        ? "<"
        : mark.type === "bold" || mark.type === "italic"
          ? "*"
          : mark.type === "strike"
            ? "~"
            : mark.type === "spoiler"
              ? "|"
              : open
                ? "["
                : "]",
    open,
    span,
    mark,
  });

  const runLength = (from: number, mark: RichMark) => {
    const key = markKey(mark);
    let end = from;
    while (
      end < items.length &&
      marksOf(items[end]).some((one) => markKey(one) === key)
    )
      end++;
    if (
      end === items.length &&
      openEnd &&
      mark.type === "spoiler" &&
      typeof mark.attrs?.group === "string"
    )
      return Number.POSITIVE_INFINITY;
    return end - from;
  };

  items.forEach((item, index) => {
    // A line break in an indented paragraph ends the spoiler around it.
    const breaks = item.type === "hardBreak";
    const wanted = marksOf(item).filter(
      (mark) => !(indented && breaks && mark.type === "spoiler"),
    );
    const keys = new Set(wanted.map(markKey));
    // Close from the first open mark this item does not have.
    const keep = stack.findIndex(({ mark }) => !keys.has(markKey(mark)));
    if (keep >= 0)
      for (const { mark, span } of stack.splice(keep).reverse())
        tokens.push(delim(mark, false, span));
    const open = new Set(stack.map(({ mark }) => markKey(mark)));
    wanted
      // A break only stays inside marks: one opened on it would open on a
      // line ending (a mark on a break shows nothing anyway).
      .filter((mark) => !breaks && !open.has(markKey(mark)))
      .map((mark) => ({ mark, length: runLength(index, mark) }))
      .sort(
        (one, other) =>
          other.length - one.length ||
          MARK_PRIORITY.indexOf(one.mark.type) -
            MARK_PRIORITY.indexOf(other.mark.type),
      )
      .forEach(({ mark }) => {
        const span = spans++;
        stack.push({ mark, span });
        tokens.push(delim(mark, true, span));
      });

    const previous = items[index - 1];
    const next = items[index + 1];
    if (item.type === "hardBreak") {
      const inLine =
        place === "paragraph" &&
        previous !== undefined &&
        previous.type !== "hardBreak" &&
        next !== undefined &&
        next.type !== "hardBreak" &&
        // A paragraph that starts with a tag alone on its line would be an
        // HTML block, and the lines after it its raw text.
        !(index === 1 && !previous.marks?.length && startsWithTag(previous));
      const value = inLine || !hasHtml(dialect) ? "\n" : "<br />";
      const covered = stack.findIndex(({ mark }) => mark.type === "spoiler");
      if (indented && value === "\n" && covered >= 0)
        for (const { mark, span } of stack.splice(covered).reverse())
          tokens.push(delim(mark, false, span));
      tokens.push({ kind: "atom", value });
      return;
    }
    if (item.type === "text") {
      const text = item.text ?? "";
      if (isCode(item)) {
        tokens.push({
          kind: "atom",
          // A code span everywhere Markdown is read: inside `<code>`, an
          // address would still be linked.
          value: summary ? `<code>${htmlCode(text)}</code>` : codeSpan(text),
        });
        return;
      }
      if (summary) {
        const written = htmlText(text);
        tokens.push({
          kind: "text",
          value: escape
            ? written.replace(/\|/g, "&#124;").replace(/`/g, "&#96;")
            : written,
          free: [false, false],
        });
        return;
      }
      const lineStart =
        index === 0 ||
        (previous?.type === "hardBreak" && tokens.at(-1)?.value === "\n");
      const lineEnd = next === undefined || next.type === "hardBreak";
      const inLink = (item.marks ?? []).some((mark) => mark.type === "link");
      const value = escape
        ? escapeText(text, dialect, {
            lineStart: lineStart && place !== "leaf",
            lineEnd,
            heading: place === "heading",
            inLink,
          })
        : text;
      const kept = protectedSpans(text, dialect, inLink);
      tokens.push({
        kind: "text",
        value,
        free: [
          !kept.some(({ from }) => from === 0),
          !kept.some(({ to }) => to === text.length),
        ],
      });
      return;
    }
    switch (item.type) {
      case "image":
      case "spoilerImage":
        tokens.push({ kind: "atom", value: imageSource(item, summary) });
        return;
      case "sourceInline":
        tokens.push({ kind: "atom", value: String(item.attrs?.source ?? "") });
        return;
      case "gameEmbed":
        tokens.push({
          kind: "atom",
          value: gameShortcode(item.attrs?.kind, item.attrs?.slugsRaw),
        });
        return;
      case "mention":
        tokens.push({
          kind: "atom",
          value: `@${String(item.attrs?.username ?? "")}`,
        });
        return;
      default:
        tokens.push({ kind: "atom", value: "" });
    }
  });
  const continuing =
    openEnd && stack[0]?.mark.type === "spoiler" ? stack.slice(0, 1) : [];
  for (const { mark, span } of stack.slice(continuing.length).reverse())
    tokens.push(delim(mark, false, span));

  if (!html) {
    separateRuns(tokens);
    fixFlanking(tokens);
  }
  return tokens.map((token) => token.value).join("");
}

/**
 * Delimiters of emphasis that would touch another run of asterisks and
 * close one span while opening another (`**a***b*`): Markdown cannot tell
 * which is which, so the opening spans are written with underscores.
 */
function separateRuns(tokens: Token[]) {
  const swapped = new Set<number>();
  for (let round = 0; round < 3; round++) {
    let changed = false;
    let index = 0;
    while (index < tokens.length) {
      const token = tokens[index];
      if (token.kind !== "delim" || token.char !== "*") {
        index++;
        continue;
      }
      let end = index;
      while (
        end < tokens.length &&
        tokens[end].kind === "delim" &&
        (tokens[end] as Delimiter).char === "*"
      )
        end++;
      const run = tokens.slice(index, end) as Delimiter[];
      if (run.some((one) => one.open) && run.some((one) => !one.open))
        for (const one of run)
          if (one.open && !swapped.has(one.span)) {
            swapped.add(one.span);
            changed = true;
          }
      index = end;
    }
    for (const token of tokens)
      if (
        token.kind === "delim" &&
        swapped.has(token.span) &&
        token.char === "*"
      ) {
        token.char = "_";
        token.value = token.value.replace(/\*/g, "_");
      }
    if (!changed) break;
  }
}

/**
 * Emphasis whose delimiters Markdown would not take as such: one that opens
 * on punctuation right after a letter, or closes after punctuation right
 * before one (or, with underscores, any delimiter inside a word). The letter
 * on the other side is written as a character reference, which is
 * punctuation to the delimiter and the same letter to the reader.
 */
function fixFlanking(tokens: Token[]) {
  // Markdown classifies the UTF-16 unit beside a delimiter: half of an
  // emoji is neither a space nor punctuation to it, so it counts as a
  // letter.
  const charOf = (token: Token | undefined, last: boolean) =>
    (last ? token?.value.at(-1) : token?.value[0]) ?? "";
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token.kind !== "delim" || !"*_~".includes(token.char)) {
      index++;
      continue;
    }
    let end = index;
    while (
      end < tokens.length &&
      tokens[end].kind === "delim" &&
      (tokens[end] as Delimiter).char === token.char
    )
      end++;
    const run = tokens.slice(index, end) as Delimiter[];
    const before = tokens[index - 1];
    const after = tokens[end];
    const previous = charOf(before, true);
    const next = charOf(after, false);
    const opens = run.some((one) => one.open);
    const closes = run.some((one) => !one.open);
    const underscore = token.char === "_";
    if (
      opens &&
      isWordChar(previous) &&
      (underscore || PUNCTUATION.test(next)) &&
      before?.kind === "text" &&
      before.free[1]
    ) {
      const chars = Array.from(before.value);
      before.value = chars.slice(0, -1).join("") + entity(chars.at(-1)!);
    }
    if (
      closes &&
      isWordChar(next) &&
      (underscore || PUNCTUATION.test(previous)) &&
      after?.kind === "text" &&
      after.free[0]
    ) {
      const chars = Array.from(after.value);
      after.value = entity(chars[0]) + chars.slice(1).join("");
    }
    index = end;
  }
}

/** The list markers, and the other one to tell a list from the one before. */
const BULLETS = ["-", "*", "+"];
const DELIMITERS = [".", ")"];

export function listFamily(node: RichNode) {
  return node.type === "orderedList"
    ? "ordered"
    : node.type === "bulletList" || node.type === "taskList"
      ? "bullet"
      : null;
}

/** The marker a list written beside lists with `taken` markers can use. */
export function freeMarker(node: RichNode, taken: readonly string[]) {
  const choices = listFamily(node) === "ordered" ? DELIMITERS : BULLETS;
  return choices.find((choice) => !taken.includes(choice)) ?? choices[0];
}

/** The marker a written list uses, read back from its text. */
export function writtenMarker(node: RichNode, text: string) {
  const family = listFamily(node);
  if (family === "bullet") return text.trimStart()[0] ?? "-";
  if (family === "ordered") return /^\s*\d+([.)])/.exec(text)?.[1] ?? ".";
  return null;
}

function prefixLines(text: string, first: string, rest: string) {
  return text
    .split("\n")
    .map((line, index) =>
      index === 0
        ? line
          ? `${first}${line}`
          : first.trimEnd()
        : line
          ? `${rest}${line}`
          : "",
    )
    .join("\n");
}

function quote(text: string) {
  return text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

/** Pairs of blocks a list item can hold with no blank line between. */
function tight(previous: RichNode, next: RichNode, first: boolean) {
  // An item whose first line is empty holds what follows on the next line;
  // after a blank line it would hold nothing.
  if (first && isEmptyParagraph(previous)) return true;
  // A paragraph that starts with a tag is an HTML block, which runs on to
  // the next blank line.
  const lead =
    previous.type === "paragraph" ? previous.content?.[0] : undefined;
  if (lead && !lead.marks?.length && startsWithTag(lead)) return false;
  if (["paragraph", "heading", "codeBlock"].includes(previous.type)) {
    // An empty list item cannot cut a paragraph short.
    const emptyFirst = !next.content?.[0]?.content?.[0]?.content?.length;
    if (
      next.type === "codeBlock" ||
      next.type === "blockquote" ||
      next.type === "heading"
    )
      return true;
    if (next.type === "bulletList" || next.type === "taskList")
      return !emptyFirst;
    if (next.type === "orderedList")
      return Number(next.attrs?.start ?? 1) === 1 && !emptyFirst;
  }
  return (
    (previous.type === "codeBlock" || previous.type === "heading") &&
    next.type === "paragraph" &&
    !isEmptyParagraph(next)
  );
}

function nestedCallouts(node: RichNode): number {
  let depth = 0;
  for (const child of node.content ?? [])
    depth = Math.max(
      depth,
      child.type === "callout"
        ? 1 + nestedCallouts(child)
        : nestedCallouts(child),
    );
  return depth;
}

const longestRun = (text: string, char: string) =>
  Math.max(
    0,
    ...Array.from(
      text.matchAll(new RegExp(`${char === "`" ? "`" : "~"}+`, "g")),
      (run) => run[0].length,
    ),
  );

function writeCode(node: RichNode) {
  const items = node.content ?? [];
  const text = items.map((item) => item.text ?? "").join("");
  const language = node.attrs?.language ? String(node.attrs.language) : "";
  const covered = items.some((item) =>
    item.marks?.some((mark) => mark.type === "spoiler"),
  );
  if (covered) {
    // Only a fence the page's code shield does not see (tildes) can hold a
    // spoiler the page draws inside the code block.
    const fence = "~".repeat(Math.max(2, longestRun(text, "~")) + 1);
    let body = "";
    let open = false;
    for (const item of items) {
      const spoiler =
        item.marks?.some((mark) => mark.type === "spoiler") ?? false;
      if (spoiler !== open) {
        body += "||";
        open = spoiler;
      }
      body += item.text ?? "";
    }
    if (open) body += "||";
    return `${fence}${language}\n${body}\n${fence}`;
  }
  const fence = language.includes("`")
    ? "~".repeat(Math.max(2, longestRun(text, "~")) + 1)
    : "`".repeat(Math.max(2, longestRun(text, "`")) + 1);
  return text
    ? `${fence}${language}\n${text}\n${fence}`
    : `${fence}${language}\n${fence}`;
}

type BlockContext = {
  marker?: string;
  openStart?: string | null;
  openEnd?: boolean;
  /** Inside a list item, at any depth. */
  indented?: boolean;
};

/** One block, without the blank lines around it. */
export function writeBlock(
  node: RichNode,
  mode: WriteMode,
  context: BlockContext = {},
): string {
  switch (node.type) {
    case "paragraph":
      return writeInline(node, mode, {
        place: "paragraph",
        openStart: context.openStart,
        openEnd: context.openEnd,
        indented: context.indented,
      });
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      const text = writeInline(node, mode, { place: "heading" });
      return `${"#".repeat(level)}${text ? ` ${text}` : ""}`;
    }
    case "blockquote":
      return quote(
        writeChildren(node.content ?? [], mode, false, context.indented),
      );
    case "codeBlock":
      return writeCode(node);
    case "bulletList":
    case "orderedList":
    case "taskList": {
      const ordered = node.type === "orderedList";
      const start = Number(node.attrs?.start ?? 1);
      const marker = context.marker ?? (ordered ? DELIMITERS[0] : BULLETS[0]);
      return (node.content ?? [])
        .map((item, index) => {
          const head = ordered ? `${start + index}${marker}` : marker;
          const box =
            item.type === "taskItem"
              ? `[${item.attrs?.checked ? "x" : " "}] `
              : "";
          let body = writeChildren(item.content ?? [], mode, true, true);
          // A task needs words after its box; a break is an empty line.
          if (
            box &&
            !item.content?.[0]?.content?.length &&
            hasHtml(mode.dialect)
          )
            // With a blank line after it: what follows cannot cut a
            // paragraph short.
            body = body ? `<br />\n${body}` : "<br />";
          return prefixLines(
            `${box}${body}`,
            `${head} `,
            " ".repeat(head.length + 1),
          );
        })
        .join("\n");
    }
    case "horizontalRule":
      return "---";
    case "callout": {
      const type = String(node.attrs?.type ?? "info");
      if (node.attrs?.form === "leaf")
        return `::${type}[${writeInline(node.content?.[0] ?? { type: "paragraph" }, mode, { place: "leaf" })}]`;
      const colons = ":".repeat(3 + nestedCallouts(node));
      return `${colons}${type}\n${writeChildren(node.content ?? [], mode, false, context.indented)}\n${colons}`;
    }
    case "details": {
      const [summary, ...body] = node.content ?? [];
      const head = summary
        ? writeInline(summary, mode, { place: "summary" })
        : "";
      return `<details>\n<summary>${head}</summary>\n\n${writeChildren(body, mode, false, context.indented)}\n\n</details>`;
    }
    case "region": {
      const tag = String(node.attrs?.tag ?? "center");
      return `<${tag}>\n\n${writeChildren(node.content ?? [], mode, false, context.indented)}\n\n</${tag}>`;
    }
    case "sourceBlock":
      return String(node.attrs?.source ?? "");
    default:
      return "";
  }
}

/**
 * Which neighbouring paragraphs one spoiler runs across: `joins[i]` is true
 * when block i continues the spoiler the paragraph before it (past any
 * spacers) ended with.
 */
export function spoilerJoins(blocks: readonly RichNode[], mode: WriteMode) {
  const joins = blocks.map(() => false);
  if (!mode.join) return joins;
  let previous: number | null = null;
  blocks.forEach((block, index) => {
    if (isEmptyParagraph(block)) return;
    if (previous !== null && block.type === "paragraph") {
      const group = edgeGroup(blocks[previous], true);
      if (group && group === edgeGroup(block, false)) joins[index] = true;
    }
    previous = block.type === "paragraph" ? index : null;
  });
  return joins;
}

/** Blocks inside a container (a list item, a quote, a box). */
function writeChildren(
  blocks: readonly RichNode[],
  mode: WriteMode,
  item: boolean,
  indented = false,
) {
  // An indented paragraph cannot continue a spoiler: its indentation would
  // be covered with it.
  const joins = spoilerJoins(
    blocks,
    indented ? { ...mode, join: false } : mode,
  );
  const continuesAfter = (index: number) => {
    for (let next = index + 1; next < blocks.length; next++)
      if (!isEmptyParagraph(blocks[next])) return joins[next];
    return false;
  };
  let out = "";
  let previous: RichNode | null = null;
  let previousText = "";
  blocks.forEach((block, index) => {
    let text: string;
    if (isEmptyParagraph(block) && (index > 0 || !item))
      text = hasHtml(mode.dialect) ? "<br />" : "";
    else {
      const family = listFamily(block);
      const taken =
        previous && family && listFamily(previous) === family
          ? [writtenMarker(previous, previousText) ?? ""]
          : [];
      text = writeBlock(block, mode, {
        marker: family ? freeMarker(block, taken) : undefined,
        openStart: joins[index] ? edgeGroup(block, false) : null,
        openEnd: continuesAfter(index),
        indented,
      });
    }
    if (index > 0)
      out +=
        item && previous && tight(previous, block, index === 1) ? "\n" : "\n\n";
    out += text;
    previous = block;
    previousText = text;
  });
  return out;
}
