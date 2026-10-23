import { DIALECTS, type DialectName } from "../dialects";
import { canonical } from "./canonical";
import {
  isEmptyParagraph,
  sourceId,
  toJSON,
  view,
  type DocumentNode,
  type RichNode,
} from "./document";
import {
  edgeSpacers,
  gap,
  OPENING_MARK,
  withOpeningMark,
  writeFreshDocument,
  writeUnit,
  type Level,
  type Written,
} from "./fresh";
import { meaningKey } from "./meaning";
import { normalizeTop } from "./normalize";
import { parseText, type ParsedPiece, type ParsedText } from "./parse";
import { freeMarker, listFamily, spoilerJoins } from "./write";

/**
 * Serializing (docs/architecture/rich-text.md, section 2, "Serializing"):
 * (a) a document that still reads as the original is the original; (b) a
 * block still as it was parsed is its original slice, with the original
 * separator where its neighbours were next to each other; (c) the rest is
 * written fresh, one unit at a time (`fresh.ts`); (d) before a save, the
 * written text must read as the document, or every block is written fresh
 * (keeping spoilers over paragraphs whole, then a pair of `||` per
 * paragraph, then everything escaped with HTML marks), or the save is
 * blocked. Internal to the codec; `markdown-codec.ts` is the API.
 *
 * The editor's nodes are cached by identity (`WeakMap`): ProseMirror keeps
 * the nodes a transaction did not touch, so while typing only the changed
 * blocks are normalized, compared and written again.
 */

export type Reuse = "document" | "blocks" | "none";

const parses = new Map<string, ParsedText>();

/** The original text parsed as the editor received it (a few kept). */
export function parsedOriginal(text: string, dialect: DialectName) {
  const key = `${dialect}\u0000${text}`;
  let parsed = parses.get(key);
  if (parsed) {
    parses.delete(key);
    parses.set(key, parsed);
    return parsed;
  }
  parsed = parseText(text, dialect, { validate: true });
  parses.set(key, parsed);
  if (parses.size > 8) parses.delete(parses.keys().next().value!);
  return parsed;
}

const rawKeys = new WeakMap<object, string>();
/** A block compared as parsed: every attribute that is written, groups too. */
function rawKey(node: DocumentNode) {
  let key = rawKeys.get(node);
  if (key === undefined) {
    key = canonical(node, "raw");
    rawKeys.set(node, key);
  }
  return key;
}

const normalized = new WeakMap<object, Map<DialectName, RichNode[]>>();
/** A top-level block in the written form, kept while the node is the same. */
function normalizedTop(node: DocumentNode, dialect: DialectName) {
  let byDialect = normalized.get(node);
  if (!byDialect) normalized.set(node, (byDialect = new Map()));
  let blocks = byDialect.get(dialect);
  if (!blocks) {
    blocks = normalizeTop(toJSON(node), dialect);
    byDialect.set(dialect, blocks);
  }
  return blocks;
}

const units = new WeakMap<RichNode, Map<string, Written>>();
/** A block written alone, kept while its written form is the same. */
function writtenBlock(
  block: RichNode,
  dialect: DialectName,
  level: Level,
  marker: string | undefined,
) {
  let byKey = units.get(block);
  if (!byKey) units.set(block, (byKey = new Map()));
  const key = `${dialect}\u0000${level}\u0000${marker ?? ""}`;
  let written = byKey.get(key);
  if (!written) {
    written = writeUnit(
      [block],
      dialect,
      level,
      marker ? new Map([[block, marker]]) : new Map(),
    );
    byKey.set(key, written);
  }
  return written;
}

type Entry =
  | { kind: "piece"; index: number; piece: ParsedPiece }
  | { kind: "block"; block: RichNode }
  | { kind: "spacer" };

/** The document's top level as reused pieces, fresh blocks and spacers. */
function entriesOf(
  children: readonly DocumentNode[],
  dialect: DialectName,
  parsed: ParsedText | null,
): Entry[] {
  const entries: Entry[] = [];
  let index = 0;
  while (index < children.length) {
    const node = children[index];
    const id = sourceId(view(node));
    const match = id ? /^(\d+)\.0$/.exec(id) : null;
    const piece = match && parsed ? parsed.pieces[Number(match[1])] : undefined;
    if (
      piece &&
      index + piece.blocks.length <= children.length &&
      piece.blocks.every(
        (block, offset) =>
          sourceId(view(children[index + offset])) ===
            `${match![1]}.${offset}` &&
          rawKey(children[index + offset]) === rawKey(block),
      )
    ) {
      entries.push({ kind: "piece", index: Number(match![1]), piece });
      index += piece.blocks.length;
      continue;
    }
    for (const block of normalizedTop(node, dialect))
      entries.push(
        isEmptyParagraph(view(block))
          ? { kind: "spacer" }
          : { kind: "block", block },
      );
    index++;
  }
  return entries;
}

const lastBlock = (piece: ParsedPiece) => piece.blocks[piece.blocks.length - 1];

/**
 * The document written with what can be reused from `parsed`: reused
 * pieces as their slices, the rest written fresh at `level`.
 */
function writeWithReuse(
  children: readonly DocumentNode[],
  dialect: DialectName,
  parsed: ParsedText | null,
  level: Level,
): Written {
  const entries = entriesOf(children, dialect, parsed);
  // Content with the spacers before each, and after the last.
  type Content = Exclude<Entry, { kind: "spacer" }>;
  const contents: Array<{ entry: Content; before: number }> = [];
  let spacers = 0;
  for (const entry of entries) {
    if (entry.kind === "spacer") spacers++;
    else {
      contents.push({ entry, before: spacers });
      spacers = 0;
    }
  }
  const compact = DIALECTS[dialect].renderer === "compact";
  if (!contents.length) {
    const count = entries.length || 1;
    if (parsed && !parsed.pieces.length && count === parsed.leadingSpacers + 1)
      return { text: parsed.text, ok: true };
    return writeFreshDocument(
      Array.from({ length: count }, () => ({ type: "paragraph" }) as RichNode),
      dialect,
      level,
    );
  }

  const original = (one: Content, other: Content, between: number) =>
    one.kind === "piece" &&
    other.kind === "piece" &&
    other.index === one.index + 1 &&
    between === parsed!.gapSpacers[one.index];

  // Two reused lists that were not neighbours and now are, with the same
  // marker, would read as one list: the second is written fresh.
  for (let at = 1; at < contents.length; at++) {
    const { entry: one } = contents[at - 1];
    const { entry: other, before } = contents[at];
    if (
      one.kind === "piece" &&
      other.kind === "piece" &&
      before === 0 &&
      !original(one, other, before) &&
      listFamily(lastBlock(one.piece)) !== null &&
      listFamily(lastBlock(one.piece)) === listFamily(other.piece.blocks[0]) &&
      one.piece.lastMarker === other.piece.firstMarker
    ) {
      const blocks = other.piece.blocks.flatMap((block) =>
        normalizeTop(toJSON(block), dialect),
      );
      contents.splice(
        at,
        1,
        ...blocks
          .filter((block) => !isEmptyParagraph(view(block)))
          .map((block, number) => ({
            entry: { kind: "block" as const, block },
            before: number === 0 ? before : 0,
          })),
      );
    }
  }

  // Markers for fresh lists, against the lists right before and after.
  const markers = new Map<RichNode, string>();
  contents.forEach(({ entry, before }, at) => {
    if (entry.kind !== "block" || !listFamily(entry.block)) return;
    const family = listFamily(entry.block);
    const taken: string[] = [];
    const previous = contents[at - 1]?.entry;
    if (previous && before === 0) {
      const block =
        previous.kind === "piece" ? lastBlock(previous.piece) : previous.block;
      const marker =
        previous.kind === "piece"
          ? previous.piece.lastMarker
          : markers.get(previous.block);
      if (listFamily(block) === family && marker) taken.push(marker);
    }
    const next = contents[at + 1];
    if (next?.entry.kind === "piece" && next.before === 0) {
      const block = next.entry.piece.blocks[0];
      if (listFamily(block) === family && next.entry.piece.firstMarker)
        taken.push(next.entry.piece.firstMarker);
    }
    markers.set(entry.block, freeMarker(entry.block, taken));
  });

  // Fresh paragraphs one spoiler runs across are written as one unit.
  const sequence = contents.map(({ entry }) =>
    entry.kind === "block"
      ? entry.block
      : ({ type: "horizontalRule" } as RichNode),
  );
  const joins = spoilerJoins(sequence, {
    dialect,
    escape: "none",
    join: level === 1,
    htmlMarks: false,
  });

  let ok = true;
  let out = "";
  let reusedLeading = false;
  let at = 0;
  while (at < contents.length) {
    const { entry, before } = contents[at];
    let text: string;
    let end = at + 1;
    if (entry.kind === "piece")
      text = parsed!.text.slice(entry.piece.from, entry.piece.to);
    else if (joins[end] && contents[end]?.entry.kind === "block") {
      const unit: RichNode[] = [entry.block];
      while (end < contents.length && joins[end]) {
        const next = contents[end];
        for (let count = next.before; count; count--)
          unit.push({ type: "paragraph" });
        unit.push((next.entry as { block: RichNode }).block);
        end++;
      }
      const written = writeUnit(unit, dialect, level, markers);
      ok &&= written.ok;
      text = written.text;
    } else {
      const written = writtenBlock(
        entry.block,
        dialect,
        level,
        markers.get(entry.block),
      );
      ok &&= written.ok;
      text = written.text;
    }
    if (at === 0) {
      reusedLeading =
        entry.kind === "piece" &&
        entry.index === 0 &&
        before === parsed!.leadingSpacers;
      out += reusedLeading
        ? parsed!.leading
        : edgeSpacers(compact ? 0 : before, dialect);
    } else {
      const previous = contents[at - 1].entry;
      out += original(previous, entry, before)
        ? parsed!.gaps[(previous as { index: number }).index]
        : gap(before);
    }
    out += text;
    at = end;
  }
  const last = contents[contents.length - 1].entry;
  out +=
    last.kind === "piece" &&
    parsed &&
    last.index === parsed.pieces.length - 1 &&
    spacers === parsed.trailingSpacers
      ? parsed.trailing
      : edgeSpacers(compact ? 0 : spacers, dialect);
  // A byte order mark that opened the original still does, though the page
  // never draws it, and one the written text opens with takes one more
  // (`withOpeningMark`): an edit leaves every character where it was.
  if (!reusedLeading && parsed?.leading.startsWith(OPENING_MARK))
    out = OPENING_MARK + out;
  else if (!reusedLeading) out = withOpeningMark(out);
  return { text: out, ok };
}

/** A document written, reusing the original as far as `reuse` allows. */
export function serializeDocument(
  doc: DocumentNode,
  dialect: DialectName,
  original: string | undefined,
  reuse: Reuse,
  level: Level = 1,
): Written {
  const children = view(doc).children;
  const parsed =
    original !== undefined && reuse !== "none"
      ? parsedOriginal(original, dialect)
      : null;
  if (
    parsed &&
    reuse === "document" &&
    children.length === parsed.doc.content.length &&
    children.every(
      (child, index) => rawKey(child) === rawKey(parsed.doc.content[index]),
    )
  )
    return { text: parsed.text, ok: true };
  return writeWithReuse(children, dialect, parsed, level);
}

/** Whether `text` reads as the document whose meaning is `target`. */
export function readsAs(
  text: string,
  dialect: DialectName,
  target: string,
  keep: ReadonlySet<string>,
) {
  return (
    meaningKey(
      parseText(text, dialect, { validate: false, keep }).doc.content,
      dialect,
    ) === target
  );
}
