import type {
  CanvasElement,
  ProfileBlock,
} from "@/features/profile/layout/layout-blocks";
import {
  boxFits,
  clampBox,
  isLine,
  lineThickness,
  minimumSize,
  roundUnit,
  type ElementBox,
} from "@/features/profile/layout/layout-canvas";
import { MIN_BOX_SIZE } from "@/features/profile/layout/profile-layout";
import {
  resizeBox,
  rotatedBounds,
  type ResizeHandle,
  type ResizeOptions,
  type UnitRect,
} from "./element-geometry";
import {
  SNAP_THRESHOLD,
  snapAxis,
  snapLines,
  type Alignment,
  type SnapGuide,
} from "./studio-geometry";

/**
 * What an element looks like on the canvas, as opposed to the box it is
 * placed by, and the alignment, distribution and snapping that follow what
 * is seen.
 *
 * Most elements fill their box: a cover picture, a rectangle, a circle, and
 * a text or an embedded block, whose box hugs its content (the editor
 * measures it at the reference width). Two do not: a picture shown whole
 * ("Inteira") is drawn at its own proportions in the middle of its frame,
 * and a line is a stroke across the middle of its box. A turned element
 * covers the upright rectangle around it (`rotatedBounds`). The visual rect
 * is that, in canvas units, and it is what lines up with the canvas's edges
 * and with other elements; the box moves with it, and when the box would
 * have to leave the canvas for the drawing to touch an edge, the box is
 * tightened to the drawing, which looks the same.
 */

/** A picture's own size in pixels, for its proportions. */
export type NaturalSize = { width: number; height: number };

/**
 * The pictures' own sizes the editor's canvas has resolved, by element id:
 * what alignment, snapping and a resize need to know about a picture shown
 * whole. Written as each picture is drawn; a picture not drawn yet is taken
 * to fill its frame.
 */
export const naturalSizes = new Map<string, NaturalSize>();

/** An element's kind, box and configuration, kept together per kind, with its turn. */
type Drawn = CanvasElement extends infer E
  ? E extends CanvasElement
    ? Pick<E, "type" | "box" | "config"> & { rotation?: number }
    : never
  : never;

/** The upright rectangle an element draws inside its box, before any turn. */
export function drawnRect(
  element: Drawn,
  natural?: NaturalSize | null,
): UnitRect {
  const { x, y, w, h } = element.box;
  if (
    element.type === "image" &&
    element.config.fit === "contain" &&
    natural &&
    natural.width > 0 &&
    natural.height > 0
  ) {
    const ratio = natural.height / natural.width;
    if (h / w > ratio) {
      const drawn = w * ratio;
      return { x, y: y + (h - drawn) / 2, w, h: drawn };
    }
    const drawn = h / ratio;
    return { x: x + (w - drawn) / 2, y, w: drawn, h };
  }
  if (element.type === "shape" && isLine(element)) {
    const thickness = Math.min(lineThickness(element.config), h);
    return { x, y: y + h / 2 - thickness / 2, w, h: thickness };
  }
  return { x, y, w, h };
}

/** What an element covers on the canvas: its drawing, turned with it. */
export function visualRect(
  element: Drawn,
  natural?: NaturalSize | null,
): UnitRect {
  const drawn = drawnRect(element, natural);
  // The drawing shares the box's centre, which the turn goes around.
  return element.rotation ? rotatedBounds(drawn, element.rotation) : drawn;
}

/**
 * The height, in canvas units, of content laid out at the reference width,
 * from its layout box (`offsetHeight` and `offsetWidth`, which ignore the
 * scale that fits it to the canvas, the element's turn and the editor's
 * zoom): its height over its width, times the element's width. Null when
 * there is nothing laid out yet.
 */
export function huggedHeight(
  layoutHeight: number,
  layoutWidth: number,
  boxWidth: number,
): number | null {
  if (!(layoutWidth > 0) || !(layoutHeight > 0) || !(boxWidth > 0)) return null;
  return roundUnit((layoutHeight / layoutWidth) * boxWidth);
}

/** An element as alignment and snapping see it. */
export type VisualItem = {
  id: string;
  box: ElementBox;
  /** The upright drawing inside the box. */
  drawn: UnitRect;
  /** What it covers once turned; the drawing when it is not. */
  visual: UnitRect;
  rotation: number;
  locked: boolean;
  /** The smallest box it may take. */
  min: number;
};

export function visualItem(
  element: Drawn & { id: string; locked: boolean },
  natural?: NaturalSize | null,
): VisualItem {
  const drawn = drawnRect(element, natural);
  const rotation = element.rotation ?? 0;
  return {
    id: element.id,
    box: element.box,
    drawn,
    visual: rotation ? rotatedBounds(drawn, rotation) : drawn,
    rotation,
    locked: element.locked,
    min: minimumSize(element),
  };
}

/** The rectangle around all of these. */
export function unionRect(rects: readonly UnitRect[]): UnitRect | null {
  if (!rects.length) return null;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * An item's box moved by (dx, dy), its drawing with it. When the moved box
 * would leave the canvas but its drawing would not (a whole picture in a
 * wider frame, a line in a taller box), the box becomes the drawing, which
 * looks the same and fits; otherwise the box is clamped like every box.
 */
export function placeAt(
  item: VisualItem,
  dx: number,
  dy: number,
  aspect: number,
): ElementBox {
  const moved = { ...item.box, x: item.box.x + dx, y: item.box.y + dy };
  if (boxFits(moved, aspect)) return clampBox(moved, aspect, item.min);
  const smaller = item.drawn.w < item.box.w || item.drawn.h < item.box.h;
  if (!item.rotation && smaller) {
    const tight = { ...item.drawn, x: item.drawn.x + dx, y: item.drawn.y + dy };
    return clampBox(tight, aspect, MIN_BOX_SIZE);
  }
  return clampBox(moved, aspect, item.min);
}

/**
 * Items aligned by what they draw: one alone to the canvas, several to the
 * rectangle around all of them. Locked items count for that rectangle and
 * stay where they are, so locking one is how to align the others to it.
 * Answers the new boxes of the items that move, by id; none when every
 * item is locked.
 */
export function alignItems(
  items: readonly VisualItem[],
  how: Alignment,
  aspect: number,
): Map<string, ElementBox> {
  const moved = new Map<string, ElementBox>();
  const bounds =
    items.length === 1
      ? { x: 0, y: 0, w: 1, h: aspect }
      : unionRect(items.map((item) => item.visual));
  if (!bounds) return moved;
  for (const item of items) {
    if (item.locked) continue;
    const { x, y, w, h } = item.visual;
    let dx = 0;
    let dy = 0;
    switch (how) {
      case "left":
        dx = bounds.x - x;
        break;
      case "center":
        dx = bounds.x + bounds.w / 2 - (x + w / 2);
        break;
      case "right":
        dx = bounds.x + bounds.w - (x + w);
        break;
      case "top":
        dy = bounds.y - y;
        break;
      case "middle":
        dy = bounds.y + bounds.h / 2 - (y + h / 2);
        break;
      case "bottom":
        dy = bounds.y + bounds.h - (y + h);
        break;
    }
    moved.set(item.id, placeAt(item, dx, dy, aspect));
  }
  return moved;
}

/**
 * Three or more items spread so the gaps between what they draw are equal
 * along one axis, the first and the last staying where they are. A locked
 * item in between keeps its place; the others still take theirs. Answers
 * the new boxes of the items that move, by id.
 */
export function distributeItems(
  items: readonly VisualItem[],
  axis: "x" | "y",
  aspect: number,
): Map<string, ElementBox> {
  const moved = new Map<string, ElementBox>();
  if (items.length < 3) return moved;
  const start = (rect: UnitRect) => (axis === "x" ? rect.x : rect.y);
  const size = (rect: UnitRect) => (axis === "x" ? rect.w : rect.h);
  const order = [...items].sort((a, b) => start(a.visual) - start(b.visual));
  const first = order[0].visual;
  const last = order[order.length - 1].visual;
  const span = start(last) + size(last) - start(first);
  const filled = order.reduce((sum, item) => sum + size(item.visual), 0);
  const gap = (span - filled) / (order.length - 1);
  let cursor = start(first);
  order.forEach((item, index) => {
    const at = cursor;
    cursor += size(item.visual) + gap;
    if (index === 0 || index === order.length - 1 || item.locked) return;
    const delta = at - start(item.visual);
    moved.set(
      item.id,
      placeAt(item, axis === "x" ? delta : 0, axis === "y" ? delta : 0, aspect),
    );
  });
  return moved;
}

/**
 * Whether an embedded block's content can be narrower than its box and
 * lines up by the block's own alignment: a heading, a row of numbers, the
 * social marks, the shortcuts' row. Aligning such a block to a side also
 * sets its alignment, so what is seen meets the edge, as a text's words do.
 * Tiles, lists and pictures fill their box already.
 */
export function contentFollowsAlignment(block: ProfileBlock) {
  switch (block.type) {
    case "heading":
      return true;
    case "stats":
      return block.config.variant === "inline";
    case "social":
      return block.config.variant === "icons";
    case "shortcuts":
      return block.config.variant === "row";
    default:
      return false;
  }
}

/** The text alignment that goes with aligning a text's box to one side. */
export function textAlignFor(
  how: Alignment,
): "start" | "center" | "end" | null {
  if (how === "left") return "start";
  if (how === "center") return "center";
  if (how === "right") return "end";
  return null;
}

/**
 * How far a moving rectangle (what a drag's elements draw, together) must
 * go so its nearest edge or centre meets the canvas's edges or centre or
 * another element's drawing, on each axis, within the threshold; and the
 * guides to draw for the snaps that held.
 */
export function snapRect(
  rect: UnitRect,
  others: readonly UnitRect[],
  aspect: number,
  threshold = SNAP_THRESHOLD,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const guides: SnapGuide[] = [];
  const across = snapAxis(
    rect.x,
    rect.w,
    snapLines(others, (other) => [other.x, other.w], 1),
    threshold,
  );
  const down = snapAxis(
    rect.y,
    rect.h,
    snapLines(others, (other) => [other.y, other.h], aspect),
    threshold,
  );
  if (across) guides.push({ axis: "x", at: across.at });
  if (down) guides.push({ axis: "y", at: down.at });
  return { dx: across?.delta ?? 0, dy: down?.delta ?? 0, guides };
}

/** The nearest line within the threshold to a moving edge, as the move that reaches it. */
function nearestLine(
  edge: number,
  lines: readonly number[],
  threshold: number,
) {
  let best: { delta: number; at: number } | null = null;
  for (const line of lines) {
    const delta = line - edge;
    if (Math.abs(delta) > threshold) continue;
    if (!best || Math.abs(delta) < Math.abs(best.delta))
      best = { delta, at: line };
  }
  return best;
}

/**
 * A resize whose moving edges snap: the box `resizeBox` gives for the
 * handle's travel, with the edge under the handle brought onto the canvas's
 * edges or centre or another element's edges or centre when one is within
 * the threshold, and the guides for the snaps that held. With the
 * proportions kept only the nearer of the two edges snaps, the other axis
 * following. A turned element resizes without snapping: its edges are not
 * the canvas's lines.
 */
export function snapResize(
  box: ElementBox,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  others: readonly UnitRect[],
  options: ResizeOptions,
  threshold = SNAP_THRESHOLD,
): { box: ElementBox; guides: SnapGuide[] } {
  const plain = resizeBox(box, handle, dx, dy, options);
  if (options.rotation) return { box: plain, guides: [] };
  const linesX = snapLines(others, (other) => [other.x, other.w], 1);
  const linesY = snapLines(
    others,
    (other) => [other.y, other.h],
    options.aspect,
  );
  const east = handle.includes("e");
  const west = handle.includes("w");
  const north = handle.includes("n");
  const south = handle.includes("s");
  const across = east
    ? nearestLine(plain.x + plain.w, linesX, threshold)
    : west
      ? nearestLine(plain.x, linesX, threshold)
      : null;
  const down = south
    ? nearestLine(plain.y + plain.h, linesY, threshold)
    : north
      ? nearestLine(plain.y, linesY, threshold)
      : null;
  if (!across && !down) return { box: plain, guides: [] };
  let snapX = across;
  let snapY = down;
  if (options.keepRatio && snapX && snapY) {
    if (Math.abs(snapX.delta) <= Math.abs(snapY.delta)) snapY = null;
    else snapX = null;
  }
  // The edge under the handle moves with the pointer, so the snap is the
  // pointer's travel made up to the line; with the proportions kept, the
  // other axis is left to follow the snapped one.
  const corner = (east || west) && (north || south);
  const travelX = snapX
    ? dx + snapX.delta
    : options.keepRatio && corner && snapY
      ? 0
      : dx;
  const travelY = snapY
    ? dy + snapY.delta
    : options.keepRatio && corner && snapX
      ? 0
      : dy;
  const snapped = resizeBox(box, handle, travelX, travelY, options);
  const guides: SnapGuide[] = [];
  if (snapX) guides.push({ axis: "x", at: snapX.at });
  if (snapY) guides.push({ axis: "y", at: snapY.at });
  return { box: snapped, guides };
}
