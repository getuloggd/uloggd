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
  BLOCK_STYLE_ADDITIONS,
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

/** Every block, in reading order: section by section, column by column. */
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
  const count = (block: ProfileBlock, path: (string | number)[]) => {
    claim(block.id, [...path, "id"]);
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
        path: [...path, "visibility"],
        type: block.type,
      });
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
      column.blocks.forEach((block, b) =>
        count(block, ["sections", s, "columns", c, "blocks", b]),
      );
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
 * Schema 1 to 2. Every section was a flow section; the sections and the
 * blocks gain the background and the block style gains its new fields, all
 * at "nothing" but a surface's border: a schema 1 panel or outline always
 * drew its subtle line, and border none has meant no line since 2026-12-06,
 * so it arrives as the subtle border it showed. The image block's
 * `screenshot` becomes a `source` of that kind. Done loosely, on whatever
 * is there: what is not an object is left as it is for the strict parse to
 * refuse.
 */
function upgradeFromOne(document: Loose): Loose {
  const block = (value: unknown) => {
    if (!isObject(value)) return value;
    const surfaced =
      isObject(value.style) &&
      (value.style.surface === "panel" || value.style.surface === "outline");
    const style = isObject(value.style)
      ? {
          ...BLOCK_STYLE_ADDITIONS,
          ...(surfaced ? { border: "subtle" } : {}),
          ...value.style,
        }
      : value.style;
    let config = value.config;
    if (value.type === "image" && isObject(config) && !("source" in config)) {
      const { screenshot, ...rest } = config;
      config = {
        ...rest,
        source:
          typeof screenshot === "string"
            ? { kind: "screenshot", id: screenshot }
            : null,
        alt: "",
      };
    }
    return { ...value, style, config };
  };
  const section = (value: unknown) => {
    if (!isObject(value)) return value;
    const columns = Array.isArray(value.columns)
      ? value.columns.map((column) =>
          isObject(column) && Array.isArray(column.blocks)
            ? { ...column, blocks: column.blocks.map(block) }
            : column,
        )
      : value.columns;
    return { kind: "flow", background: null, ...value, columns };
  };
  return {
    ...document,
    schema: 2,
    sections: Array.isArray(document.sections)
      ? document.sections.map(section)
      : document.sections,
  };
}

/** A copy without these keys, or the same object when it has none of them. */
function withoutKeys(value: Loose, keys: readonly string[]): Loose {
  if (!keys.some((key) => key in value)) return value;
  const rest = { ...value };
  for (const key of keys) delete rest[key];
  return rest;
}

/**
 * The canvas sections and the page background, which the Studio no longer
 * has (the owner's decision of 2026-10-19). Drafts and published copies
 * saved while they existed, an older replica's editor and API clients still
 * sending them lose them here, before anything is read, counted or judged:
 * a canvas goes whole (its elements and the blocks it embedded with it) and
 * the page keeps its width and density, so the profile reads as the flow
 * sections it also had instead of falling back to the default layout. A
 * canvas could never hold the header (`identity` was not embeddable), so a
 * document that was valid keeps it, and with it at least one section.
 * Not a schema step, like the colours below: taking parts away needs no
 * version to know whether it applies. Loose: what is not an object is left
 * for the strict parse to refuse.
 */
function withoutCanvases(document: Loose): Loose {
  return {
    ...document,
    page: isObject(document.page)
      ? withoutKeys(document.page, ["background"])
      : document.page,
    sections: Array.isArray(document.sections)
      ? document.sections.filter(
          (section) => !(isObject(section) && section.kind === "canvas"),
        )
      : document.sections,
  };
}

/**
 * A background without its colour. One that had a colour and has no image
 * is left drawing nothing, so it becomes no background; one that never had
 * a colour (a template's, waiting for its picture) is left as it is.
 */
function backgroundWithoutColour(value: unknown): unknown {
  if (!isObject(value) || !("color" in value)) return value;
  const rest = withoutKeys(value, ["color"]);
  return rest.media === null || rest.media === undefined ? null : rest;
}

function blockWithoutColours(value: unknown): unknown {
  if (!isObject(value) || !isObject(value.style)) return value;
  const style = withoutKeys(value.style, ["textColor"]);
  return {
    ...value,
    style:
      "background" in style
        ? { ...style, background: backgroundWithoutColour(style.background) }
        : style,
  };
}

/**
 * The colours the owner no longer chooses (the text and the backgrounds
 * take the theme's): a background's colour and a block style's text colour.
 * Drafts and published copies saved while they existed, an older replica's
 * editor and API clients still sending them lose them here, before anything
 * is read or judged, so they load, save and publish as what the renderer
 * now draws instead of being refused. Not a schema step: taking keys away
 * needs no version to know whether it applies, so every document goes
 * through it, and what has none of them passes unchanged. Loose, like the
 * upgrades: what is not an object is left for the strict parse to refuse.
 */
function withoutColours(document: Loose): Loose {
  const section = (value: unknown) => {
    if (!isObject(value)) return value;
    const next: Loose = { ...value };
    if ("background" in value)
      next.background = backgroundWithoutColour(value.background);
    if (Array.isArray(value.columns))
      next.columns = value.columns.map((column) =>
        isObject(column) && Array.isArray(column.blocks)
          ? { ...column, blocks: column.blocks.map(blockWithoutColours) }
          : column,
      );
    return next;
  };
  return {
    ...document,
    sections: Array.isArray(document.sections)
      ? document.sections.map(section)
      : document.sections,
  };
}

/**
 * Upgrades from older schemas go here, one step per version, so a document
 * written by any earlier build reaches the current shape before it is read;
 * then the parts and the colours that no longer exist are taken away.
 */
function upgrade(document: Loose): Loose | null {
  let current = document;
  if (current.schema === 1) current = upgradeFromOne(current);
  return current.schema === LAYOUT_SCHEMA
    ? withoutColours(withoutCanvases(current))
    : null;
}

/**
 * A document written to an older schema, brought to the current one before a
 * write is validated. The editor of a replica still on the previous build
 * (during a rolling deploy) and API clients keep sending schema 1; the save
 * upgrades it with the same steps a stored document goes through and stores
 * the result, so nothing below the API ever sees an old schema. The canvases,
 * the page background and the colours that no longer exist are taken out of
 * any document, of either schema (`withoutCanvases`, `withoutColours`).
 * Nothing else is dropped here, unlike the lenient read: `validateLayout`
 * still judges the whole result, and anything that is not a known schema is
 * passed through for it to refuse.
 */
export function upgradeLayout(input: unknown): unknown {
  return isObject(input) ? (upgrade(input) ?? input) : input;
}

/**
 * A stored document, read as far as it can be.
 *
 * Blocks this build does not recognise (or whose configuration it no longer
 * accepts) are dropped one by one, so a type added by a newer replica costs
 * that block on an older one rather than the whole profile. Limits are
 * re-checked afterwards; anything still invalid, including a missing
 * required block, returns null and the caller uses the default layout.
 */
export function readStoredLayout(input: unknown): ProfileLayout | null {
  return readStoredLayoutReport(input).layout;
}

/**
 * The same read, also saying whether anything was left behind: a block this
 * build does not understand, or the whole document replaced by the default.
 * The owner's editor needs to know before its next save overwrites the
 * stored draft with the reduced one. What the upgrade takes away on purpose
 * (a canvas, the page background) is not something left behind: the stored
 * blocks are counted after the upgrade, so it raises no warning.
 */
export function readStoredLayoutReport(input: unknown): {
  layout: ProfileLayout | null;
  incomplete: boolean;
} {
  const document = isObject(input) ? upgrade(input) : null;
  const layout = document && readLayoutLeniently(document);
  return {
    layout,
    incomplete:
      !document || !layout || itemCount(layout) !== storedItemCount(document),
  };
}

/** Column blocks, the units the lenient read drops. */
function itemCount(layout: ProfileLayout) {
  return [...layoutBlocks(layout)].length;
}

/** The same count on an upgraded stored document, read without trusting it. */
function storedItemCount(document: Loose) {
  if (!Array.isArray(document.sections)) return 0;
  let count = 0;
  for (const section of document.sections)
    if (isObject(section) && Array.isArray(section.columns))
      for (const column of section.columns)
        if (isObject(column) && Array.isArray(column.blocks))
          count += column.blocks.length;
  return count;
}

function readLayoutLeniently(document: Loose): ProfileLayout | null {
  if (!Array.isArray(document.sections)) return null;
  const sections = document.sections.map((section) =>
    isObject(section) && Array.isArray(section.columns)
      ? {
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
        }
      : section,
  );
  const result = validateLayout({ ...document, sections });
  return result.ok ? result.layout : null;
}
