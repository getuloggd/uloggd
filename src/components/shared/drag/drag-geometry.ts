/**
 * The arithmetic of the shared drag engine (`use-drag-engine.ts`), with no
 * DOM in it so the unit tests can hold it: where a dragged thing would land
 * among measured rectangles, where the drop line is drawn, which way the
 * arrow keys move it, and how fast an edge scrolls.
 *
 * Every target is computed from rectangles measured once when a drag starts
 * (and again after a scroll), never from `elementFromPoint` on each move: the
 * tier list used to sample the element under the pointer, which found nothing
 * over a gap between rows or under the sticky header and made the drop
 * indicator blink, and then picked the cover whose centre was nearest, which
 * on wrapped rows chose the last cover of the line above when the pointer was
 * after the last cover of its own line.
 */

export type Rect = { left: number; top: number; right: number; bottom: number };
export type Point = { x: number; y: number };

/**
 * How a zone's places run: `flow` left to right and wrapping onto lines (a
 * tier's covers, a grid of cards), `vertical` one under the other (the tiers
 * themselves).
 */
export type DropAxis = "flow" | "vertical";

/** A place a dragged thing can go before: an item, or an empty slot. */
export type DropPosition = { id: string; rect: Rect };

export type DropZoneLayout = {
  id: string;
  axis: DropAxis;
  /** Where a pointer counts as over the zone (a whole tier row, say). */
  hit: Rect;
  /** The zone's own box, for the line in an empty zone. */
  box: Rect;
  /** The part of the zone a scrolling container leaves visible. */
  clip: Rect | null;
  /** Its places in order, the dragged item left out. */
  positions: DropPosition[];
};

export type DropTarget = {
  zone: string;
  /**
   * Where it lands, counted among the zone's places without the dragged
   * item: the index it will have once it is there.
   */
  index: number;
  /** The place it goes before, or null at the end. */
  beforeId: string | null;
  /** In a swap, the place it goes onto. */
  overId: string | null;
};

/** How far outside a zone the pointer still counts as over it. */
export const ZONE_SLOP = 12;

export const centreOf = (rect: Rect): Point => ({
  x: (rect.left + rect.right) / 2,
  y: (rect.top + rect.bottom) / 2,
});

/** How far a point is from a rectangle, 0 inside it. */
export function distanceTo(rect: Rect, point: Point) {
  const dx = Math.max(rect.left - point.x, 0, point.x - rect.right);
  const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom);
  return Math.hypot(dx, dy);
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const rect = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  return rect.right > rect.left && rect.bottom > rect.top ? rect : null;
}

/**
 * The zone under the pointer: the nearest one whose visible part is within
 * `slop` of it, so the gap between two rows belongs to one of them and the
 * line never blinks off on the way across. Between two zones at almost the
 * same distance the one already chosen keeps it, so a pointer resting on the
 * border does not flip between them.
 */
export function zoneAt(
  zones: readonly DropZoneLayout[],
  point: Point,
  previous: string | null = null,
  slop = ZONE_SLOP,
) {
  let best: DropZoneLayout | null = null;
  let bestDistance = Infinity;
  for (const zone of zones) {
    const visible = zone.clip ? intersect(zone.hit, zone.clip) : zone.hit;
    if (!visible) continue;
    const distance = distanceTo(visible, point);
    if (distance > slop) continue;
    const sticky = zone.id === previous ? 2 : 0;
    if (distance - sticky < bestDistance) {
      best = zone;
      bestDistance = distance - sticky;
    }
  }
  return best;
}

/**
 * A flow's places grouped into the lines they wrap onto: a place starts a
 * new line when its middle is below the line so far.
 */
export function linesOf(positions: readonly DropPosition[]) {
  const lines: { first: number; last: number; top: number; bottom: number }[] =
    [];
  positions.forEach((position, index) => {
    const line = lines.at(-1);
    if (line && centreOf(position.rect).y <= line.bottom) {
      line.last = index;
      line.top = Math.min(line.top, position.rect.top);
      line.bottom = Math.max(line.bottom, position.rect.bottom);
    } else
      lines.push({
        first: index,
        last: index,
        top: position.rect.top,
        bottom: position.rect.bottom,
      });
  });
  return lines;
}

/** The line nearest a height: inside it, or the closer across a gap. */
function lineAt(lines: ReturnType<typeof linesOf>, y: number) {
  let best = 0;
  let bestDistance = Infinity;
  lines.forEach((line, index) => {
    const distance = Math.max(line.top - y, 0, y - line.bottom);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

/** Room left around the line drawn between two places. */
const CARET_GAP = 3;
const CARET_WIDTH = 3;

export type Insertion = DropTarget & {
  /** The insertion line, in the zone's coordinates. */
  caret: Rect;
};

/**
 * Where a pointer over a zone would insert the dragged item, and the line
 * that shows it. In a flow the line the pointer is on is found first, by
 * height, and then the place by the covers' middles along it, so after the
 * last cover of a line is after that cover, not before the last cover of the
 * line above. Vertically, it goes before the first place whose middle is
 * below the pointer.
 */
export function insertionAt(zone: DropZoneLayout, point: Point): Insertion {
  const { positions, box } = zone;
  const at = (index: number) => ({
    zone: zone.id,
    index,
    beforeId: positions[index]?.id ?? null,
    overId: null,
  });
  if (!positions.length) {
    const inset = Math.min(8, (box.bottom - box.top) / 4);
    const left = box.left + inset;
    return {
      ...at(0),
      caret: {
        left,
        right: left + CARET_WIDTH,
        top: box.top + inset,
        bottom: box.bottom - inset,
      },
    };
  }
  if (zone.axis === "vertical") {
    let index = 0;
    while (
      index < positions.length &&
      centreOf(positions[index].rect).y < point.y
    )
      index += 1;
    const above = positions[index - 1]?.rect;
    const below = positions[index]?.rect;
    const y =
      above && below
        ? (above.bottom + below.top) / 2
        : above
          ? above.bottom + CARET_GAP
          : below!.top - CARET_GAP;
    const span = above ?? below!;
    return {
      ...at(index),
      caret: {
        left: span.left,
        right: span.right,
        top: y - CARET_WIDTH / 2,
        bottom: y + CARET_WIDTH / 2,
      },
    };
  }
  const lines = linesOf(positions);
  const line = lines[lineAt(lines, point.y)];
  let index = line.first;
  while (index <= line.last && centreOf(positions[index].rect).x < point.x)
    index += 1;
  const before = index > line.first ? positions[index - 1].rect : null;
  const after = index <= line.last ? positions[index].rect : null;
  const x =
    before && after
      ? (before.right + after.left) / 2
      : before
        ? before.right + CARET_GAP
        : after!.left - CARET_GAP;
  return {
    ...at(index),
    caret: {
      left: x - CARET_WIDTH / 2,
      right: x + CARET_WIDTH / 2,
      top: line.top,
      bottom: line.bottom,
    },
  };
}

/**
 * The place a pointer is on, for a drag that swaps (a bingo card's cells):
 * the one under it, or the nearest within `slop` across a gap.
 */
export function swapAt(zone: DropZoneLayout, point: Point, slop = ZONE_SLOP) {
  let best = -1;
  let bestDistance = Infinity;
  zone.positions.forEach((position, index) => {
    const distance = distanceTo(position.rect, point);
    if (distance <= slop && distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  if (best < 0) return null;
  const position = zone.positions[best];
  return {
    zone: zone.id,
    index: best,
    beforeId: position.id,
    overId: position.id,
    caret: position.rect,
  };
}

/**
 * Whether a target puts the item back where it was: the line is not drawn,
 * and letting go there is letting it settle back.
 */
export function isHome(
  target: DropTarget,
  home: { zone: string; index: number } | null,
) {
  return !home || (target.zone === home.zone && target.index === home.index);
}

export type KeyboardZone = {
  id: string;
  axis: DropAxis;
  /** Every place, the moving item included, in order. */
  positions: DropPosition[];
};

export type KeyboardKey =
  "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";

/**
 * Where an arrow key moves a lifted item, as a target counted without it.
 *
 * Left and right go to the place before or after it, on into the zone before
 * or after at either end. Up and down, in a flow, go to the line above or
 * below, which may be the last line of the zone above (an empty zone counts
 * as one line), as near as there is to the column it is in; in a vertical
 * list they are the same as left and right. Home and End go to either end
 * of its own zone. Null when there is nowhere to go.
 */
export function keyboardTarget(
  zones: readonly KeyboardZone[],
  itemId: string,
  key: KeyboardKey,
): DropTarget | null {
  const zoneIndex = zones.findIndex((zone) =>
    zone.positions.some((position) => position.id === itemId),
  );
  if (zoneIndex < 0) return null;
  const zone = zones[zoneIndex];
  const from = zone.positions.findIndex((position) => position.id === itemId);
  const others = (one: KeyboardZone) =>
    one.positions.filter((position) => position.id !== itemId);
  const target = (one: KeyboardZone, index: number): DropTarget => ({
    zone: one.id,
    index,
    beforeId: others(one)[index]?.id ?? null,
    overId: null,
  });
  const last = zone.positions.length - 1;
  const vertical = zone.axis === "vertical";
  const step =
    key === "ArrowLeft" || (vertical && key === "ArrowUp")
      ? -1
      : key === "ArrowRight" || (vertical && key === "ArrowDown")
        ? 1
        : 0;
  if (key === "Home") return from > 0 ? target(zone, 0) : null;
  if (key === "End") return from < last ? target(zone, last) : null;
  if (step) {
    const next = from + step;
    if (next >= 0 && next <= last) return target(zone, next);
    const neighbour = zones[zoneIndex + step];
    if (!neighbour) return null;
    return target(neighbour, step < 0 ? others(neighbour).length : 0);
  }

  // Up or down in a flow: line by line, across zones.
  const lines: { zone: number; positions: number[] }[] = [];
  zones.forEach((one, index) => {
    const found = linesOf(one.positions);
    if (!found.length) lines.push({ zone: index, positions: [] });
    for (const line of found)
      lines.push({
        zone: index,
        positions: Array.from(
          { length: line.last - line.first + 1 },
          (_, offset) => line.first + offset,
        ),
      });
  });
  const current = lines.findIndex(
    (line) => line.zone === zoneIndex && line.positions.includes(from),
  );
  const up = key === "ArrowUp";
  const line = lines[current + (up ? -1 : 1)];
  if (!line) return null;
  const into = zones[line.zone];
  const list = others(into);
  if (!line.positions.length) return target(into, 0);
  const x = centreOf(zone.positions[from].rect).x;
  let nearest = line.positions[0];
  for (const index of line.positions)
    if (
      Math.abs(centreOf(into.positions[index].rect).x - x) <
      Math.abs(centreOf(into.positions[nearest].rect).x - x)
    )
      nearest = index;
  const at = list.findIndex(
    (position) => position.id === into.positions[nearest].id,
  );
  // Within its own zone everything after the item moves back one when it
  // leaves, so going down it lands after the place it is level with and
  // going up before it; into another zone, the side it is on.
  const after =
    line.zone === zoneIndex
      ? !up
      : x > centreOf(into.positions[nearest].rect).x;
  return target(into, at + (after ? 1 : 0));
}

/**
 * How many pixels to scroll an area this frame while something is held near
 * one of its edges: nothing outside the edge bands, then faster the closer
 * the pointer is, from 0.5 to 4 pixels a millisecond at the edge or past it.
 *
 * It eases in over the first 400ms in a band, so carrying something past
 * the band to a place near the edge, or letting go there, does not send
 * the page away under it; then holding on speeds it up, to twice as fast
 * after another 1.2 seconds. Per millisecond, so a 120Hz screen scrolls as
 * far a second as a 60Hz one; a stalled frame counts as 32ms so the page
 * never jumps.
 *
 * The bands are a fifth of the area, between 40 and 160 pixels, so a short
 * scrolling box (the tier list's pool) keeps a middle that does not scroll.
 */
export function edgeScrollStep({
  pointer,
  start,
  end,
  heldMs,
  elapsedMs,
}: {
  /** The pointer on the scrolling axis. */
  pointer: number;
  /** Where the visible area starts (below a sticky header). */
  start: number;
  /** Where it ends. */
  end: number;
  /** How long the pointer has been in a band. */
  heldMs: number;
  /** Time since the previous frame. */
  elapsedMs: number;
}) {
  const band = scrollBand(start, end);
  let depth = 0;
  let direction = 0;
  if (pointer < start + band) {
    depth = (start + band - pointer) / band;
    direction = -1;
  } else if (pointer > end - band) {
    depth = (pointer - (end - band)) / band;
    direction = 1;
  }
  if (!direction) return 0;
  depth = Math.min(1, depth);
  const warm = Math.min(1, Math.max(0, heldMs) / EDGE_WARM_MS);
  const speed =
    (0.5 + 3.5 * depth ** 2) *
    (0.1 + 0.9 * warm ** 2) *
    (1 + Math.min(1, Math.max(0, heldMs - EDGE_WARM_MS) / 1200));
  const frame = Math.min(Math.max(elapsedMs, 0), 32);
  return direction * Math.max(1, Math.round(speed * frame));
}

/** How long an edge takes to reach its speed. */
export const EDGE_WARM_MS = 400;

/** The depth of each edge band of an area from `start` to `end`. */
export function scrollBand(start: number, end: number) {
  return Math.max(40, Math.min(160, (end - start) * 0.2));
}
