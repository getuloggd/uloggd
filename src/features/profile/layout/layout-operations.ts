import {
  BLOCKS,
  blockConfigs,
  createBlock,
  type BlockType,
  type CanvasElement,
  type CanvasSection,
  type FlowSection,
  type LayoutColumn,
  type LayoutSection,
  type ProfileBlock,
  type ProfileLayout,
} from "./layout-blocks";
import {
  DEFAULT_SECTION,
  GRID_COLUMNS,
  LAYOUT_LIMITS,
  MIN_COLUMN_SPAN,
  blockStyleSchema,
  pageSchema,
  type BlockStyle,
  type Device,
  type LayoutPage,
  type SectionSettings,
} from "./profile-layout";
import { layoutBlocks, layoutIssues } from "./layout-validation";
import { findTemplate, type TemplateLocale } from "./layout-templates";

/**
 * Every change the editor can make to a layout, as pure functions.
 *
 * Each takes a layout and returns either the next layout or a refusal with a
 * reason; none mutates its input, so the editor can keep earlier layouts as
 * its undo history and a failed drag leaves the document exactly as it was.
 * Every result is checked against the whole-document rules before it is
 * returned, so no sequence of operations can produce a layout the server
 * would refuse for its structure.
 *
 * These are the flow operations (sections, columns, blocks) and the ones
 * shared by both kinds of section; what happens inside a canvas is in
 * `canvas-operations.ts`, built on the same helpers. A block embedded in a
 * canvas can be configured and styled here like any other; its place, its
 * copy and its removal belong to its element, so the operations that move,
 * copy or remove blocks answer `canvas` for it, with the element's id in
 * `detail`, and the editor goes on with the element operation.
 */

export type Refusal =
  | "not_found"
  | "limit"
  | "max_of_type"
  | "required"
  | "edge"
  | "span"
  | "invalid"
  | "too_large"
  /** The element is locked: unlock it first. */
  | "locked"
  /** A box cannot fit the canvas as asked. */
  | "bounds"
  /** The target is a canvas (or is not one) and the operation is for the other kind. */
  | "canvas";

export type Outcome =
  | {
      ok: true;
      layout: ProfileLayout;
      /** The element the change created or moved. */ focus?: string;
      /** Everything the change created, when it was more than one (paste, duplicate). */
      created?: string[];
    }
  | { ok: false; reason: Refusal; detail?: string };

export const SECTION_TEMPLATES: readonly (readonly number[])[] = [
  [12],
  [6, 6],
  [4, 8],
  [8, 4],
  [3, 9],
  [9, 3],
  [4, 4, 4],
  [3, 6, 3],
];

export const refuse = (reason: Refusal, detail?: string): Outcome => ({
  ok: false,
  reason,
  detail,
});

/** The next layout once the whole-document rules agree, or the first rule they do not. */
export function commit(
  layout: ProfileLayout,
  focus?: string,
  created?: string[],
): Outcome {
  const issue = layoutIssues(layout)[0];
  if (!issue) return { ok: true, layout, focus, created };
  const reason: Refusal =
    issue.code === "too_large"
      ? "too_large"
      : issue.code === "too_many_blocks" || issue.code === "too_many_elements"
        ? "limit"
        : issue.code === "too_many_of_type"
          ? "max_of_type"
          : issue.code.startsWith("required")
            ? "required"
            : issue.code === "spans"
              ? "span"
              : issue.code === "out_of_bounds"
                ? "bounds"
                : "invalid";
  return refuse(reason, issue.message);
}

export const copy = (layout: ProfileLayout) => structuredClone(layout);

/** Every id a layout holds: sections, columns, blocks, elements and embedded blocks. */
export function layoutIds(layout: ProfileLayout) {
  const ids = new Set<string>();
  for (const section of layout.sections) {
    ids.add(section.id);
    if (section.kind === "canvas") {
      for (const element of section.elements) {
        ids.add(element.id);
        if (element.type === "block") ids.add(element.config.block.id);
      }
      continue;
    }
    for (const column of section.columns) {
      ids.add(column.id);
      for (const block of column.blocks) ids.add(block.id);
    }
  }
  return ids;
}

/** The blocks of a section of either kind. */
export function sectionBlocks(section: LayoutSection): ProfileBlock[] {
  return section.kind === "flow"
    ? section.columns.flatMap((column) => column.blocks)
    : section.elements.flatMap((element) =>
        element.type === "block" ? [element.config.block] : [],
      );
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A random id no element of the layout already has. */
export function newLayoutId(taken: Set<string>) {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    const id = Array.from(bytes, (byte) => ALPHABET[byte % 36]).join("");
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

export type BlockPlace = {
  block: ProfileBlock;
  section: FlowSection;
  column: LayoutColumn;
  sectionIndex: number;
  columnIndex: number;
  index: number;
};

/** A block in a column. A block embedded in a canvas is found by `findEmbeddedBlock`. */
export function findBlock(
  layout: ProfileLayout,
  blockId: string,
): BlockPlace | null {
  for (const [sectionIndex, section] of layout.sections.entries()) {
    if (section.kind !== "flow") continue;
    for (const [columnIndex, column] of section.columns.entries()) {
      const index = column.blocks.findIndex((block) => block.id === blockId);
      if (index >= 0)
        return {
          block: column.blocks[index],
          section,
          column,
          sectionIndex,
          columnIndex,
          index,
        };
    }
  }
  return null;
}

export type ElementPlace = {
  element: CanvasElement;
  section: CanvasSection;
  sectionIndex: number;
  index: number;
};

export function findElement(
  layout: ProfileLayout,
  elementId: string,
): ElementPlace | null {
  for (const [sectionIndex, section] of layout.sections.entries()) {
    if (section.kind !== "canvas") continue;
    const index = section.elements.findIndex(
      (element) => element.id === elementId,
    );
    if (index >= 0)
      return { element: section.elements[index], section, sectionIndex, index };
  }
  return null;
}

/** A block embedded in a canvas, with the element that holds it. */
export function findEmbeddedBlock(
  layout: ProfileLayout,
  blockId: string,
): (ElementPlace & { block: ProfileBlock }) | null {
  for (const [sectionIndex, section] of layout.sections.entries()) {
    if (section.kind !== "canvas") continue;
    for (const [index, element] of section.elements.entries())
      if (element.type === "block" && element.config.block.id === blockId)
        return {
          element,
          block: element.config.block,
          section,
          sectionIndex,
          index,
        };
  }
  return null;
}

export function findColumn(layout: ProfileLayout, columnId: string) {
  for (const section of layout.sections) {
    if (section.kind !== "flow") continue;
    for (const column of section.columns)
      if (column.id === columnId) return { section, column };
  }
  return null;
}

export function findSection(layout: ProfileLayout, sectionId: string) {
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  return index < 0 ? null : { section: layout.sections[index], index };
}

/** The refusal for a block operation aimed at a block that lives in a canvas. */
function embeddedRefusal(layout: ProfileLayout, blockId: string): Outcome {
  const embedded = findEmbeddedBlock(layout, blockId);
  return embedded ? refuse("canvas", embedded.element.id) : refuse("not_found");
}

export function countOfType(layout: ProfileLayout, type: BlockType) {
  let count = 0;
  for (const block of layoutBlocks(layout)) if (block.type === type) count++;
  return count;
}

/** Why a block of this type cannot be added, or null when it can. */
export function cannotAdd(
  layout: ProfileLayout,
  type: BlockType,
): Refusal | null {
  if (countOfType(layout, type) >= BLOCKS[type].max) return "max_of_type";
  if ([...layoutBlocks(layout)].length >= LAYOUT_LIMITS.blocks) return "limit";
  return null;
}

/** Columns in reading order, which is how keyboard moves cross between them. */
function columnsInOrder(layout: ProfileLayout) {
  return layout.sections.flatMap((section) =>
    section.kind === "flow" ? section.columns : [],
  );
}

/**
 * Adds a block of a type with its defaults. Without a place it goes at the end
 * of the last column of the last section, which is where somebody scrolling
 * down to see it will look.
 */
export function addBlock(
  layout: ProfileLayout,
  type: BlockType,
  at?: { columnId: string; index?: number },
): Outcome {
  const refusal = cannotAdd(layout, type);
  if (refusal) return refuse(refusal);
  if (at && findSection(layout, at.columnId)?.section.kind === "canvas")
    return refuse("canvas", at.columnId);
  const next = copy(layout);
  const last = next.sections.findLast((section) => section.kind === "flow");
  const target = at
    ? findColumn(next, at.columnId)?.column
    : last?.kind === "flow"
      ? last.columns.at(-1)
      : undefined;
  if (!target) return refuse("not_found");
  if (target.blocks.length >= LAYOUT_LIMITS.blocksPerColumn)
    return refuse("limit");
  const block = createBlock(type, newLayoutId(layoutIds(next)));
  const index = Math.min(
    Math.max(at?.index ?? target.blocks.length, 0),
    target.blocks.length,
  );
  target.blocks.splice(index, 0, block);
  return commit(next, block.id);
}

export function removeBlock(layout: ProfileLayout, blockId: string): Outcome {
  const place = findBlock(layout, blockId);
  if (!place) return embeddedRefusal(layout, blockId);
  if (BLOCKS[place.block.type].required) return refuse("required");
  const next = copy(layout);
  (next.sections[place.sectionIndex] as FlowSection).columns[
    place.columnIndex
  ].blocks.splice(place.index, 1);
  return commit(next);
}

export function duplicateBlock(
  layout: ProfileLayout,
  blockId: string,
): Outcome {
  const place = findBlock(layout, blockId);
  if (!place) return embeddedRefusal(layout, blockId);
  const refusal = cannotAdd(layout, place.block.type);
  if (refusal) return refuse(refusal);
  if (place.column.blocks.length >= LAYOUT_LIMITS.blocksPerColumn)
    return refuse("limit");
  const next = copy(layout);
  const clone = {
    ...structuredClone(place.block),
    id: newLayoutId(layoutIds(next)),
  };
  (next.sections[place.sectionIndex] as FlowSection).columns[
    place.columnIndex
  ].blocks.splice(place.index + 1, 0, clone);
  return commit(next, clone.id);
}

/**
 * Moves a block before another block, or to the end of a column when `before`
 * is null. Naming the neighbour rather than an index keeps the meaning stable
 * however the dragged block's own removal shifts the positions.
 */
export function moveBlock(
  layout: ProfileLayout,
  blockId: string,
  to: { columnId: string; before: string | null },
): Outcome {
  if (to.before === blockId) return { ok: true, layout, focus: blockId };
  const place = findBlock(layout, blockId);
  if (!place) return embeddedRefusal(layout, blockId);
  const next = copy(layout);
  const [block] = (next.sections[place.sectionIndex] as FlowSection).columns[
    place.columnIndex
  ].blocks.splice(place.index, 1);
  const target = findColumn(next, to.columnId)?.column;
  if (!target) return refuse("not_found");
  if (
    target.id !== place.column.id &&
    target.blocks.length >= LAYOUT_LIMITS.blocksPerColumn
  )
    return refuse("limit");
  const index =
    to.before === null
      ? target.blocks.length
      : target.blocks.findIndex((candidate) => candidate.id === to.before);
  if (index < 0) return refuse("not_found");
  target.blocks.splice(index, 0, block);
  return commit(next, blockId);
}

/**
 * One step up or down in reading order: within the column, and past its edge
 * into the end of the previous column or the start of the next one. This is
 * the keyboard's and the touch screen's way of doing what a drag does.
 */
export function stepBlock(
  layout: ProfileLayout,
  blockId: string,
  direction: -1 | 1,
): Outcome {
  const place = findBlock(layout, blockId);
  if (!place) return embeddedRefusal(layout, blockId);
  const within = place.index + direction;
  if (within >= 0 && within < place.column.blocks.length) {
    const neighbour = place.column.blocks[within];
    return moveBlock(layout, blockId, {
      columnId: place.column.id,
      before:
        direction === -1
          ? neighbour.id
          : (place.column.blocks[within + 1]?.id ?? null),
    });
  }
  const columns = columnsInOrder(layout);
  const at = columns.findIndex((column) => column.id === place.column.id);
  // Skips columns that are full, so a block is never refused into one.
  for (
    let index = at + direction;
    index >= 0 && index < columns.length;
    index += direction
  ) {
    const column = columns[index];
    if (column.blocks.length >= LAYOUT_LIMITS.blocksPerColumn) continue;
    return moveBlock(layout, blockId, {
      columnId: column.id,
      before: direction === 1 ? (column.blocks[0]?.id ?? null) : null,
    });
  }
  return refuse("edge");
}

/** A change to a block wherever it lives: in a column or embedded in a canvas element. */
function updateBlock(
  layout: ProfileLayout,
  blockId: string,
  change: (block: ProfileBlock) => ProfileBlock | Refusal,
): Outcome {
  const place = findBlock(layout, blockId);
  if (place) {
    const changed = change(place.block);
    if (typeof changed === "string") return refuse(changed);
    const next = copy(layout);
    const section = next.sections[place.sectionIndex] as FlowSection;
    section.columns[place.columnIndex].blocks[place.index] = changed;
    return commit(next, blockId);
  }
  const embedded = findEmbeddedBlock(layout, blockId);
  if (!embedded) return refuse("not_found");
  const changed = change(embedded.block);
  if (typeof changed === "string") return refuse(changed);
  const next = copy(layout);
  const section = next.sections[embedded.sectionIndex] as CanvasSection;
  const element = section.elements[embedded.index];
  // The union is narrowed by the type the block already has; the embedded
  // union is a subset of the block union and the change keeps the type.
  if (element.type === "block")
    element.config.block = changed as typeof element.config.block;
  return commit(next, embedded.element.id);
}

export function updateBlockConfig(
  layout: ProfileLayout,
  blockId: string,
  patch: Record<string, unknown>,
): Outcome {
  let detail: string | undefined;
  const outcome = updateBlock(layout, blockId, (block) => {
    const parsed = blockConfigs[block.type].safeParse({
      ...block.config,
      ...patch,
    });
    if (!parsed.success) {
      detail = parsed.error.issues[0]?.message;
      return "invalid";
    }
    return { ...block, config: parsed.data } as ProfileBlock;
  });
  return outcome.ok || !detail ? outcome : { ...outcome, detail };
}

/** The style, checked as the server checks it: a colour that is not #rrggbb is refused. */
export function updateBlockStyle(
  layout: ProfileLayout,
  blockId: string,
  patch: Partial<BlockStyle>,
): Outcome {
  let detail: string | undefined;
  const outcome = updateBlock(layout, blockId, (block) => {
    const parsed = blockStyleSchema.safeParse({ ...block.style, ...patch });
    if (!parsed.success) {
      detail = parsed.error.issues[0]?.message;
      return "invalid";
    }
    return { ...block, style: parsed.data };
  });
  return outcome.ok || !detail ? outcome : { ...outcome, detail };
}

/**
 * Per-device visibility. For a block embedded in a canvas the element's
 * visibility is the one that is drawn, so the change goes there.
 */
export function setBlockVisibility(
  layout: ProfileLayout,
  blockId: string,
  device: Device,
  visible: boolean,
): Outcome {
  const embedded = findEmbeddedBlock(layout, blockId);
  if (embedded)
    return updateElementVisibility(layout, embedded, { [device]: visible });
  return updateBlock(layout, blockId, (block) =>
    BLOCKS[block.type].required && !visible
      ? "required"
      : { ...block, visibility: { ...block.visibility, [device]: visible } },
  );
}

/** A block hidden everywhere is still in the layout, ready to be shown again. */
export function setBlockHidden(
  layout: ProfileLayout,
  blockId: string,
  hidden: boolean,
): Outcome {
  const embedded = findEmbeddedBlock(layout, blockId);
  const everywhere = { mobile: !hidden, tablet: !hidden, desktop: !hidden };
  if (embedded) return updateElementVisibility(layout, embedded, everywhere);
  return updateBlock(layout, blockId, (block) =>
    BLOCKS[block.type].required && hidden
      ? "required"
      : { ...block, visibility: everywhere },
  );
}

export function updateElementVisibility(
  layout: ProfileLayout,
  place: ElementPlace,
  patch: Partial<CanvasElement["visibility"]>,
): Outcome {
  const next = copy(layout);
  const section = next.sections[place.sectionIndex] as CanvasSection;
  const element = section.elements[place.index];
  element.visibility = { ...element.visibility, ...patch };
  return commit(next, element.id);
}

function validSpans(spans: readonly number[]) {
  return (
    spans.length >= 1 &&
    spans.length <= LAYOUT_LIMITS.columnsPerSection &&
    spans.every(
      (span) =>
        Number.isInteger(span) &&
        span >= MIN_COLUMN_SPAN &&
        span <= GRID_COLUMNS,
    ) &&
    spans.reduce((sum, span) => sum + span, 0) === GRID_COLUMNS
  );
}

export function addSection(
  layout: ProfileLayout,
  spans: readonly number[] = [GRID_COLUMNS],
  index = layout.sections.length,
): Outcome {
  if (layout.sections.length >= LAYOUT_LIMITS.sections) return refuse("limit");
  if (!validSpans(spans)) return refuse("span");
  const next = copy(layout);
  const taken = layoutIds(next);
  const section: FlowSection = {
    id: newLayoutId(taken),
    ...DEFAULT_SECTION,
    columns: spans.map((span) => ({
      id: newLayoutId(taken),
      span,
      blocks: [],
    })),
  };
  next.sections.splice(
    Math.min(Math.max(index, 0), next.sections.length),
    0,
    section,
  );
  return commit(next, section.id);
}

export function removeSection(
  layout: ProfileLayout,
  sectionId: string,
): Outcome {
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  if (index < 0) return refuse("not_found");
  const holdsRequired = sectionBlocks(layout.sections[index]).some(
    (block) => BLOCKS[block.type].required,
  );
  if (holdsRequired) return refuse("required");
  if (layout.sections.length === 1) return refuse("limit");
  const next = copy(layout);
  next.sections.splice(index, 1);
  return commit(next);
}

/**
 * A copy of a section right after it, with new identities for the section,
 * its columns and its blocks (or its elements and the blocks they embed) and
 * the same settings, spans and configurations. All or nothing: a section
 * holding a block that may only appear once (the header, the activity, the
 * comments...) is refused whole, with the type in `detail`, rather than
 * copied without it.
 */
export function duplicateSection(
  layout: ProfileLayout,
  sectionId: string,
): Outcome {
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  if (index < 0) return refuse("not_found");
  if (layout.sections.length >= LAYOUT_LIMITS.sections) return refuse("limit");
  const source = layout.sections[index];
  const blocks = sectionBlocks(source);
  for (const type of new Set(blocks.map((block) => block.type))) {
    const adding = blocks.filter((block) => block.type === type).length;
    if (countOfType(layout, type) + adding > BLOCKS[type].max)
      return refuse("max_of_type", type);
  }
  if ([...layoutBlocks(layout)].length + blocks.length > LAYOUT_LIMITS.blocks)
    return refuse("limit");
  const next = copy(layout);
  const taken = layoutIds(next);
  const clone: LayoutSection =
    source.kind === "canvas"
      ? {
          ...structuredClone(source),
          id: newLayoutId(taken),
          elements: source.elements.map((element) =>
            cloneElement(element, taken),
          ),
        }
      : {
          ...structuredClone(source),
          id: newLayoutId(taken),
          columns: source.columns.map((column) => ({
            ...structuredClone(column),
            id: newLayoutId(taken),
            blocks: column.blocks.map((block) => ({
              ...structuredClone(block),
              id: newLayoutId(taken),
            })),
          })),
        };
  next.sections.splice(index + 1, 0, clone);
  return commit(next, clone.id);
}

/** A copy of an element with a new id, and a new id for the block it embeds. */
export function cloneElement(
  element: CanvasElement,
  taken: Set<string>,
): CanvasElement {
  const clone = { ...structuredClone(element), id: newLayoutId(taken) };
  if (clone.type === "block")
    clone.config.block = { ...clone.config.block, id: newLayoutId(taken) };
  return clone;
}

export function stepSection(
  layout: ProfileLayout,
  sectionId: string,
  direction: -1 | 1,
): Outcome {
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  if (index < 0) return refuse("not_found");
  const target = index + direction;
  if (target < 0 || target >= layout.sections.length) return refuse("edge");
  const next = copy(layout);
  const [section] = next.sections.splice(index, 1);
  next.sections.splice(target, 0, section);
  return commit(next, sectionId);
}

/**
 * Changes a section's columns. Columns that remain keep their blocks; the
 * blocks of columns that go are appended, in order, to the last column that
 * remains, so changing the template never deletes anything.
 */
export function setSectionSpans(
  layout: ProfileLayout,
  sectionId: string,
  spans: readonly number[],
): Outcome {
  if (!validSpans(spans)) return refuse("span");
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  if (index < 0) return refuse("not_found");
  const next = copy(layout);
  const section = next.sections[index];
  if (section.kind !== "flow") return refuse("canvas", sectionId);
  const taken = layoutIds(next);
  const kept = section.columns.slice(0, spans.length);
  const dropped = section.columns.slice(spans.length);
  const last = kept.at(-1)!;
  for (const column of dropped) last.blocks.push(...column.blocks);
  if (last.blocks.length > LAYOUT_LIMITS.blocksPerColumn)
    return refuse("limit");
  while (kept.length < spans.length)
    kept.push({ id: newLayoutId(taken), span: 0, blocks: [] });
  section.columns = kept.map((column, at) => ({ ...column, span: spans[at] }));
  return commit(next, sectionId);
}

/**
 * Moves the divider after column `divider` by `delta` twelfths, taking from
 * one neighbour what it gives the other. Clamped so neither falls under the
 * minimum; a move that cannot change anything is refused so the editor can
 * say so instead of appearing to ignore the gesture.
 */
export function resizeColumns(
  layout: ProfileLayout,
  sectionId: string,
  divider: number,
  delta: number,
): Outcome {
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  if (index < 0) return refuse("not_found");
  const current = layout.sections[index];
  if (current.kind !== "flow") return refuse("canvas", sectionId);
  const columns = current.columns;
  const left = columns[divider];
  const right = columns[divider + 1];
  if (!left || !right) return refuse("not_found");
  const step = Math.round(delta);
  const clamped = Math.max(
    MIN_COLUMN_SPAN - left.span,
    Math.min(step, right.span - MIN_COLUMN_SPAN),
  );
  if (clamped === 0) return refuse("span");
  const next = copy(layout);
  const changed = (next.sections[index] as FlowSection).columns;
  changed[divider].span += clamped;
  changed[divider + 1].span -= clamped;
  return commit(next, sectionId);
}

/** A flow section's settings; a canvas has `updateCanvas`. */
export function updateSection(
  layout: ProfileLayout,
  sectionId: string,
  patch: Partial<SectionSettings>,
): Outcome {
  const index = layout.sections.findIndex(
    (section) => section.id === sectionId,
  );
  if (index < 0) return refuse("not_found");
  const next = copy(layout);
  const section = next.sections[index];
  if (section.kind !== "flow") return refuse("canvas", sectionId);
  next.sections[index] = { ...section, ...patch };
  return commit(next, sectionId);
}

export function updatePage(
  layout: ProfileLayout,
  patch: Partial<LayoutPage>,
): Outcome {
  const parsed = pageSchema.safeParse({ ...layout.page, ...patch });
  if (!parsed.success)
    return refuse("invalid", parsed.error.issues[0]?.message);
  const next = copy(layout);
  next.page = parsed.data;
  return commit(next);
}

/**
 * Replaces the layout with a template. The owner's header carries over (its
 * identity, its toggles and its style), taking only the template's shape for
 * it (a card in a sidebar, centred in a single column); every other block is
 * the template's, with fresh identities. The page settings carry over too.
 * Undoable like any other edit, so the editor only has to confirm it. The
 * locale picks the language of any words a template puts on a canvas.
 */
export function applyTemplate(
  layout: ProfileLayout,
  templateId: string,
  locale: TemplateLocale = "pt-BR",
): Outcome {
  const template = findTemplate(templateId);
  if (!template) return refuse("not_found");
  const owned = [...layoutBlocks(layout)].find(
    (block) => block.type === "identity",
  );
  const taken = new Set(owned ? [owned.id] : []);
  const next = template.build(() => newLayoutId(taken), locale);
  next.page = { ...layout.page };
  if (owned)
    for (const section of next.sections) {
      if (section.kind !== "flow") continue;
      for (const column of section.columns)
        column.blocks = column.blocks.map((block) =>
          block.type === "identity"
            ? {
                ...structuredClone(owned),
                config: {
                  ...structuredClone(owned.config),
                  variant: block.config.variant,
                },
              }
            : block,
        );
    }
  return commit(next);
}
