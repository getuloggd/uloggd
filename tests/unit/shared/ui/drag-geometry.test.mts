import assert from "node:assert/strict";
import test from "node:test";
import {
  EDGE_WARM_MS,
  edgeScrollStep,
  insertionAt,
  isHome,
  keyboardTarget,
  linesOf,
  scrollBand,
  swapAt,
  zoneAt,
  type DropPosition,
  type DropZoneLayout,
  type KeyboardZone,
} from "@/components/shared/drag/drag-geometry";

/**
 * The shared drag engine's arithmetic (`components/shared/drag`). The tier
 * list's drag used to find its target with `elementFromPoint` and the
 * nearest cover's centre: over a gap between rows it found nothing and the
 * indicator blinked, and with the pointer after the last cover of a
 * wrapped line it chose the last cover of the line above. Its auto-scroll
 * barely moved the page.
 */

/** Covers of 84 by 112 with 4px between them, wrapping `perLine` a line. */
function covers(
  ids: string[],
  { left = 100, top = 200, perLine = 6 } = {},
): DropPosition[] {
  return ids.map((id, index) => {
    const column = index % perLine;
    const line = Math.floor(index / perLine);
    const x = left + column * 88;
    const y = top + line * 116;
    return { id, rect: { left: x, top: y, right: x + 84, bottom: y + 112 } };
  });
}

function zone(
  id: string,
  positions: DropPosition[],
  box = { left: 100, top: 200, right: 640, bottom: 432 },
  axis: "flow" | "vertical" = "flow",
): DropZoneLayout {
  return { id, axis, hit: box, box, clip: null, positions };
}

const nine = covers(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);

test("lines are found from the covers' heights", () => {
  assert.deepEqual(
    linesOf(nine).map(({ first, last }) => [first, last]),
    [
      [0, 5],
      [6, 8],
    ],
  );
  assert.deepEqual(linesOf([]), []);
});

test("after the last cover of a wrapped line is after it, not before the line above's last", () => {
  // The owner's recording: the pointer in the empty end of the second line,
  // level with the first line's last cover but below it.
  const target = insertionAt(zone("tier:s", nine), { x: 600, y: 380 });
  assert.equal(target.index, 9);
  assert.equal(target.beforeId, null);
  // The line is drawn after the second line's last cover, on that line.
  assert.ok(target.caret.left > 100 + 2 * 88 + 84);
  assert.equal(target.caret.top, 316);
  assert.equal(target.caret.bottom, 428);
});

test("inside a line, the place is read by the covers' middles", () => {
  const tier = zone("tier:s", nine);
  assert.equal(insertionAt(tier, { x: 120, y: 250 }).index, 0);
  assert.equal(insertionAt(tier, { x: 150, y: 250 }).index, 1);
  const between = insertionAt(tier, { x: 280, y: 250 });
  assert.equal(between.index, 2);
  assert.equal(between.beforeId, "c");
  // Halfway between the two covers, in the 4px gap.
  assert.equal(
    (between.caret.left + between.caret.right) / 2,
    100 + 88 + 84 + 2,
  );
  // The end of the first line, before the second line's first cover.
  assert.equal(insertionAt(tier, { x: 620, y: 250 }).index, 6);
});

test("a gap between two lines belongs to the nearer one", () => {
  const tier = zone("tier:s", nine);
  assert.equal(insertionAt(tier, { x: 120, y: 313 }).index, 0);
  assert.equal(insertionAt(tier, { x: 120, y: 315 }).index, 6);
  // Above the first line or below the last, the nearest line still counts.
  assert.equal(insertionAt(tier, { x: 300, y: 150 }).index, 2);
  assert.equal(insertionAt(tier, { x: 300, y: 500 }).index, 8);
});

test("an empty zone takes the drop at its start", () => {
  const empty = insertionAt(zone("pool", []), { x: 400, y: 300 });
  assert.equal(empty.index, 0);
  assert.equal(empty.beforeId, null);
  assert.ok(empty.caret.bottom > empty.caret.top);
});

test("rows one under the other: before the first whose middle is below", () => {
  const rows: DropPosition[] = ["s", "a", "b"].map((id, index) => ({
    id,
    rect: {
      left: 0,
      top: index * 308,
      right: 900,
      bottom: index * 308 + 300,
    },
  }));
  const tiers = zone(
    "tiers",
    rows,
    { left: 0, top: 0, right: 900, bottom: 916 },
    "vertical",
  );
  assert.equal(insertionAt(tiers, { x: 10, y: 100 }).index, 0);
  const middle = insertionAt(tiers, { x: 10, y: 200 });
  assert.equal(middle.index, 1);
  // The line sits in the middle of the 8px gap, across the row.
  assert.equal(middle.caret.top + 1.5, 304);
  assert.equal(middle.caret.right, 900);
  assert.equal(insertionAt(tiers, { x: 10, y: 900 }).index, 3);
});

test("the gap between two rows never leaves the pointer over nothing", () => {
  const upper = zone("tier:s", covers(["a"]), {
    left: 0,
    top: 0,
    right: 900,
    bottom: 120,
  });
  const lower = zone("tier:a", covers(["b"], { top: 128 }), {
    left: 0,
    top: 128,
    right: 900,
    bottom: 248,
  });
  for (let y = 118; y <= 130; y += 1)
    assert.ok(zoneAt([upper, lower], { x: 300, y }), `y ${y}`);
  assert.equal(zoneAt([upper, lower], { x: 300, y: 123 })?.id, "tier:s");
  assert.equal(zoneAt([upper, lower], { x: 300, y: 126 })?.id, "tier:a");
  // Right on the border, the zone already chosen keeps it.
  assert.equal(
    zoneAt([upper, lower], { x: 300, y: 124 }, "tier:a")?.id,
    "tier:a",
  );
  assert.equal(
    zoneAt([upper, lower], { x: 300, y: 124 }, "tier:s")?.id,
    "tier:s",
  );
  // Far from every zone there is no target, and letting go cancels.
  assert.equal(zoneAt([upper, lower], { x: 300, y: 400 }), null);
});

test("what a scrolling box hides cannot be dropped on", () => {
  const pool: DropZoneLayout = {
    ...zone("pool", covers(["a"])),
    clip: { left: 100, top: 200, right: 640, bottom: 260 },
  };
  assert.equal(zoneAt([pool], { x: 300, y: 250 })?.id, "pool");
  assert.equal(zoneAt([pool], { x: 300, y: 400 }), null);
});

test("a swap goes onto the place under the pointer, or the nearest across a gap", () => {
  const card = zone("card", covers(["0", "1", "2", "3"], { perLine: 2 }));
  assert.equal(swapAt(card, { x: 150, y: 250 })?.overId, "0");
  assert.equal(swapAt(card, { x: 187, y: 250 })?.overId, "1");
  assert.equal(swapAt(card, { x: 150, y: 380 })?.overId, "2");
  assert.equal(swapAt(card, { x: 600, y: 250 }), null);
});

test("letting go where it was is going home", () => {
  assert.ok(
    isHome(
      { zone: "a", index: 2, beforeId: null, overId: null },
      { zone: "a", index: 2 },
    ),
  );
  assert.ok(
    !isHome(
      { zone: "a", index: 3, beforeId: null, overId: null },
      { zone: "a", index: 2 },
    ),
  );
  assert.ok(
    !isHome(
      { zone: "b", index: 2, beforeId: null, overId: null },
      { zone: "a", index: 2 },
    ),
  );
});

/** A tier list for the keyboard: S over A over the pool. */
function board(): KeyboardZone[] {
  return [
    {
      id: "tier:s",
      axis: "flow",
      positions: covers(["a", "b", "c", "d", "e", "f", "g", "h"], {
        perLine: 4,
      }),
    },
    { id: "tier:a", axis: "flow", positions: [] },
    {
      id: "pool",
      axis: "flow",
      positions: covers(["x", "y", "z"], { top: 700 }),
    },
  ];
}

test("left and right step along the zone, and on into the next at either end", () => {
  assert.deepEqual(keyboardTarget(board(), "b", "ArrowRight"), {
    zone: "tier:s",
    index: 2,
    beforeId: "d",
    overId: null,
  });
  assert.equal(keyboardTarget(board(), "b", "ArrowLeft")?.index, 0);
  // From the last cover of S, on into the empty A.
  assert.deepEqual(keyboardTarget(board(), "h", "ArrowRight"), {
    zone: "tier:a",
    index: 0,
    beforeId: null,
    overId: null,
  });
  // From the first of the pool back to the end of the zone before it.
  assert.deepEqual(keyboardTarget(board(), "x", "ArrowLeft"), {
    zone: "tier:a",
    index: 0,
    beforeId: null,
    overId: null,
  });
  // Nowhere before the very first.
  assert.equal(keyboardTarget(board(), "a", "ArrowLeft"), null);
});

test("up and down go a line at a time, keeping the column", () => {
  // b is in the first line's second column: down, the line below closes
  // up as it leaves, and it lands second on it, after f.
  const down = keyboardTarget(board(), "b", "ArrowDown");
  assert.equal(down?.zone, "tier:s");
  assert.equal(down?.index, 5);
  const order = ["a", "c", "d", "e", "f", "g", "h"];
  order.splice(down!.index, 0, "b");
  assert.deepEqual(order, ["a", "c", "d", "e", "f", "b", "g", "h"]);
  assert.equal(order.indexOf("b") % 4, 1);
  // f, second on the second line: up, second on the first.
  const up = keyboardTarget(board(), "f", "ArrowUp");
  assert.deepEqual(up, {
    zone: "tier:s",
    index: 1,
    beforeId: "b",
    overId: null,
  });
  // From S's last line down into the empty A, then into the pool.
  assert.equal(keyboardTarget(board(), "g", "ArrowDown")?.zone, "tier:a");
  assert.equal(keyboardTarget(board(), "x", "ArrowUp")?.zone, "tier:a");
  // The top line has nothing above it.
  assert.equal(keyboardTarget(board(), "c", "ArrowUp"), null);
});

test("Home and End go to either end of the zone", () => {
  assert.equal(keyboardTarget(board(), "c", "Home")?.index, 0);
  assert.equal(keyboardTarget(board(), "c", "End")?.index, 7);
  assert.equal(keyboardTarget(board(), "a", "Home"), null);
});

test("in a list one under the other every arrow steps by one", () => {
  const rows: KeyboardZone[] = [
    {
      id: "tiers",
      axis: "vertical",
      positions: ["s", "a", "b"].map((id, index) => ({
        id,
        rect: {
          left: 0,
          top: index * 300,
          right: 900,
          bottom: index * 300 + 290,
        },
      })),
    },
  ];
  assert.equal(keyboardTarget(rows, "a", "ArrowUp")?.index, 0);
  assert.equal(keyboardTarget(rows, "a", "ArrowLeft")?.index, 0);
  assert.equal(keyboardTarget(rows, "a", "ArrowDown")?.index, 2);
  assert.equal(keyboardTarget(rows, "b", "ArrowDown"), null);
});

const page = { start: 64, end: 864 };
const step = (pointer: number, heldMs = EDGE_WARM_MS, elapsedMs = 16) =>
  edgeScrollStep({ pointer, ...page, heldMs, elapsedMs });

test("the edge scroll is nothing in the middle and faster the closer to the edge", () => {
  assert.equal(scrollBand(page.start, page.end), 160);
  assert.equal(step(400), 0);
  const entering = step(page.end - 150);
  const deeper = step(page.end - 60);
  const edge = step(page.end - 1);
  assert.ok(
    entering > 0 && deeper > entering && edge > deeper * 1.5,
    `${entering} ${deeper} ${edge}`,
  );
  // Upwards from the top, under the sticky header too.
  assert.ok(step(page.start + 20) < 0);
  assert.equal(step(10), step(page.start));
  // At the edge a 60Hz frame moves about 64px: a long list crosses in
  // seconds, where the old scroll crawled for most of half a minute.
  assert.ok(edge >= 60, `${edge}`);
});

test("it eases in, so passing through a band or dropping near the edge stays put", () => {
  // Just in, it barely moves; over the first 400ms it reaches its speed.
  assert.ok(step(page.end - 1, 0) <= 7, `${step(page.end - 1, 0)}`);
  assert.ok(step(page.end - 1, 100) < step(page.end - 1, 300));
  let travelled = 0;
  for (let held = 0; held < 120; held += 16)
    travelled += step(page.end - 40, held);
  assert.ok(travelled < 40, `${travelled}px in the first 120ms`);
});

test("held at the edge it speeds up, per millisecond and never in a jump", () => {
  assert.ok(step(page.end, EDGE_WARM_MS + 1200) >= step(page.end) * 1.9);
  const sixty = step(page.end - 40, EDGE_WARM_MS, 16.7) * 60;
  const oneTwenty = step(page.end - 40, EDGE_WARM_MS, 8.3) * 120;
  assert.ok(Math.abs(sixty - oneTwenty) / sixty < 0.1, `${sixty} ${oneTwenty}`);
  assert.equal(
    step(page.end, EDGE_WARM_MS, 500),
    step(page.end, EDGE_WARM_MS, 32),
  );
});

test("a short scrolling box keeps a middle that does not scroll", () => {
  // The tier list's pool is 340px tall: 68px bands.
  assert.equal(scrollBand(0, 340), 68);
  assert.equal(
    edgeScrollStep({
      pointer: 170,
      start: 0,
      end: 340,
      heldMs: 0,
      elapsedMs: 16,
    }),
    0,
  );
  assert.equal(scrollBand(0, 100), 40);
});
