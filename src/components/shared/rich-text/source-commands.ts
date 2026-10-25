import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import {
  gameShortcode,
  type GameShortcodeKind,
} from "@/shared/text/markdown/game-shortcodes";
import type {
  GameReading,
  LinkReading,
  ListItemReading,
  SourceReading,
  SpanFormat,
} from "@/shared/text/markdown/source-reading";
import {
  offsetOf,
  positionOf,
  sourceSlice,
  sourceText,
} from "./extensions/source-document";
import { sourceReadingOf } from "./extensions/source-formatting";
import { toggleFormat } from "./extensions/source-shortcuts";
import { gamesOf, slugsRawOf, type PickedGame } from "./game-slugs";
import { linkAddress } from "./media-form";
import type { RichTool } from "./toolbar-tools";

/**
 * The long editor's toolbar as edits of the text (docs/architecture/
 * rich-text.md, section 3, "Full editor"): the stored text is what is
 * typed, so every tool writes Markdown into it, or takes it out, as a
 * person would by hand, and the field then draws it as the page will.
 *
 * Each command reads the text as the page does (`sourceReadingOf`), so a
 * list item, a quote, a heading, a fence, a link or a game shortcode is
 * found where the page finds one, and returns one transaction, or null
 * when nothing would change.
 * The pressed state of the bar takes a reading instead of the editor's
 * state (`activeTools`, `headingLevelAt`), so the bar can be drawn from the
 * reading already drawn and never asks for a fresh one.
 *
 * Every offset is a UTF-16 index into the stored text, end exclusive.
 */

/**
 * A change of the text: the characters `from` to `to` become `insert`.
 * `trailing` is for text written after what stands at `from` (a closing
 * fence after a line), which a caret there stays before.
 */
type Change = { from: number; to: number; insert: string; trailing?: true };

/** Where a selection's ends go through the changes. */
type Carry = (
  map: (offset: number, assoc: -1 | 1) => number,
) => readonly [number, number];

// The quote markers a line starts with.
const QUOTES = /^(?: {0,3}>[ \t]?)*/;
// Those and the indent after them: where a line's words start.
const LEAD = /^(?: {0,3}>[ \t]?)*[ \t]*/;

/**
 * Where an offset of the text stands once the changes are made. An offset
 * where text is written goes after it with `assoc` 1 and before it with -1
 * (always before a `trailing` one); an offset inside replaced characters
 * goes after what replaced them with 1, and before with -1; one at their
 * start stays there. The changes are in the text's order and do not
 * overlap.
 */
function mapOffset(changes: readonly Change[], offset: number, assoc: -1 | 1) {
  let shift = 0;
  for (const change of changes) {
    if (change.from > offset) break;
    if (change.from === offset) {
      if (change.to > offset) return change.from + shift;
      if (assoc < 0 || change.trailing) break;
    }
    if (offset < change.to)
      return change.from + shift + (assoc > 0 ? change.insert.length : 0);
    shift += change.insert.length - (change.to - change.from);
  }
  return offset + shift;
}

/**
 * The changes as one transaction, the last first so the offsets of the
 * earlier ones still hold, each written as the document's own lines
 * (`sourceSlice`), so a `\n` is a new line and never a character inside
 * one. Null when no change changes anything.
 */
function applyChanges(
  state: EditorState,
  text: string,
  changes: Change[],
  carry: Carry,
): Transaction | null {
  const real = changes
    .filter((change) => text.slice(change.from, change.to) !== change.insert)
    .sort((one, other) => one.from - other.from);
  if (!real.length) return null;
  const tr = state.tr;
  for (const change of [...real].reverse())
    tr.replace(
      positionOf(tr.doc, change.from),
      positionOf(tr.doc, change.to),
      sourceSlice(state.schema, change.insert),
    );
  const [anchor, head] = carry((offset, assoc) =>
    mapOffset(real, offset, assoc),
  );
  return tr.setSelection(
    TextSelection.create(
      tr.doc,
      positionOf(tr.doc, anchor),
      positionOf(tr.doc, head),
    ),
  );
}

/**
 * The selection carried through the changes: a caret, and a selection's
 * start, after what was written where they stand; a selection's end before
 * it, so the words selected stay selected.
 */
function carried(state: EditorState, from: number, to: number): Carry {
  const forward = state.selection.anchor <= state.selection.head;
  return (map) => {
    if (from === to) {
      const at = map(from, 1);
      return [at, at];
    }
    const start = map(from, 1);
    const end = Math.max(start, map(to, -1));
    return forward ? [start, end] : [end, start];
  };
}

/** The lines of a reading's text. */
function linesOf({ text, lineStarts }: SourceReading) {
  const count = lineStarts.length;
  const start = (line: number) => lineStarts[line];
  const end = (line: number) =>
    line + 1 < count ? lineStarts[line + 1] - 1 : text.length;
  const at = (line: number) => text.slice(start(line), end(line));
  const of = (offset: number) => {
    let low = 0;
    let high = count - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const blank = (line: number) => !at(line).trim();
  return { count, start, end, at, of, blank };
}

type Lines = ReturnType<typeof linesOf>;

/**
 * The selection as offsets, and the lines it covers. A selection that ends
 * at the very start of a line leaves that line out, as selecting whole
 * lines with the mouse or Shift+Down does.
 */
function selected(state: EditorState, lines: Lines) {
  const { doc, selection } = state;
  const from = offsetOf(doc, selection.from);
  const to = offsetOf(doc, selection.to);
  const first = lines.of(from);
  let last = lines.of(to);
  if (to > from && last > first && to === lines.start(last)) last--;
  return { from, to, first, last, empty: from === to };
}

type CodeBlockLines = {
  first: number;
  last: number;
  /** Where it starts on its first line, past a list item's marker. */
  from: number;
  /** Where the code on the line under its opening fence starts, or null. */
  codeFrom: number | null;
  /** The fence that opens it (backticks or tildes), or null when indented. */
  fence: string | null;
  /** Whether its last line is the fence that closes it. */
  closed: boolean;
};

/** The reading's code blocks as lines, their fences included. */
function codeBlocksOf(reading: SourceReading, lines: Lines): CodeBlockLines[] {
  return reading.codeBlocks.map((block) => {
    const first = lines.of(block.from);
    const last = lines.of(Math.max(block.from, block.to - 1));
    const code = block.lines[0];
    // Read from where the block starts, past a list item's marker or a
    // quote's `>` before it on its line.
    const fence =
      /^[ \t]*(`{3,}|~{3,})/.exec(
        reading.text.slice(block.from, lines.end(first)),
      )?.[1] ?? null;
    const closing = fence
      ? new RegExp(`^\\${fence[0]}{${fence.length},}[ \\t]*$`)
      : null;
    const closed = Boolean(
      closing && last > first && closing.test(lines.at(last).replace(LEAD, "")),
    );
    const codeFrom = code && lines.of(code.from) > first ? code.from : null;
    return { first, last, from: block.from, codeFrom, fence, closed };
  });
}

/** The code block a line is in, its fences included, or null. */
function codeBlockAt(blocks: CodeBlockLines[], line: number) {
  return blocks.find((block) => block.first <= line && line <= block.last);
}

/**
 * The innermost list item a line belongs to: the one whose marker is on it,
 * or the one it goes on (a line of the item's words after its first, a
 * lazy one included).
 */
function itemAt(reading: SourceReading, lines: Lines, line: number) {
  let found: ListItemReading | null = null;
  for (const item of reading.listItems) {
    const first = lines.of(item.from);
    const last = lines.of(Math.max(item.from, item.to - 1));
    if (first <= line && line <= last && (!found || item.from > found.from))
      found = item;
  }
  return found && asWritten(reading.text, found);
}

// A checklist box with nothing after it.
const BARE_BOX = /^\[[ xX]\][ \t]*/;

/**
 * An item as it is being written: GFM reads a box as a checklist's only
 * when words follow it, so an item just made a checklist one (`- [ ] `,
 * nothing typed yet) reads as a bullet whose words are `[ ]`. It is a
 * checklist item, its words past the box, so the tool takes it off again
 * and the bar shows it pressed.
 */
function asWritten(text: string, item: ListItemReading): ListItemReading {
  if (item.task) return item;
  const box = BARE_BOX.exec(text.slice(item.contentFrom, item.to));
  if (!box || text.slice(item.contentFrom + box[0].length, item.to).trim())
    return item;
  return { ...item, task: true, contentFrom: item.contentFrom + box[0].length };
}

/** Which of the list tools an item is. */
function itemFormat(item: ListItemReading): Exclude<LineFormat, "quote"> {
  if (item.task) return "task";
  return /^\d/.test(item.bullet) ? "ordered" : "bullet";
}

/** The lines from `first` to `last` taken out, with one line break. */
function removeLines(lines: Lines, first: number, last: number): Change {
  if (last + 1 < lines.count)
    return { from: lines.start(first), to: lines.start(last + 1), insert: "" };
  if (first > 0)
    return { from: lines.end(first - 1), to: lines.end(last), insert: "" };
  return { from: lines.start(first), to: lines.end(last), insert: "" };
}

/** What the line tools write at a line's start. */
export type LineFormat = "bullet" | "ordered" | "task" | "quote";

/**
 * A list or a quote, on or off, for every line selected that has words and
 * is not code (a blank line, or a code block's, is left as it is): when
 * every one of them is already that kind of line it stops being one,
 * otherwise each that is not becomes one. On a blank line with nothing
 * selected, the marker is written there, to type after.
 *
 * - A list item of another kind changes its marker (a bullet becomes a
 *   number, a checklist box is added or taken away), keeping its spacing;
 *   a line of an item after its first goes with its item.
 * - A numbered list is numbered from 1 on each level of indent.
 * - A quote taken away is taken from the whole of each paragraph a line is
 *   in: a line of a quoted paragraph without its `>` still continues the
 *   quote on the page, so taking one line's alone would change the text and
 *   not what is drawn.
 */
export function toggleLines(
  state: EditorState,
  format: LineFormat,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text } = reading;
  const lines = linesOf(reading);
  const { from, to, first, last, empty } = selected(state, lines);
  const blocks = codeBlocksOf(reading, lines);
  const inCode = (line: number) => Boolean(codeBlockAt(blocks, line));
  let acted: number[] = [];
  for (let line = first; line <= last; line++)
    if (!lines.blank(line) && !inCode(line)) acted.push(line);
  if (!acted.length) {
    if (!empty || inCode(first)) return null;
    acted = [first];
  }

  const quoted = (line: number) =>
    Boolean(reading.lines.get(line)?.has("quote")) &&
    /^ {0,3}>/.test(lines.at(line));
  const carries = (line: number) => {
    if (format === "quote") return quoted(line);
    const item = itemAt(reading, lines, line);
    return item !== null && itemFormat(item) === format;
  };
  const starts = (item: ListItemReading | null, line: number) =>
    item !== null && lines.of(item.from) === line;
  const changes: Change[] = [];

  if (acted.every(carries)) {
    if (format === "quote") {
      const inParagraph = (line: number) =>
        Boolean(reading.lines.get(line)?.has("quote")) &&
        !inCode(line) &&
        Boolean(lines.at(line).replace(QUOTES, "").trim());
      const lifted = new Set<number>();
      for (const line of acted) {
        lifted.add(line);
        for (let up = line - 1; up >= 0 && inParagraph(up); up--)
          lifted.add(up);
        for (
          let down = line + 1;
          down < lines.count && inParagraph(down);
          down++
        )
          lifted.add(down);
      }
      for (const line of lifted) {
        const marker = /^( {0,3})>[ \t]?/.exec(lines.at(line));
        if (marker)
          changes.push({
            from: lines.start(line) + marker[1].length,
            to: lines.start(line) + marker[0].length,
            insert: "",
          });
      }
    } else
      for (const line of acted) {
        const item = itemAt(reading, lines, line);
        if (item && starts(item, line))
          changes.push({ from: item.from, to: item.contentFrom, insert: "" });
      }
    return applyChanges(state, text, changes, carried(state, from, to));
  }

  if (format === "quote") {
    for (const line of acted)
      if (!quoted(line))
        changes.push({
          from: lines.start(line),
          to: lines.start(line),
          insert: "> ",
        });
    return applyChanges(state, text, changes, carried(state, from, to));
  }

  const numbers = new Map<string, number>();
  for (const line of acted) {
    const item = itemAt(reading, lines, line);
    if (item && !starts(item, line)) continue;
    if (item && format !== "ordered" && itemFormat(item) === format) continue;
    const prefix = item ? item.prefix : (LEAD.exec(lines.at(line))?.[0] ?? "");
    const numbered = item !== null && /^\d/.test(item.bullet);
    let bullet = item && !numbered ? item.bullet : "-";
    if (format === "ordered") {
      const number = (numbers.get(prefix) ?? 0) + 1;
      numbers.set(prefix, number);
      bullet = `${number}${numbered ? item.bullet.slice(-1) : "."}`;
    }
    const task = format === "task";
    if (!item) {
      const at = lines.start(line) + prefix.length;
      changes.push({
        from: at,
        to: at,
        insert: `${bullet} ${task ? "[ ] " : ""}`,
      });
      continue;
    }
    const markerEnd = item.from + item.bullet.length;
    const gap = text.slice(markerEnd, item.contentFrom);
    if (item.task && !task)
      changes.push({
        from: item.from,
        to: item.contentFrom,
        insert: `${bullet} `,
      });
    else {
      changes.push({
        from: item.from,
        to: markerEnd,
        insert: gap || task ? bullet : `${bullet} `,
      });
      if (task && !item.task)
        changes.push({
          from: item.contentFrom,
          to: item.contentFrom,
          insert: gap ? "[ ] " : " [ ] ",
        });
    }
  }
  return applyChanges(state, text, changes, carried(state, from, to));
}

/**
 * Where a line's block starts: past its quote's `>`, a list item's marker
 * and the indent.
 */
function wordsStart(reading: SourceReading, lines: Lines, line: number) {
  const item = itemAt(reading, lines, line);
  let at =
    item && lines.of(item.from) === line
      ? item.contentFrom
      : lines.start(line) + (QUOTES.exec(lines.at(line))?.[0].length ?? 0);
  const end = lines.end(line);
  while (at < end && (reading.text[at] === " " || reading.text[at] === "\t"))
    at++;
  return at;
}

type HeadingSyntax = {
  level: number;
  /** An ATX heading: its `#` run, where its words start, its closing run. */
  hashes: {
    from: number;
    to: number;
    words: number;
    closing: number | null;
  } | null;
  /** A setext heading: its first line and the line under it. */
  setext: { first: number; underline: number } | null;
};

// A setext heading's underline, past the line's quote markers and indent.
const UNDERLINE = /^(=+|-+)[ \t]*$/;

/** The heading a line is part of, as the page reads it, or null. */
function headingOf(
  reading: SourceReading,
  lines: Lines,
  line: number,
): HeadingSyntax | null {
  const isHeading = (each: number) =>
    Boolean(reading.lines.get(each)?.has("heading"));
  if (!isHeading(line)) return null;
  const { text } = reading;
  const atx = (each: number) => {
    const start = wordsStart(reading, lines, each);
    const hashes = /^#{1,6}(?=[ \t]|$)/.exec(
      text.slice(start, lines.end(each)),
    );
    if (!hashes) return null;
    const to = start + hashes[0].length;
    const rest = text.slice(to, lines.end(each));
    const words = to + (/^[ \t]*/.exec(rest)?.[0].length ?? 0);
    const closing = /[ \t]+#+[ \t]*$/.exec(rest);
    return {
      from: start,
      to,
      words,
      closing: closing ? Math.max(to + closing.index, words) : null,
    };
  };
  const hashes = atx(line);
  if (hashes) return { level: hashes.to - hashes.from, hashes, setext: null };
  const underlined = (each: number) =>
    UNDERLINE.exec(lines.at(each).replace(LEAD, ""));
  for (let underline = line; underline < lines.count; underline++) {
    if (!isHeading(underline)) break;
    const found = underlined(underline);
    if (!found) continue;
    let first = underline;
    while (
      first - 1 >= 0 &&
      isHeading(first - 1) &&
      !underlined(first - 1) &&
      !atx(first - 1)
    )
      first--;
    if (first === underline) break;
    return {
      level: found[1][0] === "=" ? 1 : 2,
      hashes: null,
      setext: { first, underline },
    };
  }
  return null;
}

/**
 * The level of the heading the offset is in (1 to 6), or 0 when it is in
 * none: for the heading menu's tick and the fill of its button.
 */
export function headingLevelAt(reading: SourceReading, offset: number) {
  const lines = linesOf(reading);
  return headingOf(reading, lines, lines.of(offset))?.level ?? 0;
}

/**
 * The heading menu's choice for the line of the caret (the first line of a
 * selection): `#` as many times as the level, and a space, at the start of
 * its words. A heading of another level changes level; choosing its own
 * level, or 0, makes it a paragraph again; a heading underlined with `===`
 * or `---` takes the `#` instead (its lines joined, as a `#` heading holds
 * one), or loses its underline. Null in code.
 */
export function setHeading(
  state: EditorState,
  level: number,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const lines = linesOf(reading);
  const { from, to, first } = selected(state, lines);
  if (codeBlockAt(codeBlocksOf(reading, lines), first)) return null;
  const heading = headingOf(reading, lines, first);
  const hashes = "#".repeat(level);
  const changes: Change[] = [];
  if (heading?.hashes) {
    const syntax = heading.hashes;
    if (level === 0 || level === heading.level) {
      changes.push({ from: syntax.from, to: syntax.words, insert: "" });
      if (syntax.closing !== null)
        changes.push({
          from: syntax.closing,
          to: lines.end(first),
          insert: "",
        });
    } else changes.push({ from: syntax.from, to: syntax.to, insert: hashes });
  } else if (heading?.setext) {
    const { first: top, underline } = heading.setext;
    if (level !== 0 && level !== heading.level) {
      const at = wordsStart(reading, lines, top);
      changes.push({ from: at, to: at, insert: `${hashes} ` });
      for (let line = top + 1; line < underline; line++)
        changes.push({
          from: lines.end(line - 1),
          to: wordsStart(reading, lines, line),
          insert: " ",
        });
    }
    changes.push({
      from: lines.end(underline - 1),
      to: lines.end(underline),
      insert: "",
    });
  } else {
    if (level === 0) return null;
    const at = wordsStart(reading, lines, first);
    changes.push({ from: at, to: at, insert: `${hashes} ` });
  }
  return applyChanges(state, reading.text, changes, carried(state, from, to));
}

/**
 * A block put into the text as a block of its own: on a blank line, there;
 * otherwise after the line of the caret (the last line of a selection, and
 * past the end of a code block the caret is in), never splitting a line.
 * A blank line keeps it apart from its neighbours where none is there, so
 * a `---` never underlines the line above it into a heading. `select`
 * gives the words in `block` to select, to type over; otherwise the caret
 * goes after it.
 */
export function insertBlock(
  state: EditorState,
  block: string,
  select?: readonly [number, number] | null,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const lines = linesOf(reading);
  const { last } = selected(state, lines);
  const code = codeBlockAt(codeBlocksOf(reading, lines), last);
  const line = code ? code.last : last;
  const apart = (neighbour: number) =>
    neighbour >= 0 && neighbour < lines.count && !lines.blank(neighbour)
      ? "\n"
      : "";
  const after = apart(line + 1);
  let change: Change;
  let at: number;
  if (!code && lines.blank(line)) {
    const before = apart(line - 1);
    at = lines.start(line) + before.length;
    change = {
      from: lines.start(line),
      to: lines.end(line),
      insert: before + block + after,
    };
  } else {
    const before = lines.blank(line) ? "\n" : "\n\n";
    at = lines.end(line) + before.length;
    change = {
      from: lines.end(line),
      to: lines.end(line),
      insert: before + block + after,
    };
  }
  const [anchor, head] = select
    ? [at + select[0], at + select[1]]
    : [at + block.length, at + block.length];
  return applyChanges(state, reading.text, [change], () => [anchor, head]);
}

/**
 * The lines selected put inside a wrapper (a callout's `:::info` and `:::`,
 * a region's tags): `open` on a line before them and `close` on a line
 * after, apart from the lines around by a blank line, the lines staying
 * selected. With nothing selected, a new wrapper holding `placeholder`,
 * selected to type over, as a block (`insertBlock`).
 */
export function wrapLines(
  state: EditorState,
  open: string,
  close: string,
  placeholder: string,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const lines = linesOf(reading);
  const { from, to, first, last, empty } = selected(state, lines);
  if (empty) {
    const at = open.length + 1;
    return insertBlock(state, `${open}\n${placeholder}\n${close}`, [
      at,
      at + placeholder.length,
    ]);
  }
  const before = first > 0 && !lines.blank(first - 1) ? "\n" : "";
  const after = last + 1 < lines.count && !lines.blank(last + 1) ? "\n" : "";
  return applyChanges(
    state,
    reading.text,
    [
      {
        from: lines.start(first),
        to: lines.start(first),
        insert: `${before}${open}\n`,
      },
      {
        from: lines.end(last),
        to: lines.end(last),
        insert: `\n${close}${after}`,
        trailing: true,
      },
    ],
    carried(state, from, to),
  );
}

/**
 * A code block on or off. In a fenced block, its two fences go, a list
 * item's marker before the first staying (an indented block has none, and
 * is left as it is). Elsewhere the lines
 * selected, or the caret's line, are fenced with backticks, one more than
 * the longest run inside so none of them closes it, after the quote markers
 * the lines share; on a blank line with nothing selected, a new block holds
 * `placeholder`, selected to type over.
 */
export function toggleCodeFence(
  state: EditorState,
  placeholder = "",
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text } = reading;
  const lines = linesOf(reading);
  const { from, to, first, last, empty } = selected(state, lines);
  const block = codeBlockAt(codeBlocksOf(reading, lines), first);
  if (block) {
    if (!block.fence) return null;
    const hollow = block.closed && block.last === block.first + 1;
    // A list item's marker before the fence is on that line alone, so it
    // stays: the fence goes up to the code under it, which becomes the
    // item's first line. (A quote's `>` is on every line, and goes with
    // the fence's.)
    const before = text.slice(lines.start(block.first), block.from);
    if (before.replace(QUOTES, "").trim()) {
      const next = block.first + 1;
      let end = lines.end(block.first);
      if (hollow) end = lines.end(block.last);
      else if (next <= block.last)
        end =
          block.codeFrom ??
          lines.start(next) + (LEAD.exec(lines.at(next))?.[0].length ?? 0);
      const changes: Change[] = [{ from: block.from, to: end, insert: "" }];
      if (block.closed && !hollow)
        changes.push(removeLines(lines, block.last, block.last));
      return applyChanges(state, text, changes, carried(state, from, to));
    }
    const changes = hollow
      ? [removeLines(lines, block.first, block.last)]
      : [
          removeLines(lines, block.first, block.first),
          ...(block.closed ? [removeLines(lines, block.last, block.last)] : []),
        ];
    return applyChanges(state, text, changes, carried(state, from, to));
  }
  if (empty && lines.blank(first))
    return insertBlock(state, `\`\`\`\n${placeholder}\n\`\`\``, [
      4,
      4 + placeholder.length,
    ]);
  const body = text.slice(lines.start(first), lines.end(last));
  const longest = Math.max(
    0,
    ...Array.from(body.matchAll(/`+/g), ([run]) => run.length),
  );
  const fence = "`".repeat(Math.max(3, longest + 1));
  const prefixes = new Set<string>();
  for (let line = first; line <= last; line++)
    prefixes.add(QUOTES.exec(lines.at(line))?.[0] ?? "");
  const prefix = prefixes.size === 1 ? [...prefixes][0] : "";
  return applyChanges(
    state,
    text,
    [
      {
        from: lines.start(first),
        to: lines.start(first),
        insert: `${prefix}${fence}\n`,
      },
      {
        from: lines.end(last),
        to: lines.end(last),
        insert: `\n${prefix}${fence}`,
        trailing: true,
      },
    ],
    carried(state, from, to),
  );
}

/** The width an item's words start at past its marker, as Markdown counts. */
function markerWidth(text: string, item: ListItemReading) {
  const gap =
    /^[ \t]*/.exec(text.slice(item.from + item.bullet.length))?.[0].length ?? 0;
  return item.bullet.length + (gap < 1 || gap > 4 ? 1 : gap);
}

/**
 * The lines selected with words indented one step, or one step less (a
 * blank line is left as it is), after their quote markers. A step is two
 * spaces, except for a list item: indented, it goes under the item above
 * it, so the step is that item's marker width (three for `1. `); taken
 * back, it goes to its parent's indent. Every line moves by the first
 * line's step, so the lines keep their places under one another.
 */
export function indentLines(
  state: EditorState,
  direction: 1 | -1,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text } = reading;
  const lines = linesOf(reading);
  const { from, to, first, last } = selected(state, lines);
  const acted: number[] = [];
  for (let line = first; line <= last; line++)
    if (!lines.blank(line)) acted.push(line);
  if (!acted.length) return null;

  const items = [...reading.listItems].sort(
    (one, other) => one.from - other.from,
  );
  const head = items.filter((item) => lines.of(item.from) === acted[0]).at(-1);
  let step = 2;
  if (head) {
    const before = items.filter((item) => item.from < head.from);
    if (direction > 0) {
      for (const other of before.reverse()) {
        if (other.prefix.length < head.prefix.length) break;
        if (other.prefix !== head.prefix) continue;
        // Its sibling only if nothing but blank lines stands between them.
        if (!text.slice(other.to, lines.start(acted[0])).trim())
          step = markerWidth(text, other);
        break;
      }
    } else {
      const parent = before.findLast(
        (item) =>
          item.prefix.length < head.prefix.length && item.to >= head.from,
      );
      if (parent) step = Math.max(1, head.prefix.length - parent.prefix.length);
    }
  }

  const changes: Change[] = [];
  for (const line of acted) {
    const quotes = QUOTES.exec(lines.at(line))?.[0] ?? "";
    const at = lines.start(line) + quotes.length;
    if (direction > 0) {
      changes.push({ from: at, to: at, insert: " ".repeat(step) });
      continue;
    }
    const rest = lines.at(line).slice(quotes.length);
    const width = rest.startsWith("\t")
      ? 1
      : Math.min(step, /^ */.exec(rest)?.[0].length ?? 0);
    if (width) changes.push({ from: at, to: at + width, insert: "" });
  }
  return applyChanges(state, text, changes, carried(state, from, to));
}

/**
 * Text written in place of the selection, as typing it would write it,
 * the words `select` gives selected to type over, or the caret after it.
 */
export function writeInline(
  state: EditorState,
  text: string,
  select?: readonly [number, number] | null,
): Transaction | null {
  const from = offsetOf(state.doc, state.selection.from);
  const to = offsetOf(state.doc, state.selection.to);
  return writeAt(state, from, to, text, select);
}

/** `writeInline` over the characters `from` to `to` of the text. */
function writeAt(
  state: EditorState,
  from: number,
  to: number,
  text: string,
  select?: readonly [number, number] | null,
) {
  return applyChanges(
    state,
    sourceText(state.doc),
    [{ from, to, insert: text }],
    () =>
      select
        ? [from + select[0], from + select[1]]
        : [from + text.length, from + text.length],
  );
}

/**
 * The mention tool: an `@` where the people list opens, as if typed, with
 * a space before it when it would touch a word (an `@` after a letter is an
 * address, not a mention). A selection stays, after the `@`, as the name
 * being looked for, the caret at its end.
 */
export function typeMention(state: EditorState): Transaction | null {
  const { $from } = state.selection;
  const before = $from.parent.textBetween(
    Math.max(0, $from.parentOffset - 1),
    $from.parentOffset,
  );
  const at = /[\p{L}\p{N}_@/.]/u.test(before) ? " @" : "@";
  const from = offsetOf(state.doc, state.selection.from);
  const to = offsetOf(state.doc, state.selection.to);
  return applyChanges(
    state,
    sourceText(state.doc),
    [{ from, to: from, insert: at }],
    () => [to + at.length, to + at.length],
  );
}

const FORMAT_TOOLS: Record<SpanFormat, RichTool> = {
  strong: "bold",
  emphasis: "italic",
  strike: "strikethrough",
  code: "code",
  spoiler: "spoiler",
};

const ITEM_TOOLS: Record<Exclude<LineFormat, "quote">, RichTool> = {
  bullet: "ul",
  ordered: "ol",
  task: "checklist",
};

/**
 * Whether a selection from `from` to `to` is on what runs from `start` to
 * `end` (a link, a game shortcode): a caret inside it, not at its edges,
 * where typing goes on beside it; a selection within it, the whole of it
 * included.
 */
function onRange(from: number, to: number, start: number, end: number) {
  return from === to ? start < from && from < end : start <= from && to <= end;
}

/**
 * The bar's pressed buttons for an offset (and the end of a selection):
 * bold, italic, strikethrough, code and spoiler when it is inside such a
 * run's words; link when it is on a link; a list kind when its line
 * belongs to an item of that kind (the innermost); quote when its line is
 * quoted; code block when its line is a code block's. Over a reading, so
 * the bar can be drawn from the one already drawn.
 */
export function activeTools(
  reading: SourceReading,
  offset: number,
  to = offset,
): Partial<Record<RichTool, boolean>> {
  const on: Partial<Record<RichTool, boolean>> = {};
  for (const span of reading.spans)
    if (offset >= span.innerFrom && to <= span.innerTo)
      on[FORMAT_TOOLS[span.format]] = true;
  if (reading.links.some((link) => onRange(offset, to, link.from, link.to)))
    on.link = true;
  const lines = linesOf(reading);
  const line = lines.of(offset);
  const item = itemAt(reading, lines, line);
  if (item) on[ITEM_TOOLS[itemFormat(item)]] = true;
  if (reading.lines.get(line)?.has("quote")) on.quote = true;
  if (codeBlockAt(codeBlocksOf(reading, lines), line)) on.codeblock = true;
  return on;
}

/** What a tool's form gave (an address, words, a width) or the games picked. */
export type ToolValues = {
  url?: string;
  /** A link's words, or a picture's description. */
  text?: string;
  /** A picture's width in pixels. */
  width?: string;
  games?: readonly PickedGame[];
};

/** A tool's text, the words in it to select, and how it goes in. */
export type ToolSource = {
  text: string;
  /** The words to select so typing replaces them, as offsets in `text`. */
  select: readonly [number, number] | null;
  /** A block of its own (`insertBlock`), or in place of the selection. */
  block: boolean;
};

/** The shortcode each game tool writes. */
export const GAME_TOOL_KINDS: Partial<Record<RichTool, GameShortcodeKind>> = {
  game: "card",
  gamemini: "mini",
  gamegrid: "grid",
  gamegridauto: "grid-auto",
};

const SPAN_TOOLS: Partial<Record<RichTool, SpanFormat>> = {
  bold: "strong",
  italic: "emphasis",
  strikethrough: "strike",
  code: "code",
  spoiler: "spoiler",
};

const LINE_TOOLS: Partial<Record<RichTool, LineFormat>> = {
  ul: "bullet",
  ol: "ordered",
  checklist: "task",
  quote: "quote",
};

/** The words a new code block holds until someone writes over them. */
const codeWords = (lang: UiLang) =>
  tri(lang, "código aqui", "code here", "código aquí");

/** A wrapper's opening and closing lines, and the words a new one holds. */
function wrapperOf(tool: RichTool, lang: UiLang) {
  switch (tool) {
    case "alert":
      return {
        open: ":::info",
        close: ":::",
        placeholder: tri(
          lang,
          "Texto do alerta",
          "Alert text",
          "Texto del aviso",
        ),
      };
    // A blank line inside the tags, or the page reads the Markdown in them
    // as the tag's HTML.
    case "center":
    case "desktop":
    case "mobile":
      return {
        open: `<${tool}>\n`,
        close: `\n</${tool}>`,
        placeholder: tri(lang, "texto", "text", "texto"),
      };
    default:
      return null;
  }
}

/** A value inside an HTML attribute's quotes. */
const attribute = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** An address without a space or an angle bracket, which would end it. */
const encoded = (url: string) =>
  url.replace(/[\s<>]/g, (character) => encodeURIComponent(character));

/**
 * An address as a link's destination, in angle brackets when it holds a
 * parenthesis, which would end it early.
 */
function destination(url: string) {
  const safe = encoded(url);
  return /[()]/.test(safe) ? `<${safe}>` : safe;
}

/**
 * Whether the page links an address written bare, a space or a line's edge
 * on both sides of it: a web one with nothing in it that would end it.
 */
const linksBare = (href: string) =>
  /^https?:\/\//i.test(href) && !/[\s<>()]/.test(href);

/**
 * The text a tool writes from what its form gave, in the reader's language
 * where it holds words to type over; null for a tool that edits what is
 * there instead (the formats, the lists, the quote, the mention) or for a
 * form that gave nothing to write.
 *
 * - A link: `[words](address)`, or the address alone with no words, in
 *   angle brackets where the page would not link it bare: an address that
 *   is not a web one, or one not `apart` (a space or a line's edge on both
 *   sides of where it goes), which would take a word it touches.
 * - A picture: `![description](address)`; with a size, or covered, the
 *   page's HTML tag, the width only where the dialect's page keeps one.
 * - A YouTube address alone, on its own line, where the page draws a player.
 * - The games' shortcode (`!game(slug)`, `!game:grid(a, b+)`).
 * - The blocks of the "+" menu, as the Markdown editor wrote them.
 */
export function toolSource(
  tool: RichTool,
  lang: UiLang,
  values: ToolValues,
  dialect: DialectName,
  apart = true,
): ToolSource | null {
  const url = values.url?.trim() ?? "";
  const words = values.text?.trim() ?? "";
  const width = values.width?.trim() ?? "";
  const inline = (text: string): ToolSource => ({
    text,
    select: null,
    block: false,
  });
  const block = (text: string, placeholder?: string): ToolSource => {
    const at = placeholder ? text.indexOf(placeholder) : -1;
    return {
      text,
      select: placeholder && at !== -1 ? [at, at + placeholder.length] : null,
      block: true,
    };
  };
  const picture = (tag: "img" | "spoilerimg", sized: boolean) =>
    `<${tag} src="${attribute(url)}"${words ? ` alt="${attribute(words)}"` : ""}${
      sized && /^\d+$/.test(width) ? ` width="${width}"` : ""
    } />`;

  const kind = GAME_TOOL_KINDS[tool];
  if (kind)
    return values.games?.length
      ? inline(gameShortcode(kind, slugsRawOf(values.games)))
      : null;
  const wrapper = wrapperOf(tool, lang);
  if (wrapper)
    return block(
      `${wrapper.open}\n${wrapper.placeholder}\n${wrapper.close}`,
      wrapper.placeholder,
    );
  switch (tool) {
    case "link": {
      const href = linkAddress(url);
      if (!href) return null;
      if (words) return inline(`[${words}](${destination(href)})`);
      return inline(apart && linksBare(href) ? href : `<${encoded(href)}>`);
    }
    case "image":
      return url ? inline(`![${words}](${destination(url)})`) : null;
    case "imagesize":
      return url ? block(picture("img", true)) : null;
    case "spoilerimage":
      return url
        ? block(picture("spoilerimg", DIALECTS[dialect].imageSize))
        : null;
    case "youtube":
      return url ? block(url) : null;
    case "hr":
      return block("---");
    case "codeblock": {
      const code = codeWords(lang);
      return block(`\`\`\`\n${code}\n\`\`\``, code);
    }
    case "details": {
      const title = tri(
        lang,
        "Título da seção",
        "Section title",
        "Título de la sección",
      );
      const text = tri(lang, "texto", "text", "texto");
      return block(
        `<details>\n<summary>${title}</summary>\n\n${text}\n\n</details>`,
        title,
      );
    }
    case "table": {
      const column = tri(lang, "Coluna", "Column", "Columna");
      const cell = tri(lang, "dado", "data", "dato");
      return block(
        `| ${column} 1 | ${column} 2 |\n| --- | --- |\n| ${cell} | ${cell} |`,
        `${column} 1`,
      );
    }
    // Each language's words in that language; the reader's are selected.
    case "lang":
      return block(
        "<pt>\n\nTexto em português\n\n</pt>\n\n<en>\n\nEnglish text\n\n</en>\n\n<es>\n\nTexto en español\n\n</es>",
        tri(lang, "Texto em português", "English text", "Texto en español"),
      );
    case "theme": {
      const dark = tri(
        lang,
        "Aparece no tema escuro",
        "Shows on the dark theme",
        "Aparece en el tema oscuro",
      );
      const light = tri(
        lang,
        "Aparece no tema claro",
        "Shows on the light theme",
        "Aparece en el tema claro",
      );
      return block(
        `<dark>\n\n${dark}\n\n</dark>\n\n<light>\n\n${light}\n\n</light>`,
        dark,
      );
    }
    default:
      return null;
  }
}

/**
 * What a tool of the bar or the "+" menu does to the text, as one
 * transaction (null when nothing changes, or when a form tool was given
 * nothing): the formats through `toggleFormat`, the lists and the quote
 * through `toggleLines`, the code block through `toggleCodeFence`, the
 * callout and the regions through `wrapLines`, the mention through
 * `typeMention`, and the rest as `toolSource` writes them. A link's words
 * and a picture's description are the selection when the form gave none.
 */
export function toolEdit(
  state: EditorState,
  tool: RichTool,
  {
    lang,
    dialect,
    values = {},
  }: { lang: UiLang; dialect: DialectName; values?: ToolValues },
): Transaction | null {
  const span = SPAN_TOOLS[tool];
  if (span) return toggleFormat(state, span);
  const line = LINE_TOOLS[tool];
  if (line) return toggleLines(state, line);
  if (tool === "mention") return typeMention(state);
  if (tool === "codeblock") return toggleCodeFence(state, codeWords(lang));
  const wrapper = wrapperOf(tool, lang);
  if (wrapper)
    return wrapLines(state, wrapper.open, wrapper.close, wrapper.placeholder);

  const text = sourceText(state.doc);
  let from = offsetOf(state.doc, state.selection.from);
  let to = offsetOf(state.doc, state.selection.to);
  let given = values;
  if ((tool === "link" || tool === "image") && !values.text?.trim()) {
    // The words selected, without the spaces at their edges, which stay
    // where they are.
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    given = { ...values, text: text.slice(from, to) };
  }
  const edge = (character: string | undefined) =>
    character === undefined || /\s/.test(character);
  const source = toolSource(
    tool,
    lang,
    given,
    dialect,
    edge(text[from - 1]) && edge(text[to]),
  );
  if (!source) return null;
  return source.block
    ? insertBlock(state, source.text, source.select)
    : writeAt(state, from, to, source.text, source.select);
}

/**
 * What the selection is on among a reading's links or games (`onRange`),
 * read as the text is now, with the selection's offsets.
 */
function under<T extends { from: number; to: number }>(
  state: EditorState,
  among: (reading: SourceReading) => readonly T[],
) {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const from = offsetOf(state.doc, state.selection.from);
  const to = offsetOf(state.doc, state.selection.to);
  const found = among(reading).find((each) =>
    onRange(from, to, each.from, each.to),
  );
  return found ? { reading, found, from, to } : null;
}

// An e-mail address, which the page links with `mailto:` when it is
// written alone (`<ana@example.com>`, or bare).
const EMAIL = /^[^\s@/:<>]+@[^\s@/:<>]+$/;

/**
 * A link's address as the form shows it: as written, with the `mailto:`
 * the page adds to an e-mail address written alone, so saving it unchanged
 * keeps it an e-mail one.
 */
function shownAddress(text: string, link: LinkReading) {
  const written = text.slice(link.urlFrom, link.urlTo);
  return link.wordsFrom === null && EMAIL.test(written)
    ? `mailto:${written}`
    : written;
}

/** A link the selection is on, and its address as the form shows it. */
export type LinkUnder = LinkReading & { url: string };

/**
 * The link the selection is on, for the link form to edit (Ctrl+K and the
 * bar's button), or null off a link.
 */
export function linkAt(state: EditorState): LinkUnder | null {
  const at = under(state, (reading) => reading.links);
  if (!at) return null;
  return { ...at.found, url: shownAddress(at.reading.text, at.found) };
}

/**
 * The link form's Save on a link already there: its address replaced, the
 * rest as written. In an inline link's parentheses it is written as a new
 * link's (`destination`); between an autolink's angle brackets, encoded as
 * they need; an address written alone stays bare where the page links it
 * bare, and goes in angle brackets otherwise. Null off a link, or when the
 * address is the one there.
 */
export function replaceLink(
  state: EditorState,
  url: string,
): Transaction | null {
  const at = under(state, (reading) => reading.links);
  if (!at) return null;
  const { found: link, reading } = at;
  const { text } = reading;
  const href = linkAddress(url);
  if (!href || href === linkAddress(shownAddress(text, link))) return null;
  let from = link.urlFrom;
  let to = link.urlTo;
  let insert: string;
  if (link.wordsFrom !== null) {
    // An address in angle brackets is replaced with them.
    if (text[from - 1] === "<" && text[to] === ">") {
      from -= 1;
      to += 1;
    }
    insert = destination(href);
  } else if (text[link.from] === "<") insert = encoded(href);
  else insert = linksBare(href) ? href : `<${encoded(href)}>`;
  return applyChanges(
    state,
    text,
    [{ from, to, insert }],
    carried(state, at.from, at.to),
  );
}

/**
 * The link form's Remove: an inline link's brackets and address taken out,
 * its words left as they are. Null off a link, and on an address written
 * alone, whose words are the address: written bare, the page would link it
 * again, so the form offers no Remove there.
 */
export function unlink(state: EditorState): Transaction | null {
  const at = under(state, (reading) => reading.links);
  if (!at) return null;
  const { found: link } = at;
  if (link.wordsFrom === null || link.wordsTo === null) return null;
  return applyChanges(
    state,
    at.reading.text,
    [
      { from: link.from, to: link.wordsFrom, insert: "" },
      { from: link.wordsTo, to: link.to, insert: "" },
    ],
    carried(state, at.from, at.to),
  );
}

/** A game shortcode the selection is on, and the games it names. */
export type GameUnder = GameReading & { games: PickedGame[] };

/**
 * The game shortcode the selection is on, for the game picker to open
 * with its games. Null off one (and always outside a showcase, whose page
 * alone reads them).
 */
export function gameAt(state: EditorState): GameUnder | null {
  const at = under(state, (reading) => reading.games);
  if (!at) return null;
  const { found: game, reading } = at;
  return {
    ...game,
    games: gamesOf(reading.text.slice(game.slugsFrom, game.slugsTo)),
  };
}

/** Whether a game shortcode of this kind names several games: a grid. */
export function takesSeveralGames(kind: GameShortcodeKind) {
  return kind === "grid" || kind === "grid-auto";
}

/**
 * The kind a game tool's picker writes a shortcode the caret is on again
 * as: the tool's own, so a grid chosen over a card makes it a grid, except
 * a card's or a mini card's over a grid, which stays a grid. A card's
 * picker takes the first game tapped and shows none, so one tap would put
 * that game in place of all the grid's and its crown, with nothing on
 * screen saying a grid was being edited.
 */
export function gameEditKind(
  tool: GameShortcodeKind,
  under: GameShortcodeKind,
): GameShortcodeKind {
  return takesSeveralGames(under) && !takesSeveralGames(tool) ? under : tool;
}

/**
 * The game picker's answer on a shortcode already there: the whole
 * shortcode written again as `kind` (`gameEditKind`) with these games, the
 * caret after it. Null off a shortcode, with no game, or when nothing would
 * change.
 */
export function replaceGame(
  state: EditorState,
  kind: GameShortcodeKind,
  games: readonly PickedGame[],
): Transaction | null {
  const at = under(state, (reading) => reading.games);
  if (!at || !games.length) return null;
  return writeAt(
    state,
    at.found.from,
    at.found.to,
    gameShortcode(kind, slugsRawOf(games)),
  );
}
