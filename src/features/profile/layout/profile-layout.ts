import { z } from "zod";

/**
 * The document a Profile Studio layout is stored as.
 *
 * A profile is a list of sections; a section is one to three columns on a
 * twelve column grid; a column is a stack of blocks. That is the whole model,
 * and it is deliberately not free positioning: a block has a place in reading
 * order rather than coordinates, so the same document can be laid out for a
 * phone, a tablet and a desktop without anybody designing three pages, and a
 * screen reader reads it in the order the owner arranged it.
 *
 * Every block is one of the types registered in `layout-blocks.ts`, with a
 * configuration that registry validates. Nothing here is markup or code: the
 * renderer owns how each type looks, and the document only says which, where
 * and with which options. That is what lets the server refuse anything it does
 * not recognise and keeps user content out of the page's structure.
 *
 * This module is pure and shared: the API validates with it, the server
 * renderer reads with it, the editor edits through it.
 */

/** Bumped when the document changes shape; `readStoredLayout` upgrades older ones. */
export const LAYOUT_SCHEMA = 1;

export const GRID_COLUMNS = 12;
/** A column narrower than a quarter of the page has no room for a block. */
export const MIN_COLUMN_SPAN = 3;
/** The narrowest a column may be on a tablet before the section stacks. */
export const MIN_TABLET_SPAN = 4;

export const LAYOUT_LIMITS = {
  sections: 12,
  columnsPerSection: 3,
  blocksPerColumn: 12,
  blocks: 40,
  /**
   * UTF-8 bytes of the serialized document. The database refuses anything
   * over 64 KiB of stored jsonb; this leaves room for its own overhead and
   * gives the editor a number it can check before a save is refused.
   */
  bytes: 48_000,
  title: 60,
  heading: 80,
  caption: 140,
  textBody: 4_000,
  games: 24,
} as const;

/** Stable identities: random, lowercase, never derived from position. */
export const LAYOUT_ID = /^[a-z0-9]{6,16}$/;
const id = z.string().regex(LAYOUT_ID);

export const DEVICES = ["mobile", "tablet", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

export const blockStyleSchema = z.strictObject({
  /** The block's own surface: none sits on the page, panel and outline frame it. */
  surface: z.enum(["none", "panel", "outline"]),
  padding: z.enum(["none", "sm", "md", "lg"]),
  /** Horizontal alignment of the block's content. */
  align: z.enum(["start", "center", "end"]),
  /** A minimum height, for blocks that should hold their place when short. */
  height: z.enum(["auto", "sm", "md", "lg", "xl"]),
});
export type BlockStyle = z.infer<typeof blockStyleSchema>;

export const blockVisibilitySchema = z.strictObject({
  mobile: z.boolean(),
  tablet: z.boolean(),
  desktop: z.boolean(),
});
export type BlockVisibility = z.infer<typeof blockVisibilitySchema>;

export const pageSchema = z.strictObject({
  /** standard keeps the site's reading width; wide uses the whole content area. */
  width: z.enum(["standard", "wide"]),
  /** The space between sections. */
  density: z.enum(["compact", "comfortable", "spacious"]),
});
export type LayoutPage = z.infer<typeof pageSchema>;

const sectionShape = {
  id,
  gap: z.enum(["sm", "md", "lg"]),
  /** Whether a tablet keeps the columns side by side or stacks them. */
  tablet: z.enum(["columns", "stack"]),
  /** Stacked order: reverse puts the last column first, for sidebars on the right. */
  stackOrder: z.enum(["natural", "reverse"]),
  surface: z.enum(["none", "panel"]),
  /** Vertical alignment of columns of unequal height. */
  valign: z.enum(["start", "center", "stretch"]),
};

export type SectionSettings = {
  gap: "sm" | "md" | "lg";
  tablet: "columns" | "stack";
  stackOrder: "natural" | "reverse";
  surface: "none" | "panel";
  valign: "start" | "center" | "stretch";
};

/**
 * Built with the block union from the registry, which imports this module for
 * the shared pieces above. The registry calls this once and exports the result.
 */
export function layoutSchemaFor<Block extends z.ZodType>(block: Block) {
  const column = z.strictObject({
    id,
    span: z.number().int().min(MIN_COLUMN_SPAN).max(GRID_COLUMNS),
    blocks: z.array(block).max(LAYOUT_LIMITS.blocksPerColumn),
  });
  const section = z.strictObject({
    ...sectionShape,
    columns: z.array(column).min(1).max(LAYOUT_LIMITS.columnsPerSection),
  });
  return z.strictObject({
    schema: z.literal(LAYOUT_SCHEMA),
    page: pageSchema,
    sections: z.array(section).min(1).max(LAYOUT_LIMITS.sections),
  });
}

export const DEFAULT_SECTION: SectionSettings = {
  gap: "md",
  tablet: "columns",
  stackOrder: "natural",
  surface: "none",
  valign: "start",
};

export const DEFAULT_PAGE: LayoutPage = {
  width: "standard",
  density: "comfortable",
};

export const ALL_DEVICES: BlockVisibility = {
  mobile: true,
  tablet: true,
  desktop: true,
};

/** UTF-8 size of a document as it will travel and be stored. */
export function layoutBytes(document: unknown) {
  return new TextEncoder().encode(JSON.stringify(document)).length;
}

/**
 * Where each column of a section goes on each device, on a twelve column grid.
 *
 * Desktop uses the owner's spans. A phone always stacks. A tablet keeps the
 * columns when the owner asked and every column can be at least a third of the
 * width; otherwise it stacks, because a 190px column is not a column. Spans
 * narrower than a third are widened on a tablet and the section stacks if that
 * no longer fits, so the outcome is decided here and not by the browser
 * wrapping whatever overflows.
 */
export type ColumnPlacement = Record<Device, { span: number; order: number }>;

export function resolveSectionGrid(section: {
  tablet: SectionSettings["tablet"];
  stackOrder: SectionSettings["stackOrder"];
  columns: { span: number }[];
}): ColumnPlacement[] {
  const count = section.columns.length;
  const stacked = (index: number) => ({
    span: GRID_COLUMNS,
    order: section.stackOrder === "reverse" ? count - 1 - index : index,
  });
  // Narrow columns are widened to the tablet minimum, and what they gain is
  // taken from the widest column that can spare it: a 3/9 sidebar becomes 4/8.
  const tabletSpans = section.columns.map((column) =>
    Math.max(column.span, MIN_TABLET_SPAN),
  );
  let excess = tabletSpans.reduce((sum, span) => sum + span, 0) - GRID_COLUMNS;
  while (excess > 0) {
    const widest = tabletSpans.indexOf(Math.max(...tabletSpans));
    if (tabletSpans[widest] <= MIN_TABLET_SPAN) break;
    tabletSpans[widest]--;
    excess--;
  }
  const tabletFits = section.tablet === "columns" && excess <= 0;
  return section.columns.map((column, index) => ({
    mobile: stacked(index),
    tablet: tabletFits
      ? { span: tabletSpans[index], order: index }
      : stacked(index),
    desktop: { span: column.span, order: index },
  }));
}

/** Whether a section is side by side on a device, for the editor's labels. */
export function sectionStacksOn(
  section: Parameters<typeof resolveSectionGrid>[0],
  device: Device,
) {
  return (
    section.columns.length > 1 &&
    resolveSectionGrid(section).every(
      (placement) => placement[device].span === GRID_COLUMNS,
    )
  );
}
