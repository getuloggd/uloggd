import {
  GRID_COLUMNS,
  MIN_COLUMN_SPAN,
  type Device,
  type LayoutPage,
} from "@/features/profile/layout/profile-layout";

/**
 * The editor's arithmetic, apart from the DOM so it can be tested: where a
 * dragged block would land, how many twelfths a divider has travelled, and
 * how wide the canvas frame is for each device.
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
 * The page's side margin on a device, as the public page has it: 16px on a
 * phone, 24px on a tablet, 36px on a desktop (`.profile-page`'s steps), and
 * 16px everywhere on a wide page. The banner bleeds into it, so the canvas
 * frame draws it too.
 */
export function pageGutter(device: Device, page: Pick<LayoutPage, "width">) {
  if (page.width === "wide") return 16;
  return device === "desktop" ? 36 : device === "tablet" ? 24 : 16;
}

/** The frame's own border, around the page and its margins. */
export const FRAME_BORDER = 1;
