import {
  GRID_COLUMNS,
  MIN_COLUMN_SPAN,
  type Device,
  type LayoutPage,
} from "@/features/profile/layout/profile-layout";
import {
  clampBox,
  type ElementBox,
} from "@/features/profile/layout/layout-canvas";
import { edgeBand } from "@/shared/utils/edge-scroll";

/**
 * The editor's arithmetic, apart from the DOM so it can be tested: where a
 * dragged block would land, how many twelfths a divider has travelled, how
 * wide the canvas frame is for each device and zoom, and when a drag may
 * scroll the canvas.
 */

export type Rect = { left: number; top: number; right: number; bottom: number };

export type ColumnBox = {
  id: string;
  rect: Rect;
  /** The column's blocks in order, without the one being dragged. */
  blocks: { id: string; rect: Rect }[];
};

export type DropTarget = {
  columnId: string;
  /** The block it goes before, or null for the end of the column. */
  before: string | null;
  /** Its index among the column's blocks without the dragged one. */
  index: number;
};

/** How far outside a column a drop still counts as inside it. */
export const DROP_SLACK = 12;

const contains = (rect: Rect, x: number, y: number, slack = 0) =>
  x >= rect.left - slack &&
  x <= rect.right + slack &&
  y >= rect.top - slack &&
  y <= rect.bottom + slack;

/**
 * The place a pointer at (x, y) points to, or null when it is outside every
 * column, which cancels the drop rather than guessing.
 *
 * The column is the one under the pointer (with a little slack, so the gap
 * between two columns does not flicker to nothing); within it, the block goes
 * before the first block whose middle is below the pointer.
 */
export function dropTarget(
  columns: readonly ColumnBox[],
  x: number,
  y: number,
): DropTarget | null {
  const column =
    columns.find((candidate) => contains(candidate.rect, x, y)) ??
    columns.find((candidate) => contains(candidate.rect, x, y, DROP_SLACK));
  if (!column) return null;
  const index = column.blocks.findIndex(
    (block) => y < (block.rect.top + block.rect.bottom) / 2,
  );
  return index < 0
    ? { columnId: column.id, before: null, index: column.blocks.length }
    : { columnId: column.id, before: column.blocks[index].id, index };
}

/**
 * Where the insertion line is drawn for a target: between the two blocks it
 * falls between, at the top of an empty column, or under the last block.
 */
export function indicatorLine(column: ColumnBox, target: DropTarget) {
  const { blocks, rect } = column;
  if (!blocks.length)
    return { left: rect.left, right: rect.right, y: rect.top + 6 };
  const after = blocks[target.index - 1];
  const before = blocks[target.index];
  const y =
    after && before
      ? (after.rect.bottom + before.rect.top) / 2
      : before
        ? before.rect.top - 4
        : after.rect.bottom + 4;
  return { left: rect.left, right: rect.right, y };
}

/** Whole twelfths a divider has moved over a section `width` pixels wide. */
export function spanDelta(dx: number, width: number) {
  if (!(width > 0)) return 0;
  const step = Math.round((dx / width) * GRID_COLUMNS);
  return Object.is(step, -0) ? 0 : step;
}

/**
 * The spans after moving divider `divider` by `delta`, clamped exactly as the
 * operation clamps them, so the live "4 / 8" while dragging is the result the
 * drop will produce.
 */
export function previewSpans(
  spans: readonly number[],
  divider: number,
  delta: number,
) {
  const left = spans[divider];
  const right = spans[divider + 1];
  if (left === undefined || right === undefined) return [...spans];
  const clamped = Math.max(
    MIN_COLUMN_SPAN - left,
    Math.min(Math.round(delta), right - MIN_COLUMN_SPAN),
  );
  const next = [...spans];
  next[divider] = left + clamped;
  next[divider + 1] = right - clamped;
  return next;
}

/**
 * The narrowest container each device is drawn at. The renderer decides by
 * the width of the layout's own container, so the editor previews a device
 * by giving the canvas that width.
 */
export const DEVICE_WIDTH: Record<Device, number> = {
  mobile: 390,
  tablet: 768,
  desktop: 1024,
};

/** The device a container of this width lays out as, as the renderer sees it. */
export function deviceForWidth(width: number): Device {
  return width >= DEVICE_WIDTH.desktop
    ? "desktop"
    : width >= DEVICE_WIDTH.tablet
      ? "tablet"
      : "mobile";
}

/**
 * The canvas frame for a device in `available` pixels: its width in CSS
 * pixels and the zoom that fits it. A phone and a tablet keep their own
 * width; a desktop takes all the room there is and at least its minimum.
 * When the room is narrower than the device the frame is zoomed out rather
 * than squeezed, so it still lays out as that device.
 */
export function deviceFrame(device: Device, available: number) {
  const room = Math.max(available, 1);
  const width =
    device === "desktop"
      ? Math.max(DEVICE_WIDTH.desktop, Math.floor(room))
      : DEVICE_WIDTH[device];
  const zoom = Math.min(1, room / width);
  return { width, zoom: Math.round(zoom * 1000) / 1000 };
}

/**
 * The page's side margin on a device, as the public page has it: 12px on a
 * phone, 24px on a tablet, 32px on a desktop (`.profile-page`'s steps, the
 * gutters of every page), and 12px everywhere on a wide page. The banner
 * bleeds into it, so the canvas frame draws it too.
 */
export function pageGutter(device: Device, page: Pick<LayoutPage, "width">) {
  if (page.width === "wide") return 12;
  return device === "desktop" ? 32 : device === "tablet" ? 24 : 12;
}

/** The frame's own border, around the page and its margins. */
export const FRAME_BORDER = 1;

/** How the desktop canvas is scaled: to fit its room, or at a fixed size. */
export type ZoomChoice = "fit" | 1 | 0.75 | 0.5;

export const ZOOM_CHOICES: readonly ZoomChoice[] = ["fit", 1, 0.75, 0.5];

/**
 * The desktop canvas frame: its width in CSS pixels (the device, the page's
 * margins on both sides and the frame's border) and the zoom it is drawn at
 * in `available` pixels, or null while the room is not measured yet.
 *
 * "fit" zooms the frame out until it fits, never in; a fixed zoom draws it
 * at that size and lets the canvas scroll sideways when it is wider than the
 * room. A desktop frame takes all the room the zoom gives it, as a desktop
 * page does. The zoom is rounded down, so the frame is never a fraction of
 * a pixel wider than its room: that fraction would be a scrollbar, whose
 * height changes the room, which changes the zoom again.
 */
export function canvasFrame({
  device,
  available,
  gutter,
  zoom = "fit",
}: {
  device: Device;
  available: number;
  /** The page's side margin (`pageGutter`). */
  gutter: number;
  zoom?: ZoomChoice;
}): { width: number; zoom: number; fit: number } | null {
  if (!(available > 0)) return null;
  const chrome = 2 * (gutter + FRAME_BORDER);
  const widthAt = (scale: number) =>
    deviceFrame(device, Math.max(Math.floor(available / scale) - chrome, 1))
      .width + chrome;
  const fitWidth = widthAt(1);
  const fit = Math.min(1, Math.floor((available / fitWidth) * 1000) / 1000);
  if (zoom === "fit") return { width: fitWidth, zoom: fit, fit };
  return { width: widthAt(zoom), zoom, fit };
}

/**
 * Which edges of the canvas may scroll it during a drag, on one axis.
 *
 * A drag that starts inside an edge band (a handle near the top of the
 * canvas, a block at the bottom of the screen) would set the canvas
 * scrolling toward that edge at once and carry the block away from under the
 * pointer. So a band that held the start is armed only once the pointer has
 * left it, or has moved `EDGE_ARM_TRAVEL` pixels further toward its edge,
 * which is a deliberate push. The other band works as usual.
 */
export type EdgeArming = {
  /** Where the drag started on this axis. */
  start: number;
  /** The start-side edge (top, left) may scroll. */
  low: boolean;
  /** The end-side edge (bottom, right) may scroll. */
  high: boolean;
};

export const EDGE_ARM_TRAVEL = 24;

/** Arming at the start of a drag in a visible area from `low` to `high`. */
export function startEdgeArming(
  position: number,
  low: number,
  high: number,
): EdgeArming {
  const band = edgeBand(low, high);
  const inLow = position >= low && position < low + band;
  const inHigh = position <= high && position > high - band;
  return { start: position, low: !inLow, high: !inHigh };
}

/** Arming after the pointer moved to `position`; once armed, a band stays armed. */
export function updateEdgeArming(
  arming: EdgeArming,
  position: number,
  low: number,
  high: number,
): EdgeArming {
  if (arming.low && arming.high) return arming;
  const band = edgeBand(low, high);
  const nextLow =
    arming.low ||
    position >= low + band ||
    position <= arming.start - EDGE_ARM_TRAVEL;
  const nextHigh =
    arming.high ||
    position <= high - band ||
    position >= arming.start + EDGE_ARM_TRAVEL;
  return nextLow === arming.low && nextHigh === arming.high
    ? arming
    : { start: arming.start, low: nextLow, high: nextHigh };
}

/** An edge scroll for this frame, kept only toward an armed edge. */
export function armedDelta(delta: number, arming: EdgeArming) {
  if (delta < 0) return arming.low ? delta : 0;
  if (delta > 0) return arming.high ? delta : 0;
  return 0;
}

/**
 * An edge scroll for this frame, cut to the canvas being edited: an element
 * cannot leave its canvas, so the editor scrolls only until the canvas's far
 * edge reaches the visible area's, never on to the rest of the profile with
 * the element left behind. The names are the vertical ones, as in
 * `edgeScrollDelta`.
 */
export function scrollWithinCanvas(
  delta: number,
  canvas: { top: number; bottom: number },
  view: { top: number; bottom: number },
) {
  if (delta > 0)
    return Math.max(
      0,
      Math.min(delta, Math.floor(canvas.bottom - view.bottom)),
    );
  if (delta < 0)
    return Math.min(0, Math.max(delta, Math.ceil(canvas.top - view.top)));
  return 0;
}

/*
 * Canvas arithmetic, in canvas units (1 is the canvas width; y and h run to
 * the canvas's aspect), the same units the document stores, so what the
 * editor previews while dragging is what `updateElementBox` and
 * `moveElements` will keep. These work on plain boxes; the editor aligns,
 * distributes and snaps by what each element draws (its visual rect, turned
 * when it is rotated) through `element-visual.ts`, which builds on them.
 */

/** A guide line the editor draws while a snap holds: vertical at x, or horizontal at y. */
export type SnapGuide = { axis: "x" | "y"; at: number };

/** How close an edge or centre must be, in canvas units, to snap: 1% of the width. */
export const SNAP_THRESHOLD = 0.01;

/** One axis's candidates: the canvas's edges and centre, and the others' edges and centres. */
export function snapLines(
  others: readonly ElementBox[],
  pick: (box: ElementBox) => [start: number, size: number],
  extent: number,
) {
  const lines = new Set<number>([0, extent / 2, extent]);
  for (const other of others) {
    const [start, size] = pick(other);
    lines.add(start);
    lines.add(start + size / 2);
    lines.add(start + size);
  }
  return [...lines];
}

/** The smallest move that puts one of the box's start, centre or end on a line, within the threshold. */
export function snapAxis(
  start: number,
  size: number,
  lines: readonly number[],
  threshold: number,
): { delta: number; at: number } | null {
  let best: { delta: number; at: number } | null = null;
  for (const own of [start, start + size / 2, start + size])
    for (const line of lines) {
      const delta = line - own;
      if (Math.abs(delta) > threshold) continue;
      if (!best || Math.abs(delta) < Math.abs(best.delta))
        best = { delta, at: line };
    }
  return best;
}

/**
 * The box moved so its nearest edge or centre meets a canvas edge, the
 * canvas centre or another element's edge or centre, on each axis
 * independently, when one is within `threshold`; and the guides to draw for
 * the snaps that held. A box that snaps to nothing comes back as it was,
 * clamped into the canvas like every box.
 */
export function snapBox(
  box: ElementBox,
  others: readonly ElementBox[],
  canvasAspect: number,
  threshold = SNAP_THRESHOLD,
): { box: ElementBox; guides: SnapGuide[] } {
  const guides: SnapGuide[] = [];
  let { x, y } = box;
  const horizontal = snapAxis(
    box.x,
    box.w,
    snapLines(others, (other) => [other.x, other.w], 1),
    threshold,
  );
  if (horizontal) {
    x += horizontal.delta;
    guides.push({ axis: "x", at: horizontal.at });
  }
  const vertical = snapAxis(
    box.y,
    box.h,
    snapLines(others, (other) => [other.y, other.h], canvasAspect),
    threshold,
  );
  if (vertical) {
    y += vertical.delta;
    guides.push({ axis: "y", at: vertical.at });
  }
  return { box: clampBox({ ...box, x, y }, canvasAspect), guides };
}

export type Alignment =
  "left" | "center" | "right" | "top" | "middle" | "bottom";

/**
 * The boxes aligned to one another: to the leftmost edge, the horizontal
 * centre of their common bounds, and so on. A single box is aligned to the
 * canvas instead, since there is nothing else to align it with. Sizes are
 * kept; only positions move, and the answer is in the order given.
 */
export function alignBoxes(
  boxes: readonly ElementBox[],
  how: Alignment,
  canvasAspect: number,
): ElementBox[] {
  if (!boxes.length) return [];
  const bounds =
    boxes.length === 1
      ? { left: 0, top: 0, right: 1, bottom: canvasAspect }
      : {
          left: Math.min(...boxes.map((box) => box.x)),
          top: Math.min(...boxes.map((box) => box.y)),
          right: Math.max(...boxes.map((box) => box.x + box.w)),
          bottom: Math.max(...boxes.map((box) => box.y + box.h)),
        };
  return boxes.map((box) => {
    const moved = { ...box };
    switch (how) {
      case "left":
        moved.x = bounds.left;
        break;
      case "center":
        moved.x = (bounds.left + bounds.right) / 2 - box.w / 2;
        break;
      case "right":
        moved.x = bounds.right - box.w;
        break;
      case "top":
        moved.y = bounds.top;
        break;
      case "middle":
        moved.y = (bounds.top + bounds.bottom) / 2 - box.h / 2;
        break;
      case "bottom":
        moved.y = bounds.bottom - box.h;
        break;
    }
    return clampBox(moved, canvasAspect);
  });
}

/**
 * Three or more boxes spread so the gaps between neighbours are equal along
 * one axis, the first and last staying where they are. Fewer than three
 * come back unchanged: there is no gap to even out. The answer keeps the
 * order given; the boxes are sorted by position only to find the gaps.
 */
export function distributeBoxes(
  boxes: readonly ElementBox[],
  axis: "x" | "y",
  canvasAspect: number,
): ElementBox[] {
  if (boxes.length < 3) return boxes.map((box) => ({ ...box }));
  const start = (box: ElementBox) => (axis === "x" ? box.x : box.y);
  const size = (box: ElementBox) => (axis === "x" ? box.w : box.h);
  const order = boxes
    .map((box, index) => ({ box, index }))
    .sort((a, b) => start(a.box) - start(b.box));
  const first = order[0].box;
  const last = order[order.length - 1].box;
  const span = start(last) + size(last) - start(first);
  const filled = order.reduce((sum, { box }) => sum + size(box), 0);
  const gap = (span - filled) / (order.length - 1);
  const moved: ElementBox[] = boxes.map((box) => ({ ...box }));
  let cursor = start(first);
  for (const { box, index } of order) {
    const placed = { ...box, [axis]: cursor };
    moved[index] = clampBox(placed, canvasAspect);
    cursor += size(box) + gap;
  }
  return moved;
}

/** A keyboard nudge: one unit is a thousandth of the canvas width, ten with Shift. */
export const NUDGE_UNIT = 0.001;

/** The box moved by whole nudge units, clamped into the canvas. */
export function nudge(
  box: ElementBox,
  dx: number,
  dy: number,
  canvasAspect: number,
  unit = NUDGE_UNIT,
): ElementBox {
  return clampBox(
    { ...box, x: box.x + dx * unit, y: box.y + dy * unit },
    canvasAspect,
  );
}
