import {
  BLOCKS,
  BLOCK_TYPES,
  blockSchema,
  layoutSchema,
  type BlockType,
  type ProfileBlock,
  type ProfileLayout,
} from "./layout-blocks";
import {
  GRID_COLUMNS,
  LAYOUT_LIMITS,
  LAYOUT_SCHEMA,
  layoutBytes,
} from "./profile-layout";

/**
 * The two ways a document is read.
 *
 * `validateLayout` is the gate for writes: strict, every rule, and a reason
 * for each refusal so the editor can say what is wrong. The API runs it on
 * every save, and the editor runs it before sending, but only the server's
 * run is trusted.
 *
 * `readStoredLayout` is for documents already stored, which were valid when
 * written but may have been written by a newer or older build than the one
 * reading them (two replicas deploy one after the other). It keeps whatever
 * it still understands, drops what it does not, and only gives up when the
 * structure itself is unreadable, in which case the profile is drawn with the
 * default layout rather than not at all.
 */

export type LayoutIssueCode =
  | "shape"
  | "duplicate_id"
  | "spans"
  | "too_many_blocks"
  | "too_many_of_type"
  | "required_missing"
  | "required_hidden"
  | "too_large";

export type LayoutIssue = {
  code: LayoutIssueCode;
  message: string;
  /** Where in the document, as zod reports it, when the issue has a place. */
  path?: (string | number)[];
  type?: BlockType;
};

export type LayoutResult =
  { ok: true; layout: ProfileLayout } | { ok: false; issues: LayoutIssue[] };

export function* layoutBlocks(layout: ProfileLayout): Generator<ProfileBlock> {
  for (const section of layout.sections)
    for (const column of section.columns) yield* column.blocks;
}

/** The rules zod cannot express: they span the whole document. */
export function layoutIssues(layout: ProfileLayout): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const seen = new Set<string>();
  const counts = new Map<BlockType, number>();
  const claim = (id: string, path: (string | number)[]) => {
    if (seen.has(id))
      issues.push({
        code: "duplicate_id",
        message: `The id ${id} is used twice.`,
        path,
      });
    seen.add(id);
  };
  layout.sections.forEach((section, s) => {
    claim(section.id, ["sections", s, "id"]);
    const total = section.columns.reduce((sum, column) => sum + column.span, 0);
    if (total !== GRID_COLUMNS)
      issues.push({
        code: "spans",
        message: `The columns of a section must add up to ${GRID_COLUMNS}.`,
        path: ["sections", s, "columns"],
      });
    section.columns.forEach((column, c) => {
      claim(column.id, ["sections", s, "columns", c, "id"]);
      column.blocks.forEach((block, b) => {
        claim(block.id, ["sections", s, "columns", c, "blocks", b, "id"]);
        counts.set(block.type, (counts.get(block.type) ?? 0) + 1);
        if (
          BLOCKS[block.type].required &&
          !(
            block.visibility.mobile &&
            block.visibility.tablet &&
            block.visibility.desktop
          )
        )
          issues.push({
            code: "required_hidden",
            message: `The ${block.type} block cannot be hidden.`,
            path: ["sections", s, "columns", c, "blocks", b, "visibility"],
            type: block.type,
          });
      });
    });
  });
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  if (total > LAYOUT_LIMITS.blocks)
    issues.push({
      code: "too_many_blocks",
      message: `A profile holds at most ${LAYOUT_LIMITS.blocks} blocks.`,
    });
  for (const type of BLOCK_TYPES) {
    const count = counts.get(type) ?? 0;
    const { max, required } = BLOCKS[type];
    if (count > max)
      issues.push({
        code: "too_many_of_type",
        message: `A profile holds at most ${max} ${type} block${max === 1 ? "" : "s"}.`,
        type,
      });
    if (required && count === 0)
      issues.push({
        code: "required_missing",
        message: `The ${type} block is required.`,
        type,
      });
  }
  if (layoutBytes(layout) > LAYOUT_LIMITS.bytes)
    issues.push({
      code: "too_large",
      message: `The layout is larger than ${LAYOUT_LIMITS.bytes} bytes.`,
    });
  return issues;
}

export function validateLayout(input: unknown): LayoutResult {
  const parsed = layoutSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      issues: parsed.error.issues.slice(0, 20).map((issue) => ({
        code: "shape",
        message: issue.message,
        path: issue.path.filter(
          (part): part is string | number => typeof part !== "symbol",
        ),
      })),
    };
  const issues = layoutIssues(parsed.data);
  return issues.length
    ? { ok: false, issues }
    : { ok: true, layout: parsed.data };
}

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Upgrades from older schemas go here, one step per version, so a document
 * written by any earlier build reaches the current shape before it is read.
 * There is only one schema so far.
 */
function upgrade(document: Loose): Loose | null {
  if (document.schema === LAYOUT_SCHEMA) return document;
  return null;
}

/**
 * A stored document, read as far as it can be.
 *
 * Blocks this build does not recognise (or whose configuration it no longer
 * accepts) are dropped one by one, so a block type added by a newer replica
 * costs that block on an older one rather than the whole profile. Limits are
 * re-checked afterwards; anything still invalid, including a missing required
 * block, returns null and the caller uses the default layout.
 */
export function readStoredLayout(input: unknown): ProfileLayout | null {
  return readStoredLayoutReport(input).layout;
}

/**
 * The same read, also saying whether anything was left behind: a block this
 * build does not understand, or the whole document replaced by the default.
 * The owner's editor needs to know before its next save overwrites the
 * stored draft with the reduced one.
 */
export function readStoredLayoutReport(input: unknown): {
  layout: ProfileLayout | null;
  incomplete: boolean;
} {
  const layout = readLayoutLeniently(input);
  return {
    layout,
    incomplete:
      layout === null ||
      [...layoutBlocks(layout)].length !== storedBlockCount(input),
  };
}

/** How many blocks a stored document holds, read without trusting it. */
function storedBlockCount(input: unknown) {
  if (!isObject(input) || !Array.isArray(input.sections)) return 0;
  let count = 0;
  for (const section of input.sections)
    if (isObject(section) && Array.isArray(section.columns))
      for (const column of section.columns)
        if (isObject(column) && Array.isArray(column.blocks))
          count += column.blocks.length;
  return count;
}

function readLayoutLeniently(input: unknown): ProfileLayout | null {
  if (!isObject(input)) return null;
  const document = upgrade(input);
  if (!document || !Array.isArray(document.sections)) return null;
  const sections = document.sections.map((section) => {
    if (!isObject(section) || !Array.isArray(section.columns)) return section;
    return {
      ...section,
      columns: section.columns.map((column) =>
        isObject(column) && Array.isArray(column.blocks)
          ? {
              ...column,
              blocks: column.blocks.filter(
                (block) => blockSchema.safeParse(block).success,
              ),
            }
          : column,
      ),
    };
  });
  const result = validateLayout({ ...document, sections });
  return result.ok ? result.layout : null;
}
