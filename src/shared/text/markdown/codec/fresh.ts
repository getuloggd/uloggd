import { DIALECTS, type DialectName } from "../dialects";
import { canonical } from "./canonical";
import type { RichNode } from "./document";
import { textblocks } from "./from-tree";
import { meaningKey } from "./meaning";
import { normalizeDocument } from "./normalize";
import { readPiece } from "./piece";
import {
  freeMarker,
  listFamily,
  spoilerJoins,
  writeBlock,
  type WriteMode,
} from "./write";

/**
 * Blocks written fresh and checked one unit at a time
 * (docs/architecture/rich-text.md, section 2, "Serializing" (c) and the
 * fallbacks of (d)). A unit is one block, or the paragraphs one spoiler runs
 * across. It is written with its text as typed, read back, and written
 * again with the text of the blocks that read differently escaped, then all
 * of it, then (where the dialect reads HTML) with its marks as HTML tags.
 * Internal to the codec.
 *
 * - Level 1: spoilers over neighbouring paragraphs stay one.
 * - Level 2: one pair of `||` per paragraph (still covered, revealed one by
 *   one).
 * - Level 3: every text escaped and every mark as HTML where it can be.
 */
export type Level = 1 | 2 | 3;

const hasHtml = (dialect: DialectName) =>
  DIALECTS[dialect].renderer !== "compact";

const isEmptyParagraph = (node: RichNode) =>
  node.type === "paragraph" && !node.content?.length;

/** The line breaks between two blocks with `spacers` blank-line spacers. */
export const gap = (spacers: number) => `\n\n${"\n".repeat(spacers)}`;

/** Top-level blocks (spacers among them) as text, no blank lines at the ends. */
function writeSequence(
  blocks: readonly RichNode[],
  mode: WriteMode,
  markers: ReadonlyMap<RichNode, string>,
) {
  const joins = spoilerJoins(blocks, mode);
  let out = "";
  let spacers = 0;
  let started = false;
  blocks.forEach((block, index) => {
    if (isEmptyParagraph(block)) {
      spacers++;
      return;
    }
    let next = index + 1;
    while (next < blocks.length && isEmptyParagraph(blocks[next])) next++;
    const text = writeBlock(block, mode, {
      marker: markers.get(block),
      openStart: joins[index] ? groupAt(block, false) : null,
      openEnd: next < blocks.length && joins[next],
    });
    if (started) out += gap(spacers);
    out += text;
    started = true;
    spacers = 0;
  });
  return out;
}

const groupAt = (block: RichNode, last: boolean) => {
  const items = block.content ?? [];
  const item = last ? items[items.length - 1] : items[0];
  const group = item?.marks?.find((mark) => mark.type === "spoiler")?.attrs
    ?.group;
  return typeof group === "string" ? group : null;
};

/** The text blocks of `expected` whose reading in `actual` differs. */
function differing(
  expected: readonly RichNode[],
  actual: readonly RichNode[] | null,
  found: Set<RichNode>,
) {
  if (!actual || actual.length !== expected.length) {
    textblocks(expected).forEach((block) => found.add(block));
    return;
  }
  expected.forEach((node, index) => {
    const other = actual[index];
    if (canonical(node, "ignore") === canonical(other, "ignore")) return;
    if (
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "detailsSummary" ||
      node.type === "codeBlock"
    ) {
      found.add(node);
      return;
    }
    if (node.type !== other.type) {
      textblocks([node]).forEach((block) => found.add(block));
      return;
    }
    differing(node.content ?? [], other.content ?? [], found);
  });
}

export type Written = { text: string; ok: boolean };

/**
 * One unit written and read back until it reads as itself. `blocks` are in
 * the written form (`normalize.ts`); `markers` are the list markers chosen
 * against the lists around the unit.
 */
export function writeUnit(
  blocks: readonly RichNode[],
  dialect: DialectName,
  level: Level,
  markers: ReadonlyMap<RichNode, string> = new Map(),
): Written {
  // Source atoms are written as they are, and read as themselves.
  if (blocks.every((block) => block.type === "sourceBlock"))
    return {
      text: writeSequence(blocks, mode0(dialect), markers),
      ok: true,
    };
  const target = meaningKey(blocks, dialect);
  const reads = (text: string) => {
    const read = readPiece(text, dialect, "check:").blocks;
    return read ? normalizeDocument(read, dialect) : null;
  };
  const mode = (escape: WriteMode["escape"], htmlMarks = false): WriteMode => ({
    dialect,
    escape,
    join: level === 1,
    htmlMarks,
  });
  const attempts: Array<() => WriteMode> = [];
  let last: readonly RichNode[] | null = null;
  if (level < 3) {
    attempts.push(() => mode("none"));
    attempts.push(() => {
      const found = new Set<RichNode>();
      differing(blocks, last, found);
      return mode(found);
    });
    attempts.push(() => mode("all"));
  }
  if (hasHtml(dialect)) attempts.push(() => mode("all", true));
  else if (level === 3) attempts.push(() => mode("all"));
  let text = "";
  for (const attempt of attempts) {
    text = writeSequence(blocks, attempt(), markers);
    last = reads(text);
    if (last && meaningKey(last, dialect) === target) return { text, ok: true };
  }
  return { text, ok: false };
}

const mode0 = (dialect: DialectName): WriteMode => ({
  dialect,
  escape: "none",
  join: false,
  htmlMarks: false,
});

/** The list markers for top-level blocks written next to each other. */
export function chooseMarkers(
  blocks: readonly RichNode[],
  taken: ReadonlyMap<RichNode, readonly string[]> = new Map(),
) {
  const markers = new Map<RichNode, string>();
  blocks.forEach((block, index) => {
    if (!listFamily(block)) return;
    const previous = blocks[index - 1];
    const used = [...(taken.get(block) ?? [])];
    if (previous && listFamily(previous) === listFamily(block)) {
      const marker = markers.get(previous);
      if (marker) used.push(marker);
    }
    markers.set(block, freeMarker(block, used));
  });
  return markers;
}

/**
 * A whole document written fresh (`blocks` in the written form): the units
 * one after another, with the spacers between them and at its ends.
 */
export function writeFreshDocument(
  blocks: readonly RichNode[],
  dialect: DialectName,
  level: Level,
): Written {
  const content = blocks.filter((block) => !isEmptyParagraph(block));
  if (!content.length) {
    // Nothing but spacers: one empty paragraph is the empty text.
    const spacers = hasHtml(dialect) ? blocks.length - 1 : 0;
    return { text: spacers ? "\n".repeat(spacers + 2) : "", ok: true };
  }
  const markers = chooseMarkers(content);
  const joins = spoilerJoins(blocks, {
    dialect,
    escape: "none",
    join: level === 1,
    htmlMarks: false,
  });
  const segments: Array<{ before: number; unit: RichNode[] }> = [];
  let spacers = 0;
  blocks.forEach((block, index) => {
    if (isEmptyParagraph(block)) {
      spacers++;
      return;
    }
    const current = segments.at(-1);
    if (joins[index] && current) {
      // The spacers inside a spoiler are written with it.
      for (; spacers; spacers--) current.unit.push({ type: "paragraph" });
      current.unit.push(block);
      return;
    }
    segments.push({ before: spacers, unit: [block] });
    spacers = 0;
  });
  let ok = true;
  let out = "";
  segments.forEach(({ before, unit }, index) => {
    const written = writeUnit(unit, dialect, level, markers);
    ok &&= written.ok;
    out += index ? gap(before) : edgeSpacers(before, dialect);
    out += written.text;
  });
  out += edgeSpacers(spacers, dialect);
  return { text: withOpeningMark(out), ok };
}

/** A byte order mark (U+FEFF). */
export const OPENING_MARK = String.fromCharCode(0xfeff);

/**
 * micromark drops a byte order mark that opens a text: a written text that
 * opens with one (a source atom's) takes one more, for the reader to drop.
 */
export const withOpeningMark = (text: string) =>
  text.startsWith(OPENING_MARK) ? OPENING_MARK + text : text;

/**
 * Spacers before the first block or after the last: a run of n + 2 line
 * breaks is n of them on the full renderers; the compact one draws none.
 */
export const edgeSpacers = (spacers: number, dialect: DialectName) =>
  spacers && hasHtml(dialect) ? "\n".repeat(spacers + 2) : "";
