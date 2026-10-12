import {
  cascadeBoxes,
  clampBox,
  normalizeRotation,
  roundUnit,
  type ElementBox,
} from "@/features/profile/layout/layout-canvas";
import {
  MIN_BOX_SIZE,
  MIN_ELEMENT_SIZE,
} from "@/features/profile/layout/profile-layout";

/**
 * The arithmetic behind editing elements on a canvas, in canvas units (1 is
 * the canvas width; y and h run to the canvas's aspect), apart from the DOM
 * so it can be tested: a pointer's travel in pixels turned into units, what
 * a handle drag does to a box, how far a rotate handle's drag turns it and
 * the room a turned box takes, which elements a marquee takes, and how far a
 * group may move before its first member meets an edge. The operations in `canvas-operations.ts` clamp the
 * same way, so what a drag previews is what the drop keeps.
 */

/** The eight resize handles, named by the side or corner they sit on. */
export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const RESIZE_HANDLES: readonly ResizeHandle[] = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];

/** A pointer's travel in pixels as canvas units, for a canvas `width` pixels wide. */
export function toUnits(px: number, width: number) {
  return width > 0 ? px / width : 0;
}

/** A point in a canvas `rect` pixels, as canvas units (unclamped). */
export function pointInCanvas(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number },
) {
  return {
    x: toUnits(clientX - rect.left, rect.width),
    y: toUnits(clientY - rect.top, rect.width),
  };
}

/** A pointer delta turned by `-degrees`, so a rotated element resizes along its own axes. */
export function unrotateDelta(dx: number, dy: number, degrees: number) {
  if (!degrees) return { dx, dy };
  const angle = (-degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { dx: dx * cos - dy * sin, dy: dx * sin + dy * cos };
}

/** Which point of an axis stays put while a box resizes along it. */
export type Anchor = "start" | "end" | "centre";

/** Where a side of `size` lands on an axis when the box there was `start`..`start + was`. */
function placeFrom(anchor: Anchor, start: number, was: number, size: number) {
  if (anchor === "centre") return start + was / 2 - size / 2;
  if (anchor === "end") return start + was - size;
  return start;
}

/** The largest size an axis of `extent` leaves for a box anchored this way. */
function roomFrom(anchor: Anchor, start: number, was: number, extent: number) {
  if (anchor === "centre")
    return 2 * Math.min(start + was / 2, extent - start - was / 2);
  if (anchor === "end") return start + was;
  return extent - start;
}

export type ResizeOptions = {
  /** The canvas's height over its width. */
  aspect: number;
  /** Shift (or a picture's default): the box keeps its proportions. */
  keepRatio?: boolean;
  /** Alt: the opposite side moves too, so the centre stays put. */
  fromCentre?: boolean;
  /**
   * The proportions `keepRatio` keeps, width over height in canvas units:
   * a picture's own rather than its frame's. The box's by default.
   */
  ratio?: number;
  /**
   * The element's rotation in degrees. The handle's delta is then in the
   * element's own axes (`unrotateDelta`), and the side opposite the handle
   * stays where it is on the page, not on the canvas's axes.
   */
  rotation?: number;
  /** The smallest the box may get; `MIN_ELEMENT_SIZE` by default. */
  min?: number;
};

/**
 * The box after dragging `handle` by (dx, dy) canvas units (in the
 * element's own axes when it is rotated). The side under the handle moves;
 * the opposite side stays (or, from the centre, moves the other way). A box
 * never gets smaller than the minimum or leaves the canvas: unrotated, a
 * drag past an edge stops there, which is what the operation keeps; turned,
 * the opposite side holds its place on the page and the box is then moved
 * back inside if it must be.
 */
export function resizeBox(
  box: ElementBox,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  {
    aspect,
    keepRatio = false,
    fromCentre = false,
    ratio: kept,
    rotation = 0,
    min = MIN_ELEMENT_SIZE,
  }: ResizeOptions,
): ElementBox {
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  const factor = fromCentre ? 2 : 1;
  const ratio = kept && kept > 0 ? kept : box.w / box.h;
  const ratioHolds = keepRatio && box.w > 0 && box.h > 0 && ratio > 0;
  let w = box.w + (east ? dx : west ? -dx : 0) * factor;
  let h = box.h + (south ? dy : north ? -dy : 0) * factor;
  if (ratioHolds) {
    const corner = (east || west) && (north || south);
    // On a corner the larger change wins; on a side the other axis follows.
    if (corner) {
      if (Math.abs(w - box.w) * (1 / ratio) >= Math.abs(h - box.h))
        h = w / ratio;
      else w = h * ratio;
    } else if (east || west) h = w / ratio;
    else w = h * ratio;
  }
  w = Math.max(w, min);
  h = Math.max(h, min);
  // What stays put on each axis: the side opposite the handle, or the centre
  // (from the centre, and a side handle with the ratio kept grows the other
  // axis around it).
  const alongX: Anchor =
    fromCentre || (ratioHolds && !(east || west))
      ? "centre"
      : west
        ? "end"
        : "start";
  const alongY: Anchor =
    fromCentre || (ratioHolds && !(north || south))
      ? "centre"
      : north
        ? "end"
        : "start";
  if (ratioHolds) {
    // The minimum may have broken the ratio on one axis; restore it on the other.
    if (w / h > ratio + 1e-9) h = w / ratio;
    else if (w / h < ratio - 1e-9) w = h * ratio;
    // At an edge both axes stop together: the largest box of these
    // proportions the anchored sides leave room for, so the ratio holds
    // whichever axis runs out first. A turned box is moved back instead.
    if (!rotation) {
      const most = Math.min(
        roomFrom(alongX, box.x, box.w, 1),
        roomFrom(alongY, box.y, box.h, aspect) * ratio,
      );
      if (w > most) {
        w = most;
        h = w / ratio;
      }
    }
  }
  if (rotation) {
    w = Math.min(w, 1);
    h = Math.min(h, aspect);
    return clampBox(
      anchoredBox(box, w, h, alongX, alongY, rotation),
      aspect,
      min,
    );
  }
  let x = placeFrom(alongX, box.x, box.w, w);
  let y = placeFrom(alongY, box.y, box.h, h);
  // Inside the canvas without moving the anchored side: the size shrinks
  // instead when the box would leave.
  if (x < 0) {
    w += x;
    x = 0;
  }
  if (y < 0) {
    h += y;
    y = 0;
  }
  if (x + w > 1) w = 1 - x;
  if (y + h > aspect) h = aspect - y;
  return clampBox({ x, y, w, h }, aspect, min);
}

/** Where an anchor sits along an axis of a box, from its centre: -1 the start, 1 the end. */
const ANCHOR_SIDE: Record<Anchor, number> = { start: -1, centre: 0, end: 1 };

/**
 * A turned box resized to w by h, placed so the point it is anchored by
 * (the side or corner opposite the handle, or its centre) stays where it
 * was on the page. The box turns around its centre, so a box that grows
 * from one side moves its centre along its own axes, not the canvas's.
 */
export function anchoredBox(
  box: ElementBox,
  w: number,
  h: number,
  alongX: Anchor,
  alongY: Anchor,
  degrees: number,
): ElementBox {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = (x: number, y: number) => ({
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  });
  const ax = ANCHOR_SIDE[alongX];
  const ay = ANCHOR_SIDE[alongY];
  const before = turn((ax * box.w) / 2, (ay * box.h) / 2);
  const after = turn((ax * w) / 2, (ay * h) / 2);
  const cx = box.x + box.w / 2 + before.x - after.x;
  const cy = box.y + box.h / 2 + before.y - after.y;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/**
 * The angle, in degrees clockwise, of the point (x, y) around a box's
 * centre: straight up is 0, straight below is 180 (or -180).
 */
export function angleAround(box: ElementBox, x: number, y: number) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return (Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI;
}

/**
 * The rotation of an element that started at `rotation` after its rotate
 * handle was dragged from `from` to `to` (canvas units): the angle the
 * pointer swept around the box's centre, added on. Measured from where the
 * press began rather than from straight up, so the element never jumps on
 * the first move, wherever the handle is drawn or taken. With Shift the
 * result snaps to the nearest 15 degrees.
 */
export function rotationAfter(
  box: ElementBox,
  rotation: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  snap = false,
) {
  let degrees =
    rotation + angleAround(box, to.x, to.y) - angleAround(box, from.x, from.y);
  if (snap) degrees = Math.round(degrees / 15) * 15;
  return normalizeRotation(degrees);
}

/**
 * The upright box a rotated element covers, in canvas units: where its
 * corners reach once turned, which is what the toolbar above it must clear.
 */
export function rotatedBounds(box: ElementBox, degrees: number): UnitRect {
  if (!degrees) return { x: box.x, y: box.y, w: box.w, h: box.h };
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const w = box.w * cos + box.h * sin;
  const h = box.w * sin + box.h * cos;
  return {
    x: box.x + box.w / 2 - w / 2,
    y: box.y + box.h / 2 - h / 2,
    w,
    h,
  };
}

export type UnitRect = { x: number; y: number; w: number; h: number };

/** The rectangle between two points, whichever way it was drawn. */
export function marqueeRect(
  from: { x: number; y: number },
  to: { x: number; y: number },
): UnitRect {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    w: Math.abs(to.x - from.x),
    h: Math.abs(to.y - from.y),
  };
}

/** Whether two boxes overlap at all (touching edges do not count). */
export function boxesIntersect(a: UnitRect, b: UnitRect) {
  return (
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  );
}

/** The ids of the elements a marquee touches, in the order given (the z-order). */
export function elementsInRect(
  rect: UnitRect,
  elements: readonly { id: string; box: ElementBox }[],
) {
  return elements
    .filter((element) => boxesIntersect(rect, element.box))
    .map((element) => element.id);
}

/**
 * How far a group of boxes can move together: the delta asked for, limited
 * by the member with the least room in that direction, the way
 * `moveElements` limits it, so a group drag previews where it will land.
 */
export function groupDelta(
  boxes: readonly ElementBox[],
  dx: number,
  dy: number,
  aspect: number,
) {
  if (!boxes.length) return { dx: 0, dy: 0 };
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const { x, y, w, h } of boxes) {
    minDx = Math.max(minDx, -x);
    maxDx = Math.min(maxDx, 1 - (x + w));
    minDy = Math.max(minDy, -y);
    maxDy = Math.min(maxDy, aspect - (y + h));
  }
  return {
    dx: roundUnit(Math.min(Math.max(dx, minDx), maxDx)),
    dy: roundUnit(Math.min(Math.max(dy, minDy), maxDy)),
  };
}

/** The bounds of several boxes, for the toolbar that floats above a selection. */
export function selectionBounds(boxes: readonly ElementBox[]): UnitRect | null {
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * The next id after `current` in `ids`, wrapping around; the first when
 * nothing is current. Tab walks the elements of a canvas this way.
 */
export function nextInCycle(
  ids: readonly string[],
  current: string | null,
  direction: 1 | -1,
) {
  if (!ids.length) return null;
  const at = current ? ids.indexOf(current) : -1;
  if (at < 0) return direction === 1 ? ids[0] : ids[ids.length - 1];
  return ids[(at + direction + ids.length) % ids.length];
}

/**
 * The selection after a click on `id`: with Shift it joins or leaves the
 * selection, without it is the selection. Clicking the only selected
 * element with Shift keeps it selected rather than leaving nothing.
 */
export function toggleInSelection(
  selected: readonly string[],
  id: string,
  extend: boolean,
) {
  if (!extend) return [id];
  if (!selected.includes(id)) return [...selected, id];
  const rest = selected.filter((one) => one !== id);
  return rest.length ? rest : [id];
}

/**
 * The preset aspects the canvas form offers, as height over width, with
 * the words that name them. A canvas with any other aspect is "custom".
 */
export const ASPECT_PRESETS: readonly { label: string; aspect: number }[] = [
  { label: "16:9", aspect: 0.5625 },
  { label: "3:2", aspect: 0.6667 },
  { label: "2:1", aspect: 0.5 },
  { label: "1:1", aspect: 1 },
  { label: "4:5", aspect: 1.25 },
];

/** The preset an aspect matches, within rounding, or null. */
export function aspectPreset(aspect: number) {
  return (
    ASPECT_PRESETS.find((preset) => Math.abs(preset.aspect - aspect) < 0.002) ??
    null
  );
}

/** The size a placed picture takes: a third of the width, at its own proportions (16:9 when unknown). */
export function pictureSize(
  aspect: number,
  image?: { width: number; height: number } | null,
) {
  const w = 0.34;
  const ratio =
    image && image.width > 0 && image.height > 0
      ? image.height / image.width
      : 9 / 16;
  return { w, h: Math.min(w * ratio, aspect) };
}

/** A box where a dropped or pasted picture lands: centred on the pointer, a third of the width. */
export function dropBox(
  at: { x: number; y: number },
  aspect: number,
  image?: { width: number; height: number } | null,
): ElementBox {
  const { w, h } = pictureSize(aspect, image);
  return clampBox({ x: at.x - w / 2, y: at.y - h / 2, w, h }, aspect);
}

/**
 * The part of a canvas on screen, in canvas units: its rectangle in pixels
 * (`getBoundingClientRect`) cut by the view's, or null when none of it is
 * in view.
 */
export function visibleCanvasRect(
  canvas: { left: number; top: number; width: number; height: number },
  view: { left: number; top: number; right: number; bottom: number },
): UnitRect | null {
  if (canvas.width <= 0 || canvas.height <= 0) return null;
  const left = Math.max(canvas.left, view.left);
  const right = Math.min(canvas.left + canvas.width, view.right);
  const top = Math.max(canvas.top, view.top);
  const bottom = Math.min(canvas.top + canvas.height, view.bottom);
  if (right <= left || bottom <= top) return null;
  return {
    x: toUnits(left - canvas.left, canvas.width),
    y: toUnits(top - canvas.top, canvas.width),
    w: toUnits(right - left, canvas.width),
    h: toUnits(bottom - top, canvas.width),
  };
}

export function newElementBox(
  size: { w: number; h: number },
  aspect: number,
  taken: readonly ElementBox[],
  visible?: UnitRect | null,
): ElementBox {
  const area = visible ?? { x: 0, y: 0, w: 1, h: aspect };
  // A line's height is its stroke, thinner than anything else may be.
  const w = Math.min(Math.max(size.w, MIN_BOX_SIZE), 1);
  const h = Math.min(Math.max(size.h, MIN_BOX_SIZE), aspect);
  const centred = {
    x: area.x + area.w / 2 - w / 2,
    y: area.y + area.h / 2 - h / 2,
    w,
    h,
  };
  return cascadeBoxes([centred], aspect, taken)[0];
}
