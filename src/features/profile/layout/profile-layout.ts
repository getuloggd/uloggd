import { z } from "zod";

/**
 * The document a Profile Studio layout is stored as.
 *
 * A profile is a list of sections, each one to three columns on a twelve
 * column grid, each a stack of blocks: a block has a place in reading order
 * rather than coordinates, so the same document can be laid out for a
 * phone, a tablet and a desktop without anybody designing three pages, and
 * a screen reader reads it in the order the owner arranged it.
 *
 * Every block is one of the types registered in `layout-blocks.ts`, with a
 * configuration that registry validates. Nothing here is markup or code:
 * the renderer owns how each type looks, and the document only says which,
 * where and with which options. Text always takes the theme's colours.
 * Images are references (a layout media id, a screenshot's public id, a
 * catalogue slug) resolved through the owner's own reads, never a URL. That
 * is what lets the server refuse anything it does not recognise and keeps
 * user content out of the page's structure.
 *
 * This module is pure and shared: the API validates with it, the server
 * renderer reads with it, the editor edits through it.
 */

/** Bumped when the document changes shape; `readStoredLayout` upgrades older ones. */
export const LAYOUT_SCHEMA = 2;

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
  /** An image's description for assistive technology. */
  alt: 140,
  textBody: 4_000,
  games: 24,
} as const;

/** Stable identities: random, lowercase, never derived from position. */
export const LAYOUT_ID = /^[a-z0-9]{6,16}$/;
const id = z.string().regex(LAYOUT_ID);

/** Catalogue slugs, the same identity the showcase's game cards use. */
export const GAME_SLUG = /^[a-z0-9-]{1,80}$/;
/** A list folder's, a screenshot's or a layout media's public id. */
export const PUBLIC_REF = /^[0-9A-Za-z]{8,24}$/;

/**
 * Text the owner types. Control characters are refused: they draw nothing,
 * and NUL is not even storable in jsonb, so it would fail in the database as
 * a server error the editor retries forever. A single line takes no line
 * breaks either; a body keeps newlines and tabs.
 */
const LINE_CONTROLS = /[\u0000-\u001f\u007f-\u009f]/u;
const BODY_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

export function lineText(max: number) {
  return z
    .string()
    .max(max)
    .refine((value) => !LINE_CONTROLS.test(value), {
      message: "Text must not contain control characters or line breaks.",
    });
}

export function bodyText(max: number) {
  return z
    .string()
    .max(max)
    .refine((value) => !BODY_CONTROLS.test(value), {
      message: "Text must not contain control characters.",
    });
}

export const DEVICES = ["mobile", "tablet", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

/**
 * Where an image comes from. Never a URL: a layout media the owner uploaded
 * (`media`, by its public id), one of the owner's screenshots (`screenshot`,
 * by its public id) or a game's cover from the catalogue (`cover`, by slug).
 * The renderer resolves each through the owner's own reads, so a reference
 * to somebody else's picture, or to one that is gone, resolves to nothing.
 */
export const imageSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("media"),
    id: z.string().regex(PUBLIC_REF),
  }),
  z.strictObject({
    kind: z.literal("screenshot"),
    id: z.string().regex(PUBLIC_REF),
  }),
  z.strictObject({
    kind: z.literal("cover"),
    slug: z.string().regex(GAME_SLUG),
  }),
]);
export type ImageSource = z.infer<typeof imageSourceSchema>;

/** A stable key for one source, for caches and the resolved map. */
export function imageSourceKey(source: ImageSource) {
  return source.kind === "cover"
    ? `cover:${source.slug}`
    : `${source.kind}:${source.id}`;
}

/**
 * What sits behind a section or a block: an image, darkened by
 * `dim` percent so text stays readable over it. There is no background
 * colour (the owner's decision: the page keeps the theme's own surfaces);
 * documents saved with one lose it on read (`upgradeLayout`). Null is no
 * background at all; a background whose `media` is still null is one
 * waiting for its picture (a template's), which draws nothing until then.
 *
 * `tone` says whether the background is light or dark, which decides the
 * theme the site's own colours take over it (its text, panels and lines),
 * whatever the visitor's theme: a dark background keeps light text on a
 * light page. `auto` works it out from what is drawn (`backgroundTone` in
 * the layout grid): an image darkened by half or more is dark; anything
 * else, and a background that draws nothing, leaves the theme alone.
 */
export const BACKGROUND_TONES = ["auto", "light", "dark"] as const;
export type BackgroundToneChoice = (typeof BACKGROUND_TONES)[number];

export const backgroundSchema = z.strictObject({
  media: imageSourceSchema.nullable(),
  fit: z.enum(["cover", "contain"]),
  position: z.enum(["center", "top", "bottom"]),
  dim: z.number().int().min(0).max(80),
  tone: z.enum(BACKGROUND_TONES),
});
export type LayoutBackground = z.infer<typeof backgroundSchema>;

export const DEFAULT_BACKGROUND: LayoutBackground = {
  media: null,
  fit: "cover",
  position: "center",
  dim: 0,
  tone: "auto",
};

export const blockStyleSchema = z.strictObject({
  /** The block's own surface: none sits on the page, panel and outline frame it. */
  surface: z.enum(["none", "panel", "outline"]),
  padding: z.enum(["none", "sm", "md", "lg"]),
  /** Horizontal alignment of the block's content. */
  align: z.enum(["start", "center", "end"]),
  /** A minimum height, for blocks that should hold their place when short. */
  height: z.enum(["auto", "sm", "md", "lg", "xl"]),
  background: backgroundSchema.nullable(),
  /**
   * Corner radius. none is the default, the surface's own corners (12px on a
   * panel or an outline, square without one); the editor calls it that.
   */
  radius: z.enum(["none", "sm", "md", "lg", "xl"]),
  /** The border, over the surface's: none draws no border, even on a panel. */
  border: z.enum(["none", "subtle", "strong"]),
  shadow: z.enum(["none", "sm", "md", "lg"]),
});
export type BlockStyle = z.infer<typeof blockStyleSchema>;

/**
 * The border a block is drawn with. An outline is nothing but its line, so
 * one with no border of its own keeps the subtle one rather than vanishing;
 * the editor shows that value and offers no "none" beside an outline.
 */
export function blockBorder(
  style: Pick<BlockStyle, "surface" | "border">,
): BlockStyle["border"] {
  return style.surface === "outline" && style.border === "none"
    ? "subtle"
    : style.border;
}

/** The style fields schema 2 added, as a schema 1 block receives them. */
export const BLOCK_STYLE_ADDITIONS: Pick<
  BlockStyle,
  "background" | "radius" | "border" | "shadow"
> = {
  background: null,
  radius: "none",
  border: "none",
  shadow: "none",
};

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

const flowSectionShape = {
  kind: z.literal("flow"),
  id,
  gap: z.enum(["sm", "md", "lg"]),
  /** Whether a tablet keeps the columns side by side or stacks them. */
  tablet: z.enum(["columns", "stack"]),
  /** Stacked order: reverse puts the last column first, for sidebars on the right. */
  stackOrder: z.enum(["natural", "reverse"]),
  surface: z.enum(["none", "panel"]),
  /** Vertical alignment of columns of unequal height. */
  valign: z.enum(["start", "center", "stretch"]),
  background: backgroundSchema.nullable(),
};

/** A flow section's settings, the ones `updateSection` patches. */
export type SectionSettings = {
  gap: "sm" | "md" | "lg";
  tablet: "columns" | "stack";
  stackOrder: "natural" | "reverse";
  surface: "none" | "panel";
  valign: "start" | "center" | "stretch";
};

/**
 * Built with the block union from the registry, which imports this module
 * for the shared pieces above. The registry calls this once and exports the
 * result.
 */
export function layoutSchemaFor<Block extends z.ZodType>(block: Block) {
  const column = z.strictObject({
    id,
    span: z.number().int().min(MIN_COLUMN_SPAN).max(GRID_COLUMNS),
    blocks: z.array(block).max(LAYOUT_LIMITS.blocksPerColumn),
  });
  const flow = z.strictObject({
    ...flowSectionShape,
    columns: z.array(column).min(1).max(LAYOUT_LIMITS.columnsPerSection),
  });
  return z.strictObject({
    schema: z.literal(LAYOUT_SCHEMA),
    page: pageSchema,
    sections: z.array(flow).min(1).max(LAYOUT_LIMITS.sections),
  });
}

export const DEFAULT_SECTION: SectionSettings & {
  kind: "flow";
  background: LayoutBackground | null;
} = {
  kind: "flow",
  gap: "md",
  tablet: "columns",
  stackOrder: "natural",
  surface: "none",
  valign: "start",
  background: null,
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
