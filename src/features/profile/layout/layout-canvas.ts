import { z } from "zod";
import {
  ALL_DEVICES,
  CANVAS_ASPECT,
  LAYOUT_ID,
  LAYOUT_LIMITS,
  MIN_ELEMENT_SIZE,
  blockVisibilitySchema,
  bodyText,
  canvasSectionShape,
  hexColor,
  imageSourceSchema,
  lineText,
  type BlockVisibility,
} from "./profile-layout";

/**
 * What a canvas holds.
 *
 * A canvas is a fixed-aspect artboard; its elements are placed by a box in
 * canvas units, where 1 is the canvas width: x and w run from 0 to 1, y and
 * h from 0 to the canvas's aspect (its height over its width). The renderer
 * turns those into percentages, so the artboard scales as one picture on
 * any screen, and the editor's arithmetic (`studio-geometry.ts`) stays in
 * the same units whatever the zoom.
 *
 * The elements' order in the array is their z-order (later is in front) and
 * the reading order a screen reader follows, which is also the order the
 * phone "stack" mode draws them in. Each element has its own per-device
 * visibility, a rotation, an opacity and a lock the editor honours.
 *
 * Four kinds: an image (a layout media, a screenshot or a cover), a text, a
 * shape, and a block, which embeds one of a few bounded block types (the
 * ones with a height of their own, drawn clipped to the box) so a canvas
 * can hold the profile's numbers or links, not only decoration. Block
 * counts and singleton rules apply across the flow and every canvas.
 */

type Tri = readonly [pt: string, en: string, es: string];

export const ELEMENT_TYPES = ["image", "text", "shape", "block"] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

export const ELEMENT_NAMES: Record<ElementType, Tri> = {
  image: ["Imagem", "Image", "Imagen"],
  text: ["Texto", "Text", "Texto"],
  shape: ["Forma", "Shape", "Forma"],
  block: ["Bloco", "Block", "Bloque"],
};

/** The block types a canvas may embed: bounded, no feeds, no walls. */
export const EMBEDDABLE_BLOCK_TYPES = [
  "stats",
  "social",
  "heading",
  "shortcuts",
  "image",
] as const;
export type EmbeddableBlockType = (typeof EMBEDDABLE_BLOCK_TYPES)[number];

export function isEmbeddableBlockType(
  type: string,
): type is EmbeddableBlockType {
  return (EMBEDDABLE_BLOCK_TYPES as readonly string[]).includes(type);
}

const unit = z.number().min(0).max(1);
const length = z.number().min(MIN_ELEMENT_SIZE).max(1);
const vertical = z.number().min(0).max(CANVAS_ASPECT.max);
const verticalLength = z.number().min(MIN_ELEMENT_SIZE).max(CANVAS_ASPECT.max);

/** Position and size in canvas units; `layoutIssues` checks the box fits. */
export const elementBoxSchema = z.strictObject({
  x: unit,
  y: vertical,
  w: length,
  h: verticalLength,
});
export type ElementBox = z.infer<typeof elementBoxSchema>;

const radius = z.enum(["none", "sm", "md", "lg"]);

export const elementConfigs = {
  image: z.strictObject({
    /** Null is a placeholder the editor fills; visitors see nothing there. */
    source: imageSourceSchema.nullable(),
    alt: lineText(LAYOUT_LIMITS.alt),
    fit: z.enum(["cover", "contain"]),
    radius: z.enum(["none", "sm", "md", "lg", "full"]),
    shadow: z.enum(["none", "sm", "md", "lg"]),
  }),
  text: z.strictObject({
    text: bodyText(LAYOUT_LIMITS.canvasText),
    font: z.enum(["display", "body", "mono"]),
    /** Font size as a fraction of the canvas width; drawn no smaller than 12px. */
    size: z.number().min(0.01).max(0.2),
    weight: z.enum(["regular", "semibold", "bold"]),
    align: z.enum(["start", "center", "end"]),
    /** Null is the theme's text colour, so the words read in every theme. */
    color: hexColor.nullable(),
    background: hexColor.nullable(),
    radius,
    padding: z.enum(["none", "sm", "md"]),
  }),
  shape: z.strictObject({
    shape: z.enum(["rect", "circle", "line"]),
    fill: hexColor.nullable(),
    stroke: hexColor.nullable(),
    strokeWidth: z.number().int().min(0).max(8),
    radius,
  }),
} as const;

export type ElementConfig<T extends Exclude<ElementType, "block">> = z.infer<
  (typeof elementConfigs)[T]
>;

/** The floor a canvas text is drawn at, however small its fraction. */
export const MIN_TEXT_PX = 12;

/**
 * What a new element starts with. Nothing here may disappear in one of the
 * site's themes: a text takes the theme's colour (null) rather than a fixed
 * white that vanished on a light page, and a shape the site's accent, which
 * reads on the dark and the light pages alike (over 3:1 on each, what a
 * graphic needs), rather than a dark slate that vanished on a dark one.
 */
export const ELEMENT_DEFAULTS = {
  image: (): ElementConfig<"image"> => ({
    source: null,
    alt: "",
    fit: "cover",
    radius: "md",
    shadow: "none",
  }),
  text: (): ElementConfig<"text"> => ({
    text: "",
    font: "display",
    size: 0.04,
    weight: "bold",
    align: "start",
    color: null,
    background: null,
    radius: "none",
    padding: "none",
  }),
  shape: (): ElementConfig<"shape"> => ({
    shape: "rect",
    fill: "#5865f2",
    stroke: null,
    strokeWidth: 0,
    radius: "md",
  }),
} as const;

/** Where a new element lands when the editor gives no box: a quarter of the width, near the top left. */
export const DEFAULT_ELEMENT_BOX: Record<ElementType, ElementBox> = {
  image: { x: 0.05, y: 0.05, w: 0.3, h: 0.3 },
  text: { x: 0.05, y: 0.05, w: 0.5, h: 0.1 },
  shape: { x: 0.05, y: 0.05, w: 0.25, h: 0.25 },
  block: { x: 0.05, y: 0.05, w: 0.4, h: 0.25 },
};

const elementShape = {
  id: z.string().regex(LAYOUT_ID),
  box: elementBoxSchema,
  /** Degrees, clockwise, around the box's centre. */
  rotation: z.number().min(-180).max(180),
  opacity: z.number().min(0.1).max(1),
  /** The editor refuses to move or resize it; the renderer ignores it. */
  locked: z.boolean(),
  visibility: blockVisibilitySchema,
};

/**
 * Built with the embeddable block union from the registry, which imports
 * this module for the pieces above. The registry calls this once and exports
 * the result.
 */
export function canvasSectionSchemaFor<Block extends z.ZodType>(
  embeddedBlock: Block,
) {
  const element = z.discriminatedUnion("type", [
    z.strictObject({
      ...elementShape,
      type: z.literal("image"),
      config: elementConfigs.image,
    }),
    z.strictObject({
      ...elementShape,
      type: z.literal("text"),
      config: elementConfigs.text,
    }),
    z.strictObject({
      ...elementShape,
      type: z.literal("shape"),
      config: elementConfigs.shape,
    }),
    z.strictObject({
      ...elementShape,
      type: z.literal("block"),
      config: z.strictObject({ block: embeddedBlock }),
    }),
  ]);
  const section = z.strictObject({
    ...canvasSectionShape(),
    elements: z.array(element).max(LAYOUT_LIMITS.elementsPerCanvas),
  });
  return { element, section };
}

/** The precision boxes and rotations are kept at: a ten-thousandth of the width. */
const PRECISION = 10_000;

export function roundUnit(value: number) {
  const rounded = Math.round(value * PRECISION) / PRECISION;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * A box that fits a canvas of this aspect: no smaller than the minimum, no
 * larger than the canvas, and moved (never shrunk, unless it cannot fit)
 * back inside when it hangs over an edge. The one clamp every operation
 * and the editor's live preview share, so a drop lands where the drag showed.
 */
export function clampBox(box: ElementBox, aspect: number): ElementBox {
  const w = Math.min(Math.max(box.w, MIN_ELEMENT_SIZE), 1);
  const h = Math.min(Math.max(box.h, MIN_ELEMENT_SIZE), aspect);
  const x = Math.min(Math.max(box.x, 0), 1 - w);
  const y = Math.min(Math.max(box.y, 0), aspect - h);
  return { x: roundUnit(x), y: roundUnit(y), w: roundUnit(w), h: roundUnit(h) };
}

/** Whether a box lies inside a canvas of this aspect, with a hair of tolerance for arithmetic. */
export function boxFits(box: ElementBox, aspect: number) {
  const slack = 1 / PRECISION;
  return (
    box.x >= -slack &&
    box.y >= -slack &&
    box.x + box.w <= 1 + slack &&
    box.y + box.h <= aspect + slack
  );
}

/** A rotation folded into -180..180 (a half turn keeps its sign) and kept to a tenth of a degree. */
export function normalizeRotation(degrees: number) {
  if (!Number.isFinite(degrees)) return 0;
  let turned = ((((degrees + 180) % 360) + 360) % 360) - 180;
  if (turned === -180 && degrees > 0) turned = 180;
  turned = Math.round(turned * 10) / 10;
  return Object.is(turned, -0) ? 0 : turned;
}

export type NewElementOptions = {
  box?: Partial<ElementBox>;
  config?: Record<string, unknown>;
};

/** An element of a type (image, text or shape), with its defaults and a fresh identity. */
export function createElement<T extends Exclude<ElementType, "block">>(
  type: T,
  id: string,
  aspect: number,
  options: NewElementOptions = {},
): {
  id: string;
  type: T;
  box: ElementBox;
  rotation: number;
  opacity: number;
  locked: boolean;
  visibility: BlockVisibility;
  config: ElementConfig<T>;
} {
  const defaults = ELEMENT_DEFAULTS[type]() as ElementConfig<T>;
  return {
    id,
    type,
    box: clampBox({ ...DEFAULT_ELEMENT_BOX[type], ...options.box }, aspect),
    rotation: 0,
    opacity: 1,
    locked: false,
    visibility: { ...ALL_DEVICES },
    config: { ...defaults, ...options.config } as ElementConfig<T>,
  };
}

export function elementName(type: ElementType, index: 0 | 1 | 2) {
  return ELEMENT_NAMES[type][index];
}
