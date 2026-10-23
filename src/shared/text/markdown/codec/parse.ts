import { blankLineSpacers, markOffset } from "../compact";
import { DIALECTS, type DialectName } from "../dialects";
import { CODE_PATTERN, spoilerRanges } from "../spoiler-syntax";
import type { RichDoc, RichNode } from "./document";
import { OPENING_MARK, writeFreshDocument } from "./fresh";
import { normalizeDocument } from "./normalize";
import { drawnKey, readPiece, type Piece } from "./piece";
import { blockParser, rendererOf, treeKey, type HastNode } from "./reading";
import { reportCodecFailure } from "./report";
import { writtenMarker } from "./write";

/**
 * Parsing (docs/architecture/rich-text.md, section 2, "Parsing"): a text cut
 * into pieces of whole blocks, each piece read through the page's own steps
 * and mapped to the editor's blocks, or kept as a source atom holding its
 * exact text. Internal to the codec; `markdown-codec.ts` is the API.
 *
 * 1. remark-parse, with the dialect's syntax, gives the top-level blocks and
 *    where each one is in the text.
 * 2. Blocks that must be read together are merged: the blocks a spoiler or a
 *    piece of code runs across (the page reads both before Markdown does),
 *    and an HTML element with what it holds until its closing tag. Then the
 *    pieces, each read alone, are checked against the whole text read at
 *    once, and merged further where they read differently.
 * 3. Each piece is mapped. A piece that holds a reference or a definition,
 *    that the sanitizer would change, or that has something the dialect has
 *    no node for, stays as its source.
 * 4. With `validate`, each mapped piece is written fresh and must draw as it
 *    did; the whole text written fresh must too, or the piece it went wrong
 *    on stays as its source. This is what makes editing safe: any piece the
 *    editor shows as nodes can be written back drawing the same.
 * 5. The gaps between pieces become empty paragraphs, one per blank-line
 *    spacer (a run of n line breaks is n - 2 of them).
 */

type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  ordered?: boolean | null;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
};

type Range = {
  from: number;
  to: number;
  /** Holds a reference or a definition: kept as source. */
  refs: boolean;
  html: string[];
};

/** A piece of the text as parsed. */
export type ParsedPiece = {
  from: number;
  to: number;
  /** Its top-level blocks, ids included. */
  blocks: RichNode[];
  /** The list markers of its first and last block, when they are lists. */
  firstMarker: string | null;
  lastMarker: string | null;
};

export type ParsedText = {
  text: string;
  dialect: DialectName;
  doc: RichDoc;
  pieces: ParsedPiece[];
  /** The text before the first piece and after the last. */
  leading: string;
  trailing: string;
  leadingSpacers: number;
  trailingSpacers: number;
  /** Between piece i and i + 1. */
  gaps: string[];
  gapSpacers: number[];
  /** The steps threw: the whole text is one source atom (`parseText`). */
  failed?: true;
};

const REFERENCES = new Set([
  "linkReference",
  "imageReference",
  "footnoteReference",
  "definition",
  "footnoteDefinition",
]);

function walk(node: MdNode, visit: (node: MdNode) => void) {
  visit(node);
  node.children?.forEach((child) => walk(child, visit));
}

function blockRanges(text: string, dialect: DialectName): Range[] {
  const tree = blockParser(dialect).parse(text) as MdNode;
  // A byte order mark that opens the text is not in micromark's offsets:
  // counted back in, it stays in the leading text and every slice is whole.
  const shift = markOffset(text);
  return (tree.children ?? []).flatMap((child) => {
    const start = child.position?.start?.offset;
    const end = child.position?.end?.offset;
    if (start === undefined || end === undefined) return [];
    const from = start + shift;
    const to = end + shift;
    let refs = false;
    const html: string[] = [];
    walk(child, (node) => {
      if (REFERENCES.has(node.type)) refs = true;
      if (node.type === "html") html.push(node.value ?? "");
    });
    return [{ from, to, refs, html }];
  });
}

const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);
// Elements HTML closes by itself when the next block starts.
const SELF_ENDING = new Set([
  "p",
  "li",
  "dt",
  "dd",
  "option",
  "optgroup",
  "tr",
  "td",
  "th",
  "thead",
  "tbody",
  "tfoot",
  "colgroup",
  "rp",
  "rt",
]);
const TAG = /<(\/?)([A-Za-z][A-Za-z0-9-]*)\b[^>]*?(\/?)>/g;

/**
 * Which neighbouring ranges must be read together: `linked[i]` joins range i
 * to range i + 1.
 */
function linkRanges(text: string, ranges: Range[], dialect: DialectName) {
  const linked = ranges.map(() => false);
  const span = (from: number, to: number) => {
    let first = -1;
    let last = -1;
    ranges.forEach((range, index) => {
      if (range.to > from && range.from < to) {
        if (first < 0) first = index;
        last = index;
      }
    });
    for (let index = first; index >= 0 && index < last; index++)
      linked[index] = true;
  };
  const renderer = rendererOf(dialect);
  if (renderer !== "compact" || DIALECTS[dialect].marks.includes("spoiler"))
    for (const [from, to] of spoilerRanges(text)) span(from, to);
  for (const match of text.matchAll(new RegExp(CODE_PATTERN.source, "g")))
    span(match.index, match.index + match[0].length);
  if (renderer !== "compact") {
    // An element the author opened stays open across blocks until closed.
    const open: string[] = [];
    ranges.forEach((range, index) => {
      for (const html of range.html)
        for (const tag of html.matchAll(TAG)) {
          const name = tag[2].toLowerCase();
          if (VOID.has(name) || SELF_ENDING.has(name)) continue;
          if (tag[1]) {
            const at = open.lastIndexOf(name);
            if (at >= 0) open.splice(at);
          } else if (!(tag[3] && name === "spoilerimg")) open.push(name);
        }
      if (open.length && index < ranges.length - 1) linked[index] = true;
    });
  }
  if (!DIALECTS[dialect].multiline) linked.fill(true);
  return linked;
}

type Draft = { from: number; to: number; refs: boolean; piece?: Piece };

function mergeDrafts(ranges: Range[], linked: boolean[]) {
  const drafts: Draft[] = [];
  ranges.forEach((range, index) => {
    const last = drafts.at(-1);
    if (last && linked[index - 1]) {
      last.to = range.to;
      last.refs ||= range.refs;
    } else drafts.push({ from: range.from, to: range.to, refs: range.refs });
  });
  return drafts;
}

/**
 * The top of a tree before the sanitizer (which unwraps a review's footnotes
 * into the text): its elements and its words, footnotes left out.
 */
function topElements(tree: HastNode) {
  return (tree.children ?? []).filter(
    (child) =>
      !(child.type === "text" && !(child.value ?? "").trim()) &&
      !(
        child.tagName === "section" &&
        (child.properties?.dataFootnotes !== undefined ||
          (Array.isArray(child.properties?.className) &&
            child.properties.className.includes("footnotes")))
      ),
  );
}

type Top = { tag: string; key: string };

const topOf = (tree: HastNode): Top[] =>
  topElements(tree).map((element) => ({
    tag: `${element.type}:${element.tagName ?? ""}`,
    key: treeKey(element, "drop"),
  }));

const SPACER = treeKey({
  type: "element",
  tagName: "br",
  properties: {},
  children: [],
});

/**
 * The pieces, each read alone, counted off against the whole text read at
 * once: the index of the first piece that reads differently there, or -1.
 * A piece with references reads them only in the whole text, so its
 * elements are compared by tag alone.
 */
function firstMismatch(
  text: string,
  drafts: Draft[],
  dialect: DialectName,
  whole: Top[],
) {
  let at = 0;
  const spacer = () => whole[at++]?.key === SPACER;
  const compact = rendererOf(dialect) === "compact";
  if (!compact)
    for (
      let count = blankLineSpacers(text.slice(0, drafts[0].from));
      count;
      count--
    )
      if (!spacer()) return 0;
  for (let index = 0; index < drafts.length; index++) {
    const draft = drafts[index];
    if (index)
      for (
        let count = blankLineSpacers(
          text.slice(drafts[index - 1].to, draft.from),
        );
        count;
        count--
      )
        if (!spacer()) return index;
    for (const element of topOf(draft.piece!.reading.tree)) {
      const found = whole[at++];
      if (
        !found ||
        (draft.refs ? found.tag !== element.tag : found.key !== element.key)
      )
        return index;
    }
  }
  if (!compact)
    for (
      let count = blankLineSpacers(text.slice(drafts[drafts.length - 1].to));
      count;
      count--
    )
      if (!spacer()) return drafts.length - 1;
  return at === whole.length ? -1 : drafts.length - 1;
}

const pieceText = (text: string, draft: Draft) =>
  text.slice(draft.from, draft.to);

function read(text: string, draft: Draft, dialect: DialectName, index: number) {
  // Read alone, a piece would lose a byte order mark that opens it (micromark
  // drops one at the start); one more in front keeps it, as the whole text
  // reads it. Such a piece stays source (step 3).
  const source = pieceText(text, draft);
  draft.piece ??= readPiece(
    source.startsWith(OPENING_MARK) ? OPENING_MARK + source : source,
    dialect,
    `${index}.`,
  );
  return draft.piece;
}

const sourceBlock = (source: string): RichNode => ({
  type: "sourceBlock",
  attrs: { source },
});

export type ParseOptions = {
  /** Check that each piece written fresh draws as it did (step 4). */
  validate: boolean;
  /** Pieces that are exactly one of these texts stay source atoms. */
  keep?: ReadonlySet<string>;
};

/**
 * A text parsed into the editor's document, with what serializing needs.
 *
 * Should the steps throw on a text no test has met, the whole text is one
 * source atom (reported without the text, and marked `failed` for the
 * tests and the data check): the editor still opens it, and an untouched
 * save is the text as it was.
 */
export function parseText(
  text: string,
  dialect: DialectName,
  options: ParseOptions,
): ParsedText {
  try {
    return parsePieces(text, dialect, options);
  } catch (error) {
    reportCodecFailure(
      `Rich text parse failed (${dialect}), kept as source: ${error instanceof Error ? error.name : typeof error}`,
    );
    return wholeSource(text, dialect);
  }
}

/** The whole text as one source atom. */
function wholeSource(text: string, dialect: DialectName): ParsedText {
  const block: RichNode = {
    type: "sourceBlock",
    attrs: { source: text, srcId: "0.0" },
  };
  return {
    text,
    dialect,
    doc: { type: "doc", content: text ? [block] : [{ type: "paragraph" }] },
    pieces: text
      ? [
          {
            from: 0,
            to: text.length,
            blocks: [block],
            firstMarker: null,
            lastMarker: null,
          },
        ]
      : [],
    leading: "",
    trailing: "",
    leadingSpacers: 0,
    trailingSpacers: 0,
    gaps: [],
    gapSpacers: [],
    failed: true,
  };
}

function parsePieces(
  text: string,
  dialect: DialectName,
  { validate, keep }: ParseOptions,
): ParsedText {
  const ranges = blockRanges(text, dialect);
  const drafts = mergeDrafts(ranges, linkRanges(text, ranges, dialect));
  const compact = rendererOf(dialect) === "compact";

  if (drafts.length > 1) {
    const whole = topOf(readPiece(text, dialect, "whole.").reading.tree);
    for (;;) {
      drafts.forEach((draft, index) => read(text, draft, dialect, index));
      const mismatch = firstMismatch(text, drafts, dialect, whole);
      if (mismatch < 0) break;
      // Read it together with its neighbour and check again.
      const at = mismatch < drafts.length - 1 ? mismatch : mismatch - 1;
      if (at < 0) break;
      const [one, other] = drafts.splice(at, 2);
      drafts.splice(at, 0, {
        from: one.from,
        to: other.to,
        refs: one.refs || other.refs,
      });
      drafts.forEach((draft) => {
        delete draft.piece;
      });
      if (drafts.length === 1) break;
    }
  }

  // Step 3: map.
  const mapped = drafts.map((draft, index) => {
    const piece = read(text, draft, dialect, index);
    const source = pieceText(text, draft);
    let blocks = draft.refs || keep?.has(source) ? null : piece.blocks;
    if (blocks && !DIALECTS[dialect].multiline && blocks.length !== 1)
      blocks = null;
    // A piece that draws nothing (`|| ||`, a lone no-break space, an
    // unclosed `<!--`, a `<!DOCTYPE>`) has no block to show, and one that
    // opens with a byte order mark loses it when read alone: as source,
    // both keep their exact text.
    if (blocks && (!blocks.length || source.startsWith(OPENING_MARK)))
      blocks = null;
    return blocks;
  });

  // Step 4: written fresh, each piece draws as it did.
  if (validate) {
    drafts.forEach((draft, index) => {
      const blocks = mapped[index];
      // Spacers alone (an author's `<br />`) are written as blank lines,
      // which only the whole text can check.
      if (
        !blocks ||
        blocks.every((block) => block.type === "paragraph" && !block.content)
      )
        return;
      const written = writeFreshDocument(
        normalizeDocument(blocks, dialect),
        dialect,
        1,
      );
      if (
        !written.ok ||
        drawnKey(written.text, dialect) !== treeKey(draft.piece!.drawn)
      )
        mapped[index] = null;
    });
    if (drafts.length > 1) {
      const target = drawnKey(text, dialect);
      for (let round = 0; round < drafts.length; round++) {
        const blocks = drafts.flatMap((draft, index) => [
          ...(index ? gapParagraphs(text, drafts, index) : []),
          ...(mapped[index] ?? [sourceBlock(pieceText(text, draft))]),
        ]);
        const written = writeFreshDocument(
          normalizeDocument(blocks, dialect),
          dialect,
          1,
        );
        const drawn = drawnKey(written.text, dialect);
        if (drawn === target) break;
        const culprit = firstDifferentPiece(
          text,
          drafts,
          dialect,
          written.text,
        );
        if (culprit < 0 || !mapped[culprit]) {
          // Not one piece: keep every piece as its source.
          mapped.fill(null);
          break;
        }
        mapped[culprit] = null;
      }
    }
  }

  // Step 5: assemble, with the ids.
  const pieces: ParsedPiece[] = drafts.map((draft, index) => {
    const source = pieceText(text, draft);
    const blocks = (mapped[index] ?? [sourceBlock(source)]).map(
      (block, number) => ({
        ...block,
        attrs: { ...block.attrs, srcId: `${index}.${number}` },
      }),
    );
    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    return {
      from: draft.from,
      to: draft.to,
      blocks,
      firstMarker: writtenMarker(first, source),
      lastMarker:
        last === first
          ? writtenMarker(first, source)
          : lastListMarker(last, source),
    };
  });
  const leading = pieces.length ? text.slice(0, pieces[0].from) : text;
  const trailing = pieces.length
    ? text.slice(pieces[pieces.length - 1].to)
    : "";
  const leadingSpacers = compact ? 0 : blankLineSpacers(leading);
  const trailingSpacers =
    compact || !pieces.length ? 0 : blankLineSpacers(trailing);
  const gaps = pieces
    .slice(1)
    .map((piece, index) => text.slice(pieces[index].to, piece.from));
  const gapSpacers = gaps.map(blankLineSpacers);
  const spacers = (count: number) =>
    Array.from({ length: count }, () => ({ type: "paragraph" }) as RichNode);
  const content: RichNode[] = pieces.length
    ? [
        ...spacers(leadingSpacers),
        ...pieces.flatMap((piece, index) => [
          ...(index ? spacers(gapSpacers[index - 1]) : []),
          ...piece.blocks,
        ]),
        ...spacers(trailingSpacers),
      ]
    : spacers(leadingSpacers + 1);
  return {
    text,
    dialect,
    doc: { type: "doc", content },
    pieces,
    leading,
    trailing,
    leadingSpacers,
    trailingSpacers,
    gaps,
    gapSpacers,
  };
}

/** The spacers between piece `index - 1` and piece `index`. */
function gapParagraphs(text: string, drafts: Draft[], index: number) {
  return Array.from(
    {
      length: blankLineSpacers(
        text.slice(drafts[index - 1].to, drafts[index].from),
      ),
    },
    () => ({ type: "paragraph" }) as RichNode,
  );
}

/**
 * The piece a fresh writing of the whole text first draws differently: the
 * pieces' top elements counted off against the whole's.
 */
function firstDifferentPiece(
  text: string,
  drafts: Draft[],
  dialect: DialectName,
  written: string,
) {
  const original = topElements(readPiece(text, dialect, "a.").reading.tree).map(
    (one) => treeKey(one),
  );
  const fresh = topElements(readPiece(written, dialect, "b.").reading.tree).map(
    (one) => treeKey(one),
  );
  let differs = 0;
  while (differs < original.length && original[differs] === fresh[differs])
    differs++;
  // Which piece holds the element at `differs`.
  let counted =
    rendererOf(dialect) === "compact"
      ? 0
      : blankLineSpacers(text.slice(0, drafts[0].from));
  for (let index = 0; index < drafts.length; index++) {
    if (index)
      counted += blankLineSpacers(
        text.slice(drafts[index - 1].to, drafts[index].from),
      );
    counted += topElements(drafts[index].piece!.reading.tree).length;
    if (differs < counted) return index;
  }
  return drafts.length - 1;
}

/** The marker of a piece's last list, read from its text. */
function lastListMarker(node: RichNode, source: string) {
  if (
    node.type !== "bulletList" &&
    node.type !== "taskList" &&
    node.type !== "orderedList"
  )
    return null;
  const lines = source
    .split("\n")
    .filter((line) => /^\s*(?:[-*+]|\d+[.)])\s/.test(line));
  const line = lines.at(-1);
  return line ? writtenMarker(node, line) : null;
}

export type { MdNode };
