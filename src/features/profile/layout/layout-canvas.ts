import { z } from "zod";
import {
  ALL_DEVICES,
  CANVAS_ASPECT,
  LAYOUT_ID,
  LAYOUT_LIMITS,
  MIN_BOX_SIZE,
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
 * the reading order a screen reader follows. The phone "stack" mode draws
 * them by position instead (`stackOrder`: top to bottom, then left to right
 * along a row), through CSS order. Each element has its own per-device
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
const length = z.number().min(MIN_BOX_SIZE).max(1);
const vertical = z.number().min(0).max(CANVAS_ASPECT.max);
const verticalLength = z.number().min(MIN_BOX_SIZE).max(CANVAS_ASPECT.max);

/** Position and size in canvas units; `layoutIssues` checks the box fits. */
export const elementBoxSchema = z.strictObject({
  x: unit,
  y: vertical,
  w: length,
  h: verticalLength,
});
export type ElementBox = z.infer<typeof elementBoxSchema>;

const radius = z.enum(["none", "sm", "md", "lg"]);

/** A line's thickness: as thin as a pixel at the reference width, as thick as a twentieth of it. */
export const LINE_THICKNESS = { default: 0.003, max: 0.05 } as const;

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
    /**
     * No colour and no background of its own: the words are the theme's
     * text colour, read where they are drawn, so they follow the visitor's
     * theme and the tone of the background behind them. (The corners went
     * with the background they rounded.)
     */
    padding: z.enum(["none", "sm", "md"]),
  }),
  shape: z.strictObject({
    shape: z.enum(["rect", "circle", "line"]),
    fill: hexColor.nullable(),
    stroke: hexColor.nullable(),
    /** A rectangle's or a circle's border, in pixels. */
    strokeWidth: z.number().int().min(0).max(8),
    radius,
    /**
     * A line's thickness, as a fraction of the canvas width, so it scales
     * with the canvas like everything else. Absent on a line saved before
     * it existed, which keeps its `strokeWidth` in pixels at the reference
     * width (`lineThickness`).
     */
    thickness: z.number().min(MIN_BOX_SIZE).max(LINE_THICKNESS.max).optional(),
  }),
} as const;

export type ElementConfig<T extends Exclude<ElementType, "block">> = z.infer<
  (typeof elementConfigs)[T]
>;

/** The floor a canvas text is drawn at in a phone's stacked column, and the size the editor warns under. */
export const MIN_TEXT_PX = 12;

/**
 * The width, in CSS pixels at the browser's usual 16px root, a canvas is
 * laid out at before it is scaled to the room it has. Texts and embedded
 * blocks are set at this width (a box 0.4 wide is 400px wide, a text of
 * size 0.05 is 50px) and then scaled as one picture, so they wrap, reflow
 * and fill their boxes the same way in the editor, the preview and the
 * visitor's page at every width (`canvasContentClass` in the layout grid).
 */
export const CANVAS_REFERENCE_WIDTH = 1000;

/**
 * The reference width as it is written: in rem. The blocks' type and
 * spacing are in rem, which a reader's larger text setting (or the
 * browser's own) grows; a reference in rem grows with them, so a block
 * wraps in the same places for everybody and only the final scale differs.
 */
export const CANVAS_REFERENCE_REM = CANVAS_REFERENCE_WIDTH / 16;

/**
 * What a new element starts with. Nothing here may disappear in one of the
 * site's themes: a text has the theme's colour (it has no other), and a
 * shape the site's accent, which reads on the dark and the light pages
 * alike (over 3:1 on each, what a graphic needs), rather than a dark slate
 * that vanished on a dark one.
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

/**
 * A line's stroke, in canvas units: its own `thickness`, or, on a line saved
 * before that existed, its `strokeWidth` in pixels at the reference width
 * (never under a pixel there).
 */
export function lineThickness(config: ElementConfig<"shape">) {
  return (
    config.thickness ?? Math.max(config.strokeWidth, 1) / CANVAS_REFERENCE_WIDTH
  );
}

/** Whether an element is a line, whose box hugs its stroke. */
export function isLine(element: { type: string; config: unknown }) {
  return (
    element.type === "shape" &&
    (element.config as { shape?: string }).shape === "line"
  );
}

/**
 * The smallest box the editor lets an element take: a line may be as thin
 * as its stroke, anything else `MIN_ELEMENT_SIZE`.
 */
export function minimumSize(element: { type: string; config: unknown }) {
  return isLine(element) ? MIN_BOX_SIZE : MIN_ELEMENT_SIZE;
}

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
 * A box that fits a canvas of this aspect: no smaller than `min` (the
 * schema's floor unless the caller asks for more, so a line's thin box is
 * never fattened), no larger than the canvas, and moved (never shrunk,
 * unless it cannot fit) back inside when it hangs over an edge. The one
 * clamp every operation and the editor's live preview share, so a drop
 * lands where the drag showed.
 */
export function clampBox(
  box: ElementBox,
  aspect: number,
  min: number = MIN_BOX_SIZE,
): ElementBox {
  const w = Math.min(Math.max(box.w, min), 1);
  const h = Math.min(Math.max(box.h, min), aspect);
  const x = Math.min(Math.max(box.x, 0), 1 - w);
  const y = Math.min(Math.max(box.y, 0), aspect - h);
  return { x: roundUnit(x), y: roundUnit(y), w: roundUnit(w), h: roundUnit(h) };
}

export function boxesEqual(a: ElementBox, b: ElementBox) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/**
 * A box whose height becomes what its content measures (in canvas units),
 * its top kept where it is unless the canvas ends first, when it moves up.
 */
export function hugBox(
  box: ElementBox,
  height: number,
  aspect: number,
  min: number = MIN_BOX_SIZE,
): ElementBox {
  const h = Math.min(Math.max(height, min), aspect);
  return clampBox({ ...box, y: Math.min(box.y, aspect - h), h }, aspect, min);
}

/**
 * An image's frame in its picture's proportions: as wide as it was, as tall
 * as the picture is for that width (narrower when the canvas is not that
 * tall), around the same centre, inside the canvas.
 */
export function fitBoxToPicture(
  box: ElementBox,
  natural: { width: number; height: number },
  aspect: number,
): ElementBox {
  if (!(natural.width > 0 && natural.height > 0)) return box;
  const ratio = natural.height / natural.width;
  let w = box.w;
  let h = w * ratio;
  if (h > aspect) {
    h = aspect;
    w = h / ratio;
  }
  return clampBox(
    {
      x: box.x + box.w / 2 - w / 2,
      y: box.y + box.h / 2 - h / 2,
      w,
      h,
    },
    aspect,
    MIN_ELEMENT_SIZE,
  );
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

/** How far a new or copied element steps from one already in its place: 3% of the width. */
export const CASCADE_STEP = 0.03;

/** The order the steps go in: down and across, then the other ways when an edge stops them. */
const CASCADE_DIRECTIONS = [
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
] as const;

/**
 * Whether a box would sit on a spot already taken: its corner, or its
 * centre, within half a step of another box's on both axes. Exactly on top
 * is the case that matters (a copy that cannot be told from its original),
 * and nearly on top reads the same to the eye.
 */
export function spotTaken(
  box: ElementBox,
  taken: readonly ElementBox[],
  step = CASCADE_STEP,
) {
  const near = (a: number, b: number) => Math.abs(a - b) < step / 2;
  return taken.some(
    (other) =>
      (near(other.x, box.x) && near(other.y, box.y)) ||
      (near(other.x + other.w / 2, box.x + box.w / 2) &&
        near(other.y + other.h / 2, box.y + box.h / 2)),
  );
}

/**
 * Boxes that arrive together (a new element, a paste, the copies of a
 * duplicate), clamped into the canvas and, when any of them would sit on a
 * spot already taken (`spotTaken`), moved together down and across by
 * `CASCADE_STEP` until none does; against the bottom right corner the steps
 * go up and across instead. So a run of additions, pastes or copies fans out
 * and never lands exactly on top of what is there. Should no spot be free,
 * they land where they were asked to.
 */
export function cascadeBoxes(
  boxes: readonly ElementBox[],
  aspect: number,
  taken: readonly ElementBox[],
): ElementBox[] {
  const base = boxes.map((box) => clampBox(box, aspect));
  const free = (placed: readonly ElementBox[]) =>
    !placed.some((box) => spotTaken(box, taken));
  if (free(base)) return base;
  // Steps are taken from where the boxes landed inside the canvas, so one
  // held against an edge moves a whole step the other way.
  const shifted = (dx: number, dy: number) =>
    base.map((box) =>
      clampBox({ ...box, x: box.x + dx, y: box.y + dy }, aspect),
    );
  const most = Math.ceil(Math.max(1, aspect) / CASCADE_STEP);
  for (const [dx, dy] of CASCADE_DIRECTIONS) {
    let previous = base;
    for (let step = 1; step <= most; step++) {
      const next = shifted(dx * step * CASCADE_STEP, dy * step * CASCADE_STEP);
      // Held by the edges: this way has no room left.
      if (
        next.every(
          (box, index) =>
            box.x === previous[index].x && box.y === previous[index].y,
        )
      )
        break;
      if (free(next)) return next;
      previous = next;
    }
  }
  return base;
}

/**
 * The order a canvas's elements follow each other in a phone's stacked
 * column: as they are seen, top to bottom and, along a row, left to right,
 * rather than their layers. An element joins the row above when its top
 * lies within the upper half of that row's first element, so a title and a
 * picture beside it stay in reading order. Answers each id's place.
 */
export function stackOrder(
  elements: readonly { id: string; box: ElementBox }[],
): Map<string, number> {
  const byTop = [...elements].sort(
    (a, b) => a.box.y - b.box.y || a.box.x - b.box.x,
  );
  const rows: { id: string; box: ElementBox }[][] = [];
  for (const element of byTop) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && element.box.y < first.box.y + first.box.h / 2)
      row.push(element);
    else rows.push([element]);
  }
  const order = new Map<string, number>();
  for (const row of rows)
    for (const element of row.sort((a, b) => a.box.x - b.box.x))
      order.set(element.id, order.size);
  return order;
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
