import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  addCanvasSection,
  addElement,
  copyElements,
  moveElements,
  pasteElements,
  resizeElement,
  updateElementConfig,
} from "@/features/profile/layout/canvas-operations.ts";
import type {
  CanvasSection,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import { CASCADE_STEP } from "@/features/profile/layout/layout-canvas.ts";
import type { Outcome } from "@/features/profile/layout/layout-operations.ts";
import { MIN_ELEMENT_SIZE } from "@/features/profile/layout/profile-layout.ts";
import {
  ASPECT_PRESETS,
  aspectPreset,
  boxesIntersect,
  dropBox,
  elementsInRect,
  groupDelta,
  marqueeRect,
  newElementBox,
  nextInCycle,
  pictureSize,
  pointInCanvas,
  resizeBox,
  rotatedBounds,
  rotationAfter,
  selectionBounds,
  toUnits,
  toggleInSelection,
  unrotateDelta,
  visibleCanvasRect,
} from "@/features/profile/studio/element-geometry.ts";
import { shareUnchanged } from "@/features/profile/studio/layout-sharing.ts";
import {
  elementCommand,
  type KeyLike,
} from "@/features/profile/studio/studio-keys.ts";
import {
  aspectLabel,
  elementAddedMessage,
  elementHiddenMessage,
  elementLabel,
  elementMovedMessage,
  elementRotatedMessage,
  LAYOUT_ANIMATION_SECONDS,
  mediaErrorMessage,
  quotaText,
} from "@/features/profile/studio/studio-element-text.ts";
import { IMAGE_PRESETS } from "@/server/media/user-image.ts";
import {
  holdStyles,
  type StyleLike,
} from "@/features/profile/studio/use-element-drag.ts";
import { LayoutMediaError } from "@/features/profile/studio/layout-media-client.ts";
import { refusalMessage } from "@/features/profile/studio/studio-text.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * Editing on a canvas, apart from React and the DOM: a pointer's travel in
 * canvas units, what a handle drag and a rotate handle do to a box, which
 * elements a marquee takes, how far a group drag can go, what each key
 * does to a selection, the clipboard round trip, that an element edit keeps
 * every other element the same object, and the editor's words about
 * elements and uploads in all three languages.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const EM_DASH = String.fromCharCode(0x2014);

const key = (value: string, extra: Partial<KeyLike> = {}): KeyLike => ({
  key: value,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

function ok(outcome: Outcome): ProfileLayout {
  if (!outcome.ok) assert.fail(`refused: ${outcome.reason}`);
  return outcome.layout;
}

function canvasWith(aspect = 0.5) {
  const made = addCanvasSection(defaultLayout(), { aspect });
  const layout = ok(made);
  return { layout, canvasId: made.ok ? made.focus! : "" };
}

const canvasOf = (layout: ProfileLayout, id: string) =>
  layout.sections.find((section) => section.id === id) as CanvasSection;

// --- pointer to units -------------------------------------------------------

test("a pointer's travel is in canvas units, whatever the canvas's size", () => {
  assert.equal(toUnits(100, 1000), 0.1);
  assert.equal(toUnits(100, 0), 0);
  assert.deepEqual(
    pointInCanvas(150, 250, { left: 100, top: 200, width: 500 }),
    { x: 0.1, y: 0.1 },
  );
  // Rotated a quarter turn, a drag to the right is a drag down the element.
  const turned = unrotateDelta(1, 0, 90);
  assert.ok(Math.abs(turned.dx) < 1e-9);
  assert.ok(Math.abs(turned.dy + 1) < 1e-9);
  assert.deepEqual(unrotateDelta(0.2, 0.1, 0), { dx: 0.2, dy: 0.1 });
});

// --- resizing ---------------------------------------------------------------

const box = { x: 0.2, y: 0.1, w: 0.4, h: 0.2 };

test("a side handle moves its side and the opposite one stays", () => {
  assert.deepEqual(resizeBox(box, "e", 0.1, 0, { aspect: 0.5 }), {
    ...box,
    w: 0.5,
  });
  assert.deepEqual(resizeBox(box, "w", 0.1, 0, { aspect: 0.5 }), {
    ...box,
    x: 0.3,
    w: 0.3,
  });
  assert.deepEqual(resizeBox(box, "n", 0, -0.05, { aspect: 0.5 }), {
    ...box,
    y: 0.05,
    h: 0.25,
  });
});

test("Shift keeps the proportions and Alt resizes from the centre", () => {
  const kept = resizeBox(box, "se", 0.2, 0, { aspect: 0.5, keepRatio: true });
  assert.ok(Math.abs(kept.w / kept.h - box.w / box.h) < 1e-3);
  assert.equal(kept.x, box.x);
  assert.equal(kept.y, box.y);
  const centred = resizeBox(box, "e", 0.05, 0, {
    aspect: 0.5,
    fromCentre: true,
  });
  assert.equal(centred.w, 0.5);
  assert.equal(centred.x + centred.w / 2, box.x + box.w / 2);
});

test("a resize stops at the canvas's edge and never under the minimum", () => {
  const wide = resizeBox(box, "e", 5, 0, { aspect: 0.5 });
  assert.equal(wide.x + wide.w, 1);
  const tall = resizeBox(box, "s", 0, 5, { aspect: 0.5 });
  assert.equal(tall.y + tall.h, 0.5);
  const tiny = resizeBox(box, "se", -5, -5, { aspect: 0.5 });
  assert.equal(tiny.w, MIN_ELEMENT_SIZE);
  assert.equal(tiny.h, MIN_ELEMENT_SIZE);
  assert.equal(tiny.x, box.x);
});

test("Shift keeps the proportions at a canvas edge too: both axes stop together", () => {
  const ratio = (one: { w: number; h: number }) => one.w / one.h;
  // A square near the right edge, pulled down and out: the height runs out
  // first (0.4 left below it) and the width stops with it.
  const square = { x: 0.5, y: 0.1, w: 0.2, h: 0.2 };
  const corner = resizeBox(square, "se", 0.4, 0.4, {
    aspect: 0.5,
    keepRatio: true,
  });
  assert.ok(Math.abs(ratio(corner) - 1) < 1e-3, JSON.stringify(corner));
  assert.equal(corner.x, square.x);
  assert.equal(corner.y, square.y);
  assert.equal(corner.h, 0.4);
  assert.ok(corner.x + corner.w <= 1 + 1e-9);
  // A side handle against the left edge: the right side stays, the height
  // grows around the centre and stops with the width.
  const wide = { x: 0.1, y: 0.1, w: 0.2, h: 0.1 };
  const side = resizeBox(wide, "w", -0.5, 0, { aspect: 0.5, keepRatio: true });
  assert.ok(Math.abs(ratio(side) - 2) < 1e-3, JSON.stringify(side));
  assert.equal(side.x, 0);
  assert.ok(Math.abs(side.x + side.w - (wide.x + wide.w)) < 1e-9);
  assert.ok(Math.abs(side.y + side.h / 2 - (wide.y + wide.h / 2)) < 1e-3);
  // From the centre (Alt) near the top: the room above decides both.
  const high = { x: 0.4, y: 0.05, w: 0.2, h: 0.1 };
  const centred = resizeBox(high, "se", 0.3, 0.3, {
    aspect: 0.5,
    keepRatio: true,
    fromCentre: true,
  });
  assert.ok(Math.abs(ratio(centred) - 2) < 1e-3, JSON.stringify(centred));
  assert.equal(centred.y, 0);
  assert.ok(Math.abs(centred.x + centred.w / 2 - 0.5) < 1e-3);
});

test("what a handle drag previews is what the operation keeps", () => {
  const { layout, canvasId } = canvasWith();
  const added = addElement(layout, canvasId, { type: "shape", box });
  const id = added.ok ? added.focus! : "";
  for (const handle of ["n", "se", "w", "ne"] as const) {
    const preview = resizeBox(box, handle, 0.13, -0.07, {
      aspect: 0.5,
      keepRatio: handle === "se",
    });
    const kept = ok(resizeElement(ok(added), id, preview));
    assert.deepEqual(canvasOf(kept, canvasId).elements[0].box, preview);
  }
});

// --- rotating ---------------------------------------------------------------

test("the rotate handle turns by the angle swept, and Shift snaps to 15 degrees", () => {
  const square = { x: 0.4, y: 0.1, w: 0.2, h: 0.2 };
  const above = { x: 0.5, y: 0 };
  const below = { x: 0.5, y: 0.4 };
  // From straight up, the pointer's own angle: a quarter turn each way, a
  // half turn straight down.
  assert.equal(rotationAfter(square, 0, above, above), 0);
  assert.equal(rotationAfter(square, 0, above, { x: 0.7, y: 0.2 }), 90);
  assert.equal(rotationAfter(square, 0, above, { x: 0.3, y: 0.2 }), -90);
  assert.equal(rotationAfter(square, 0, above, { x: 0.5, y: 0.5 }), 180);
  // The handle hangs below: taking it is no turn at all, and swinging it
  // to the left side is a quarter turn clockwise.
  assert.equal(rotationAfter(square, 0, below, below), 0);
  assert.equal(rotationAfter(square, 0, below, { x: 0.3, y: 0.2 }), 90);
  // An element already turned keeps its angle and adds the sweep, folded
  // back into -180..180.
  assert.equal(rotationAfter(square, 30, below, below), 30);
  assert.equal(rotationAfter(square, 170, above, { x: 0.7, y: 0.2 }), -100);
  const loose = rotationAfter(square, 0, above, { x: 0.61, y: 0.05 });
  assert.notEqual(loose % 15, 0);
  assert.equal(
    rotationAfter(square, 0, above, { x: 0.61, y: 0.05 }, true) % 15,
    0,
  );
});

test("a turned box covers its corners' reach, which the toolbar clears", () => {
  const box = { x: 0.2, y: 0.1, w: 0.4, h: 0.2 };
  assert.deepEqual(rotatedBounds(box, 0), box);
  const quarter = rotatedBounds(box, 90);
  assert.ok(Math.abs(quarter.w - 0.2) < 1e-9);
  assert.ok(Math.abs(quarter.h - 0.4) < 1e-9);
  assert.ok(Math.abs(quarter.y - 0) < 1e-9);
  const eighth = rotatedBounds(box, -45);
  // Wider and taller than the box, around the same centre.
  assert.ok(eighth.w > box.w && eighth.h > box.h);
  assert.ok(Math.abs(eighth.x + eighth.w / 2 - 0.4) < 1e-9);
  assert.ok(Math.abs(eighth.y + eighth.h / 2 - 0.2) < 1e-9);
});

/** A style declaration's custom properties, as the drag reads and writes them. */
function fakeStyle(initial: Record<string, string>) {
  const values = new Map(Object.entries(initial));
  const style: StyleLike = {
    getPropertyValue: (name: string) => values.get(name) ?? "",
    getPropertyPriority: () => "",
    setProperty: (name: string, value: string | null) => {
      values.set(name, value ?? "");
    },
    removeProperty: (name: string) => {
      const was = values.get(name) ?? "";
      values.delete(name);
      return was;
    },
  };
  return { style, values };
}

test("letting go of a press puts back exactly the styles React drew", () => {
  const drawn = {
    "--el-x": "10%",
    "--el-y": "20%",
    "--el-w": "30%",
    "--el-h": "40%",
    "--el-r": "15deg",
    "--el-a": "0.3 / 0.2",
  };
  const frame = fakeStyle(drawn);
  const chrome = fakeStyle(drawn);
  // A click: nothing written, nothing taken away.
  holdStyles([frame.style, chrome.style])();
  assert.deepEqual(Object.fromEntries(frame.values), drawn);
  assert.deepEqual(Object.fromEntries(chrome.values), drawn);
  // A drag that wrote its live box (and a turn), then was let go or
  // cancelled: React's values are back.
  const restore = holdStyles([frame.style, chrome.style]);
  for (const { style } of [frame, chrome]) {
    style.setProperty("--el-x", "55%");
    style.setProperty("--el-w", "12%");
    style.setProperty("--el-r", "90deg");
  }
  restore();
  assert.deepEqual(Object.fromEntries(frame.values), drawn);
  assert.deepEqual(Object.fromEntries(chrome.values), drawn);
  // A property React never drew stays undrawn.
  const bare = fakeStyle({ "--el-x": "1%" });
  const undo = holdStyles([bare.style]);
  bare.style.setProperty("--el-r", "45deg");
  undo();
  assert.deepEqual(Object.fromEntries(bare.values), { "--el-x": "1%" });
});

// --- marquee and groups -------------------------------------------------------

test("a marquee takes what it touches, drawn either way", () => {
  assert.deepEqual(marqueeRect({ x: 0.5, y: 0.3 }, { x: 0.1, y: 0.1 }), {
    x: 0.1,
    y: 0.1,
    w: 0.4,
    h: 0.19999999999999998,
  });
  const elements = [
    { id: "a", box: { x: 0, y: 0, w: 0.1, h: 0.1 } },
    { id: "b", box: { x: 0.3, y: 0.2, w: 0.1, h: 0.1 } },
    { id: "c", box: { x: 0.8, y: 0.3, w: 0.1, h: 0.1 } },
  ];
  assert.deepEqual(
    elementsInRect({ x: 0.05, y: 0.05, w: 0.3, h: 0.2 }, elements),
    ["a", "b"],
  );
  // Touching edges is not touching.
  assert.equal(
    boxesIntersect(
      { x: 0, y: 0, w: 0.1, h: 0.1 },
      { x: 0.1, y: 0, w: 1, h: 1 },
    ),
    false,
  );
  assert.deepEqual(selectionBounds(elements.map((one) => one.box)), {
    x: 0,
    y: 0,
    w: 0.9,
    h: 0.4,
  });
  assert.equal(selectionBounds([]), null);
});

test("a group drag stops when its first member meets an edge, as the move does", () => {
  const boxes = [
    { x: 0.1, y: 0.1, w: 0.2, h: 0.1 },
    { x: 0.7, y: 0.2, w: 0.2, h: 0.1 },
  ];
  assert.deepEqual(groupDelta(boxes, 0.5, 0, 0.5), { dx: 0.1, dy: 0 });
  assert.deepEqual(groupDelta(boxes, -0.5, -0.5, 0.5), { dx: -0.1, dy: -0.1 });
  assert.deepEqual(groupDelta([], 1, 1, 0.5), { dx: 0, dy: 0 });
  const { layout, canvasId } = canvasWith();
  let doc = layout;
  const ids: string[] = [];
  for (const one of boxes) {
    const added = addElement(doc, canvasId, { type: "shape", box: one });
    doc = ok(added);
    ids.push(added.ok ? added.focus! : "");
  }
  const delta = groupDelta(boxes, 0.5, 0.05, 0.5);
  const moved = ok(moveElements(doc, ids, delta.dx, delta.dy));
  assert.deepEqual(
    canvasOf(moved, canvasId).elements.map((one) => one.box.x),
    [0.2, 0.8],
  );
});

test("Shift-click adds and takes away, Tab walks around", () => {
  assert.deepEqual(toggleInSelection(["a"], "b", false), ["b"]);
  assert.deepEqual(toggleInSelection(["a"], "b", true), ["a", "b"]);
  assert.deepEqual(toggleInSelection(["a", "b"], "a", true), ["b"]);
  // The last one stays: a Shift-click never leaves nothing selected.
  assert.deepEqual(toggleInSelection(["a"], "a", true), ["a"]);
  assert.equal(nextInCycle(["a", "b", "c"], "c", 1), "a");
  assert.equal(nextInCycle(["a", "b", "c"], "a", -1), "c");
  assert.equal(nextInCycle(["a", "b", "c"], null, 1), "a");
  assert.equal(nextInCycle(["a", "b", "c"], null, -1), "c");
  assert.equal(nextInCycle([], "a", 1), null);
});

test("a dropped picture lands centred on the pointer, in its shape, inside the canvas", () => {
  const placed = dropBox({ x: 0.5, y: 0.25 }, 0.5, {
    width: 1600,
    height: 900,
  });
  assert.ok(Math.abs(placed.x + placed.w / 2 - 0.5) < 1e-3);
  assert.ok(Math.abs(placed.h / placed.w - 9 / 16) < 1e-3);
  const corner = dropBox({ x: 0.99, y: 0.49 }, 0.5, null);
  assert.ok(corner.x + corner.w <= 1);
  assert.ok(corner.y + corner.h <= 0.5);
});

test("the part of a canvas on screen, in its units", () => {
  // An 800px canvas, 400px tall (aspect 0.5), whose top 100px are scrolled
  // above the view and whose right 200px are past it.
  const canvas = { left: 100, top: -100, width: 800, height: 400 };
  const view = { left: 0, top: 0, right: 700, bottom: 900 };
  assert.deepEqual(visibleCanvasRect(canvas, view), {
    x: 0,
    y: 0.125,
    w: 0.75,
    h: 0.375,
  });
  // Wholly in view: the whole canvas.
  assert.deepEqual(
    visibleCanvasRect(canvas, { left: 0, top: -200, right: 1000, bottom: 900 }),
    { x: 0, y: 0, w: 1, h: 0.5 },
  );
  // Out of sight, or not drawn: nothing to centre on.
  assert.equal(visibleCanvasRect({ ...canvas, top: 1000 }, view), null);
  assert.equal(visibleCanvasRect({ ...canvas, width: 0 }, view), null);
});

test("a new element lands in the middle of what is on screen, never on top of another", () => {
  const size = { w: 0.5, h: 0.1 };
  const centre = (box: { x: number; y: number; w: number; h: number }) => ({
    x: Math.round((box.x + box.w / 2) * 1e4) / 1e4,
    y: Math.round((box.y + box.h / 2) * 1e4) / 1e4,
  });
  // No view: the canvas's middle.
  const first = newElementBox(size, 0.5, []);
  assert.deepEqual(first, { x: 0.25, y: 0.2, w: 0.5, h: 0.1 });
  // The visible part's middle when the editor knows it.
  const visible = { x: 0, y: 0.3, w: 0.5, h: 0.2 };
  assert.deepEqual(centre(newElementBox(size, 0.5, [], visible)), {
    x: 0.25,
    y: 0.4,
  });
  // A run of additions steps down and across, each in a spot of its own.
  const placed = [first];
  for (let n = 0; n < 5; n++) placed.push(newElementBox(size, 0.5, placed));
  for (let n = 1; n < placed.length; n++) {
    assert.ok(
      Math.abs(placed[n].x - placed[n - 1].x - CASCADE_STEP) < 1e-9,
      `step ${n} across`,
    );
    assert.ok(
      Math.abs(placed[n].y - placed[n - 1].y - CASCADE_STEP) < 1e-9,
      `step ${n} down`,
    );
  }
  // Something of another size centred there still moves the new one aside.
  const image = newElementBox({ w: 0.3, h: 0.3 }, 0.5, [first]);
  assert.notDeepEqual(centre(image), centre(first));
  // A spot that is free is used, even with elements elsewhere.
  assert.deepEqual(
    newElementBox(size, 0.5, [{ x: 0, y: 0, w: 0.1, h: 0.1 }]),
    first,
  );
  // Inside the canvas always: in a crowded corner the steps turn back.
  const corner = { x: 0.9, y: 0.4, w: 0.1, h: 0.1 };
  const cornerView = { x: 0.9, y: 0.4, w: 0.1, h: 0.1 };
  const one = newElementBox({ w: 0.1, h: 0.1 }, 0.5, [corner], cornerView);
  assert.ok(one.x + one.w <= 1 && one.y + one.h <= 0.5);
  assert.ok(one.x < corner.x && one.y < corner.y, "stepped up and across");
  // Too big for the canvas: as big as it is, at its origin.
  assert.deepEqual(newElementBox({ w: 2, h: 2 }, 0.5, []), {
    x: 0,
    y: 0,
    w: 1,
    h: 0.5,
  });
  // A picked picture takes its own proportions, then the same place.
  assert.deepEqual(pictureSize(0.5, { width: 1600, height: 900 }), {
    w: 0.34,
    h: 0.34 * (9 / 16),
  });
  assert.equal(pictureSize(0.2, { width: 100, height: 400 }).h, 0.2);
});

test("the aspect presets name their shapes, anything else is a number", () => {
  assert.deepEqual(
    ASPECT_PRESETS.map((one) => one.label),
    ["16:9", "3:2", "2:1", "1:1", "4:5"],
  );
  assert.equal(aspectPreset(0.5625)?.label, "16:9");
  assert.equal(aspectPreset(0.6667)?.label, "3:2");
  assert.equal(aspectPreset(0.7), null);
  assert.equal(aspectLabel(0.5), "2:1");
  assert.equal(aspectLabel(0.7), "70%");
});

// --- keys -------------------------------------------------------------------------

test("the keys of a selection: nudges, copies, order, Tab, never while typing", () => {
  assert.deepEqual(elementCommand(key("ArrowLeft"), false), {
    kind: "nudge",
    dx: -1,
    dy: 0,
  });
  assert.deepEqual(
    elementCommand(key("ArrowDown", { shiftKey: true }), false),
    {
      kind: "nudge",
      dx: 0,
      dy: 10,
    },
  );
  assert.deepEqual(elementCommand(key("Delete"), false), { kind: "remove" });
  assert.deepEqual(elementCommand(key("Backspace"), false), { kind: "remove" });
  assert.deepEqual(elementCommand(key("d", { ctrlKey: true }), false), {
    kind: "duplicate",
  });
  assert.deepEqual(elementCommand(key("c", { metaKey: true }), false), {
    kind: "copy",
  });
  assert.deepEqual(elementCommand(key("x", { ctrlKey: true }), false), {
    kind: "cut",
  });
  assert.deepEqual(elementCommand(key("v", { ctrlKey: true }), false), {
    kind: "paste",
  });
  assert.deepEqual(elementCommand(key("a", { ctrlKey: true }), false), {
    kind: "select-all",
  });
  assert.deepEqual(elementCommand(key("Tab", { shiftKey: true }), false), {
    kind: "cycle",
    direction: -1,
  });
  assert.deepEqual(elementCommand(key("]", { ctrlKey: true }), false), {
    kind: "order",
    to: "forward",
  });
  assert.deepEqual(
    elementCommand(key("[", { ctrlKey: true, shiftKey: true }), false),
    { kind: "order", to: "back" },
  );
  // What a real keyboard sends for Ctrl+Shift and a bracket: the brace.
  assert.deepEqual(
    elementCommand(key("}", { ctrlKey: true, shiftKey: true }), false),
    { kind: "order", to: "front" },
  );
  assert.deepEqual(
    elementCommand(key("{", { metaKey: true, shiftKey: true }), false),
    { kind: "order", to: "back" },
  );
  assert.deepEqual(elementCommand(key("l", { ctrlKey: true }), false), {
    kind: "lock",
  });
  assert.deepEqual(elementCommand(key("Escape"), false), { kind: "deselect" });
  // Typing in a field always wins, and Alt with an arrow is not a nudge.
  assert.equal(elementCommand(key("ArrowLeft"), true), null);
  assert.equal(elementCommand(key("Delete"), true), null);
  assert.equal(elementCommand(key("ArrowLeft", { altKey: true }), false), null);
  assert.equal(elementCommand(key("z", { ctrlKey: true }), false), null);
});

// --- clipboard ----------------------------------------------------------------------

test("copied elements paste into any canvas with new identities, at the pointer", () => {
  const { layout, canvasId } = canvasWith();
  const added = addElement(layout, canvasId, {
    type: "text",
    box: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
    config: { text: "Olá" },
  });
  const id = added.ok ? added.focus! : "";
  const copied = copyElements(ok(added), [id]);
  assert.ok(copied);
  // A copy is plain data: editing the document afterwards does not touch it.
  ok(updateElementConfig(ok(added), id, { text: "Tchau" }));
  const second = addCanvasSection(ok(added), { aspect: 1 });
  const otherId = second.ok ? second.focus! : "";
  const pasted = pasteElements(ok(second), otherId, copied!, {
    x: 0.5,
    y: 0.5,
  });
  const doc = ok(pasted);
  const element = canvasOf(doc, otherId).elements[0];
  assert.notEqual(element.id, id);
  assert.deepEqual(pasted.ok ? pasted.created : [], [element.id]);
  assert.equal(element.box.x, 0.5);
  assert.equal(element.box.y, 0.5);
  assert.equal(element.type === "text" && element.config.text, "Olá");
});

// --- sharing ---------------------------------------------------------------------

test("an edit to one element keeps every other element and section the same object", () => {
  const { layout, canvasId } = canvasWith();
  let doc = layout;
  const ids: string[] = [];
  for (const x of [0.1, 0.4, 0.7]) {
    const added = addElement(doc, canvasId, {
      type: "shape",
      box: { x, y: 0.1, w: 0.1, h: 0.1 },
    });
    doc = ok(added);
    ids.push(added.ok ? added.focus! : "");
  }
  const before = shareUnchanged(layout, doc);
  const edited = ok(updateElementConfig(before, ids[1], { fill: "#ff0000" }));
  const shared = shareUnchanged(before, edited);
  assert.deepEqual(shared, edited);
  const was = canvasOf(before, canvasId);
  const now = canvasOf(shared, canvasId);
  assert.notEqual(now, was);
  assert.equal(now.elements[0], was.elements[0]);
  assert.notEqual(now.elements[1], was.elements[1]);
  assert.equal(now.elements[2], was.elements[2]);
  // The flow sections were not touched at all.
  assert.equal(shared.sections[0], before.sections[0]);
  // A canvas setting is seen even with its elements untouched.
  const taller = structuredClone(shared);
  canvasOf(taller, canvasId).phone = "stack";
  assert.equal(
    canvasOf(shareUnchanged(shared, taller), canvasId).phone,
    "stack",
  );
  // Nothing changed is the same document.
  assert.equal(shareUnchanged(shared, structuredClone(shared)), shared);
});

// --- words ------------------------------------------------------------------------

test("elements, moves and uploads are said in all three languages", () => {
  const { layout, canvasId } = canvasWith();
  const added = addElement(layout, canvasId, {
    type: "text",
    box: { x: 0.25, y: 0.125, w: 0.3, h: 0.1 },
    config: { text: "Jogando desde sempre, todo dia" },
  });
  const doc = ok(added);
  const id = added.ok ? added.focus! : "";
  const element = canvasOf(doc, canvasId).elements[0];
  assert.equal(elementLabel("en", element), "Jogando desde sempre, todo");
  assert.match(
    elementAddedMessage("en", doc, id),
    /added at section 3, layer 1 of 1/,
  );
  assert.equal(
    elementMovedMessage("en", doc, id),
    "Jogando desde sempre, todo at 25% across, 25% down.",
  );
  const kinds = [
    "quota",
    "sensitive",
    "too_large",
    "invalid",
    "animation_too_long",
    "too_many_frames",
    "too_many_pixels",
    "too_heavy",
    "unsupported_animation",
    "unusable",
    "busy",
    "rate_limited",
    "in_use",
    "not_found",
    "mfa_required",
    "offline",
    "cancelled",
    "unavailable",
    "unknown",
  ] as const;
  // A picture refused for what it is says so in its own words: none of the
  // reasons a GIF can meet reads as "not an image uloggd accepts".
  const picture = new Set(
    kinds
      .filter((kind) =>
        [
          "invalid",
          "animation_too_long",
          "too_many_frames",
          "too_many_pixels",
          "too_heavy",
          "unsupported_animation",
          "unusable",
        ].includes(kind),
      )
      .map((kind) =>
        mediaErrorMessage("pt-BR", new LayoutMediaError(kind, "x", 400)),
      ),
  );
  assert.equal(picture.size, 7, "each picture refusal has words of its own");
  // The layout's own duration, the one the server's preset keeps.
  assert.equal(LAYOUT_ANIMATION_SECONDS * 1000, IMAGE_PRESETS.layout.duration);
  for (const lang of LANGS)
    assert.match(
      mediaErrorMessage(
        lang,
        new LayoutMediaError("animation_too_long", "x", 400),
      ),
      new RegExp(`\\b${LAYOUT_ANIMATION_SECONDS}\\b`),
    );
  for (const kind of kinds) {
    const error = new LayoutMediaError(kind, "x", 400, {
      limit: 15,
      count: 15,
      bytes_limit: 10485760,
      bytes: 5242880,
    });
    const said = LANGS.map((lang) => mediaErrorMessage(lang, error));
    for (const text of said) {
      assert.ok(text.length > 10, `${kind}: ${text}`);
      assert.ok(!text.includes(EM_DASH), `${kind} has an em dash`);
    }
    assert.equal(new Set(said).size, 3, `${kind} is not translated`);
  }
  // The numbers are the server's: whatever limits it sends are the ones said.
  assert.match(
    mediaErrorMessage(
      "pt-BR",
      new LayoutMediaError("quota", "x", 409, {
        limit: 15,
        count: 15,
        bytes_limit: 10485760,
        bytes: 5242880,
      }),
    ),
    /15 de 15 imagens e 5 de 10 MB/,
  );
  assert.match(
    mediaErrorMessage(
      "en",
      new LayoutMediaError("quota", "x", 409, {
        limit: 7,
        count: 2,
        bytes_limit: 3145728,
        bytes: 3145728,
      }),
    ),
    /2 of 7 images and 3 of 3 MB/,
  );
  // An answer without them says the limit without inventing numbers.
  for (const lang of LANGS) {
    const said = mediaErrorMessage(
      lang,
      new LayoutMediaError("quota", "x", 409),
    );
    assert.doesNotMatch(said, /\d/, lang);
  }
  assert.equal(new LayoutMediaError("quota", "x", 409).quota, null);
  assert.equal(
    quotaText("en", {
      count: 3,
      limit: 15,
      bytes: 1572864,
      bytes_limit: 10485760,
    }),
    "3 of 15 images, 1.5 of 10 MB",
  );
  // In the reader's numbers, and a small picture is not "0 MB".
  assert.equal(
    quotaText("pt-BR", {
      count: 3,
      limit: 15,
      bytes: 1572864,
      bytes_limit: 10485760,
    }),
    "3 de 15 imagens, 1,5 de 10 MB",
  );
  assert.equal(
    quotaText("es", {
      count: 1,
      limit: 15,
      bytes: 20480,
      bytes_limit: 10485760,
    }),
    "1 de 15 imágenes, 20 KB de 10 MB",
  );
  assert.equal(
    quotaText("en", { count: 0, limit: 15, bytes: 0, bytes_limit: 10485760 }),
    "0 of 15 images, 0 of 10 MB",
  );
  // The size refusal says the limit the browser and the server both keep.
  for (const lang of LANGS)
    assert.match(
      mediaErrorMessage(lang, new LayoutMediaError("too_large", "x", 0)),
      /15 MB/,
    );
  for (const reason of ["locked", "bounds", "canvas"] as const)
    assert.equal(
      new Set(LANGS.map((lang) => refusalMessage(lang, reason))).size,
      3,
    );
});

test("what is said about an element agrees with its kind in Portuguese and Spanish", () => {
  const { layout, canvasId } = canvasWith();
  let doc = layout;
  const ids: Record<string, string> = {};
  for (const type of ["image", "text", "shape"] as const) {
    const added = addElement(doc, canvasId, {
      type,
      box: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 },
      config: type === "text" ? { text: "Minha frase" } : undefined,
    });
    doc = ok(added);
    ids[type] = added.ok ? added.focus! : "";
  }
  const said = (lang: UiLang, type: string) =>
    elementAddedMessage(lang, doc, ids[type]);
  assert.match(said("pt-BR", "image"), /^Imagem adicionada na seção/);
  assert.match(said("pt-BR", "text"), /^Texto adicionado na seção/);
  assert.match(said("pt-BR", "shape"), /^Forma adicionada na seção/);
  assert.match(said("es", "image"), /^Imagen añadida en la sección/);
  assert.match(said("es", "text"), /^Texto añadido en la sección/);
  assert.match(said("es", "shape"), /^Forma añadida en la sección/);
  assert.match(said("en", "image"), /^Image added at section/);
  const image = canvasOf(doc, canvasId).elements[0];
  assert.match(
    elementRotatedMessage("pt-BR", image),
    /^Imagem girada em 0 graus/,
  );
  assert.match(elementRotatedMessage("es", image), /^Imagen girada a 0 grados/);
  assert.match(
    elementHiddenMessage("pt-BR", image, true),
    /^Imagem oculta em todos/,
  );
  const text = canvasOf(doc, canvasId).elements[1];
  assert.match(
    elementHiddenMessage("es", text, true),
    /^Texto oculto en todos/,
  );
  assert.match(elementHiddenMessage("pt-BR", text, false), /^Texto visível/);
  for (const lang of LANGS)
    for (const message of [
      said(lang, "shape"),
      elementRotatedMessage(lang, text),
      elementHiddenMessage(lang, image, true),
    ])
      assert.ok(!message.includes(EM_DASH), message);
});
