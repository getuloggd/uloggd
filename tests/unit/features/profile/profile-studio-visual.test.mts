import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { ShortcutsBlock } from "@/features/profile/components/layout/blocks/shortcuts-block.tsx";
import {
  SocialBlock,
  StatsBlock,
} from "@/features/profile/components/layout/blocks/profile-blocks.tsx";
import type { ProfileBundle } from "@/features/profile/layout/block-data.ts";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  createBlock,
  type CanvasElement,
  type CanvasSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  CANVAS_REFERENCE_REM,
  CANVAS_REFERENCE_WIDTH,
  LINE_THICKNESS,
  createElement,
  fitBoxToPicture,
  hugBox,
  lineThickness,
  stackOrder,
  type ElementBox,
} from "@/features/profile/layout/layout-canvas.ts";
import {
  addCanvasSection,
  addElement,
  fitImageToPicture,
  hugElement,
  setElementLocked,
  setLineThickness,
  setShapeKind,
} from "@/features/profile/layout/canvas-operations.ts";
import type { Outcome } from "@/features/profile/layout/layout-operations.ts";
import { validateLayout } from "@/features/profile/layout/layout-validation.ts";
import {
  EMBEDDED_FRAME_CLASS,
  EMBEDDED_PLACEMENT,
  canvasBlockClass,
  canvasContentClass,
  canvasElementClass,
} from "@/features/profile/components/layout/layout-grid.tsx";
import {
  anchoredBox,
  resizeBox,
} from "@/features/profile/studio/element-geometry.ts";
import {
  alignItems,
  contentFollowsAlignment,
  distributeItems,
  drawnRect,
  huggedHeight,
  placeAt,
  snapRect,
  snapResize,
  textAlignFor,
  visualItem,
  visualRect,
} from "@/features/profile/studio/element-visual.ts";
import {
  amend,
  record,
  startHistory,
  undo,
} from "@/features/profile/studio/layout-history.ts";

/**
 * What an element looks like, as opposed to the box it is placed by, and
 * the alignment, distribution, snapping and resizing that follow what is
 * seen: a whole picture in a wider frame, a line in a taller box, a turned
 * rectangle. Plus the pieces the editor keeps in step with what it measures
 * (a box hugging its content, a frame taking its picture's proportions) and
 * the phone's stacked order.
 */

/** Equal at the precision boxes are kept at: a ten-thousandth of the width. */
const close = (actual: number, expected: number, message?: string) =>
  assert.ok(
    Math.abs(actual - expected) <= 1e-4,
    `${message ?? ""} ${actual} is not ${expected}`,
  );

function element(
  type: "image" | "text" | "shape",
  box: ElementBox,
  config: Record<string, unknown> = {},
  extra: Partial<CanvasElement> = {},
): CanvasElement {
  return {
    ...createElement(type, `${type}${Math.round(box.x * 1e4)}x`, 3, {
      box,
      config,
    }),
    ...extra,
  } as CanvasElement;
}

const ASPECT = 0.5;

test("a picture shown whole is drawn at its own proportions in the middle of its frame", () => {
  // A wide frame with a square picture: the picture is as tall as the frame.
  const wide = element(
    "image",
    { x: 0.1, y: 0.1, w: 0.4, h: 0.2 },
    { fit: "contain" },
  );
  const square = { width: 500, height: 500 };
  const drawn = drawnRect(wide, square);
  close(drawn.w, 0.2);
  close(drawn.h, 0.2);
  close(drawn.x, 0.2, "centred across");
  close(drawn.y, 0.1);
  // A tall frame with a wide picture: as wide as the frame, centred down.
  const tall = element(
    "image",
    { x: 0, y: 0, w: 0.2, h: 0.4 },
    { fit: "contain" },
  );
  const strip = drawnRect(tall, { width: 400, height: 200 });
  close(strip.w, 0.2);
  close(strip.h, 0.1);
  close(strip.y, 0.15, "centred down");
  // Covering, or with no size known yet, it fills the frame.
  assert.deepEqual(
    drawnRect(
      { ...wide, config: { ...wide.config, fit: "cover" } } as never,
      square,
    ),
    wide.box,
  );
  assert.deepEqual(drawnRect(wide, null), wide.box);
});

test("a line is its stroke, a turned element the rectangle around it", () => {
  const line = element(
    "shape",
    { x: 0.1, y: 0.1, w: 0.4, h: 0.02 },
    { shape: "line", thickness: 0.004 },
  );
  const stroke = drawnRect(line);
  close(stroke.h, 0.004);
  close(stroke.y, 0.108, "across the box's middle");
  // One saved before thickness existed: its pixels at the reference width.
  const legacy = element(
    "shape",
    { x: 0.1, y: 0.1, w: 0.4, h: 0.02 },
    { shape: "line", strokeWidth: 2 },
  );
  if (legacy.type === "shape")
    close(lineThickness(legacy.config), 2 / CANVAS_REFERENCE_WIDTH);
  // A square turned 45 degrees covers a square √2 as wide, same centre.
  const turned = element(
    "shape",
    { x: 0.2, y: 0.1, w: 0.1, h: 0.1 },
    {},
    { rotation: 45 },
  );
  const around = visualRect(turned);
  close(around.w, 0.1 * Math.SQRT2);
  close(around.x + around.w / 2, 0.25);
  close(around.y + around.h / 2, 0.15);
});

test("one element aligns to the canvas by what it draws", () => {
  // A whole picture in a wider frame: its picture, not its frame, meets the edge.
  const picture = element(
    "image",
    { x: 0.3, y: 0.1, w: 0.4, h: 0.2 },
    { fit: "contain" },
  );
  const square = { width: 1, height: 1 };
  const right = alignItems([visualItem(picture, square)], "right", ASPECT).get(
    picture.id,
  )!;
  const drawn = drawnRect({ ...picture, box: right } as CanvasElement, square);
  close(drawn.x + drawn.w, 1, "the picture's right edge on the canvas's");
  // That needed the frame past the edge, so the frame became the picture.
  close(right.w, 0.2);
  close(right.x, 0.8);
  // Its bottom on the canvas's bottom fits without that: the frame just moves.
  const bottom = alignItems(
    [visualItem(picture, square)],
    "bottom",
    ASPECT,
  ).get(picture.id)!;
  close(bottom.y + bottom.h, ASPECT);
  close(bottom.w, 0.4);

  // A line in a taller box: its stroke meets the top, and its box hugs it.
  const line = element(
    "shape",
    { x: 0.1, y: 0.2, w: 0.4, h: 0.02 },
    { shape: "line", thickness: 0.004 },
  );
  const top = alignItems([visualItem(line)], "top", ASPECT).get(line.id)!;
  close(top.y, 0);
  close(top.h, 0.004);

  // A turned square sits wholly inside: no corner sticks out.
  const turned = element(
    "shape",
    { x: 0.4, y: 0.2, w: 0.1, h: 0.1 },
    {},
    { rotation: 45 },
  );
  const corner = alignItems([visualItem(turned)], "left", ASPECT).get(
    turned.id,
  )!;
  const covered = visualRect({ ...turned, box: corner } as CanvasElement);
  close(covered.x, 0, "its leftmost corner on the edge");
  const lifted = alignItems([visualItem(turned)], "top", ASPECT).get(
    turned.id,
  )!;
  close(visualRect({ ...turned, box: lifted } as CanvasElement).y, 0);
});

test("several align to the rectangle around them, locked ones counting and staying", () => {
  const rect = element(
    "shape",
    { x: 0.5, y: 0.1, w: 0.2, h: 0.2 },
    {},
    {
      locked: true,
    },
  );
  const circle = element(
    "shape",
    { x: 0.1, y: 0.25, w: 0.1, h: 0.1 },
    { shape: "circle" },
  );
  const left = alignItems(
    [visualItem(rect), visualItem(circle)],
    "left",
    ASPECT,
  );
  // The circle goes to the shared left edge, the circle's own: it stays...
  assert.equal(left.has(rect.id), false, "the locked one does not move");
  close(left.get(circle.id)!.x, 0.1);
  // ...and to the right, the locked rectangle's right edge, not the canvas's.
  const right = alignItems(
    [visualItem(rect), visualItem(circle)],
    "right",
    ASPECT,
  );
  close(right.get(circle.id)!.x + 0.1, 0.7);
  const top = alignItems([visualItem(rect), visualItem(circle)], "top", ASPECT);
  close(top.get(circle.id)!.y, 0.1);
  // Every one locked: nothing moves.
  assert.equal(
    alignItems([visualItem(rect)], "left", ASPECT).size,
    0,
    "a locked element alone does not align",
  );
  // Aligning a text to a side also sends its words there.
  assert.equal(textAlignFor("left"), "start");
  assert.equal(textAlignFor("center"), "center");
  assert.equal(textAlignFor("right"), "end");
  assert.equal(textAlignFor("top"), null);
});

test("distributing evens the gaps between what is drawn; a locked one in the middle stays", () => {
  const boxes = [
    { x: 0, y: 0, w: 0.1, h: 0.1 },
    { x: 0.15, y: 0, w: 0.1, h: 0.1 },
    { x: 0.6, y: 0, w: 0.1, h: 0.1 },
    { x: 0.9, y: 0, w: 0.1, h: 0.1 },
  ];
  const items = boxes.map((box) => visualItem(element("shape", box)));
  const moved = distributeItems(items, "x", ASPECT);
  // The ends stay; the two between take equal gaps of (1 - 0.4) / 3.
  assert.equal(moved.has(items[0].id), false);
  assert.equal(moved.has(items[3].id), false);
  close(moved.get(items[1].id)!.x, 0.3);
  close(moved.get(items[2].id)!.x, 0.6);
  const held = items.map((item, index) =>
    index === 1 ? { ...item, locked: true } : item,
  );
  const around = distributeItems(held, "x", ASPECT);
  assert.equal(around.has(items[1].id), false);
  close(around.get(items[2].id)!.x, 0.6);
  assert.equal(distributeItems(items.slice(0, 2), "x", ASPECT).size, 0);
});

test("a move snaps what is drawn, a group by its outer edges", () => {
  // A whole picture whose picture starts 0.1 inside its frame snaps that
  // edge, not the frame's, to another element's left.
  const picture = element(
    "image",
    { x: 0.403, y: 0.1, w: 0.4, h: 0.1 },
    { fit: "contain" },
  );
  const drawn = drawnRect(picture, { width: 2, height: 1 });
  close(drawn.x, 0.503);
  const snap = snapRect(drawn, [{ x: 0.5, y: 0.3, w: 0.15, h: 0.1 }], ASPECT);
  close(drawn.x + snap.dx, 0.5);
  assert.deepEqual(
    snap.guides.find((guide) => guide.axis === "x"),
    { axis: "x", at: 0.5 },
  );
  // Nothing within reach: no move, no guide.
  const free = snapRect({ x: 0.42, y: 0.12, w: 0.03, h: 0.03 }, [], ASPECT);
  assert.equal(free.dx, 0);
  assert.equal(free.guides.length, 0);
});

test("a resize snaps its moving edge, and a turned one keeps its opposite side", () => {
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.1 };
  const other = { x: 0.403, y: 0.3, w: 0.1, h: 0.1 };
  // The east edge, dragged to 0.398, is caught by the other's left at 0.403.
  const snapped = snapResize(box, "e", 0.098, 0, [other], { aspect: ASPECT });
  close(snapped.box.x + snapped.box.w, 0.403);
  close(snapped.box.x, 0.1, "the west side stays");
  assert.deepEqual(snapped.guides, [{ axis: "x", at: 0.403 }]);
  // With the proportions kept, the other axis follows the snapped one.
  const kept = snapResize(box, "e", 0.098, 0, [other], {
    aspect: ASPECT,
    keepRatio: true,
  });
  close(kept.box.w / kept.box.h, 2);
  close(kept.box.x + kept.box.w, 0.403);
  // A picture's own proportions, rather than its frame's.
  const picture = resizeBox(box, "e", 0.1, 0, {
    aspect: ASPECT,
    keepRatio: true,
    ratio: 1,
  });
  close(picture.w, picture.h);

  // Turned 45 degrees, its east handle dragged along its own axis: the
  // west side's middle stays where it was on the page.
  const turned = { x: 0.3, y: 0.1, w: 0.2, h: 0.1 };
  const angle = Math.PI / 4;
  const westMiddle = (b: ElementBox) => ({
    x: b.x + b.w / 2 - (Math.cos(angle) * b.w) / 2,
    y: b.y + b.h / 2 - (Math.sin(angle) * b.w) / 2,
  });
  const wider = resizeBox(turned, "e", 0.05, 0, {
    aspect: ASPECT,
    rotation: 45,
  });
  close(wider.w, 0.25);
  close(westMiddle(wider).x, westMiddle(turned).x, "anchor x");
  close(westMiddle(wider).y, westMiddle(turned).y, "anchor y");
  // The centre moved along the element's own axis: half the growth, at 45 degrees.
  close(wider.x + wider.w / 2 - 0.4, (0.025 * Math.SQRT2) / 2);
  close(wider.y + wider.h / 2 - 0.15, (0.025 * Math.SQRT2) / 2);
  // From the centre, the centre stays.
  const centred = anchoredBox(turned, 0.3, 0.1, "centre", "centre", 30);
  close(centred.x + centred.w / 2, 0.4);
  // A turned resize does not snap: its edges are not the canvas's lines.
  assert.deepEqual(
    snapResize(turned, "e", 0.05, 0, [other], { aspect: ASPECT, rotation: 45 })
      .guides,
    [],
  );
});

test("a moved box that would leave the canvas becomes what it draws, when that fits", () => {
  const line = visualItem(
    element(
      "shape",
      { x: 0.1, y: 0.47, w: 0.4, h: 0.04 },
      { shape: "line", thickness: 0.004 },
    ),
  );
  // Down by 0.005: the box would cross the bottom, its stroke would not.
  const moved = placeAt(line, 0, 0.005, ASPECT);
  close(moved.h, 0.004);
  close(moved.y, 0.493);
  // A box that fits just moves.
  const plain = placeAt(line, 0, -0.1, ASPECT);
  close(plain.h, 0.04);
});

test("a box hugs its content's height, and a frame takes its picture's proportions", () => {
  const box = { x: 0.1, y: 0.4, w: 0.3, h: 0.05 };
  // Taller: it grows down, and up when the canvas ends first.
  assert.deepEqual(hugBox(box, 0.08, ASPECT), { ...box, h: 0.08 });
  assert.deepEqual(hugBox(box, 0.2, ASPECT), { ...box, y: 0.3, h: 0.2 });
  // Never taller than the canvas.
  assert.equal(hugBox(box, 2, ASPECT).h, ASPECT);
  // A square frame for a 2:1 picture keeps its width and centre.
  const frame = fitBoxToPicture(
    { x: 0.2, y: 0.1, w: 0.2, h: 0.2 },
    { width: 1000, height: 500 },
    ASPECT,
  );
  assert.deepEqual(frame, { x: 0.2, y: 0.15, w: 0.2, h: 0.1 });
  // A portrait too tall for the canvas narrows instead.
  const portrait = fitBoxToPicture(
    { x: 0.2, y: 0, w: 0.4, h: 0.4 },
    { width: 100, height: 300 },
    ASPECT,
  );
  close(portrait.h, ASPECT);
  close(portrait.w, ASPECT / 3);
});

test("the phone's stacked column follows what is seen: rows top to bottom, left to right", () => {
  const order = stackOrder([
    { id: "image", box: { x: 0.6, y: 0.06, w: 0.3, h: 0.3 } },
    { id: "title", box: { x: 0.05, y: 0.05, w: 0.5, h: 0.1 } },
    { id: "body", box: { x: 0.05, y: 0.2, w: 0.5, h: 0.1 } },
    { id: "footer", box: { x: 0.05, y: 0.4, w: 0.9, h: 0.05 } },
  ]);
  // The title and the picture beside it are one row, read left to right;
  // the body starts below the title's middle, so it is the next row.
  assert.deepEqual(
    [...order.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id),
    ["title", "image", "body", "footer"],
  );
});

function ok(outcome: Outcome): ProfileLayout {
  if (!outcome.ok)
    assert.fail(`refused: ${outcome.reason} ${outcome.detail ?? ""}`);
  assert.equal(validateLayout(outcome.layout).ok, true, "result must validate");
  return outcome.layout;
}

function canvas(): { layout: ProfileLayout; canvasId: string } {
  const added = addCanvasSection(defaultLayout(), { aspect: ASPECT });
  return { layout: ok(added), canvasId: added.ok ? added.focus! : "" };
}

const elementsOf = (layout: ProfileLayout, id: string) =>
  (layout.sections.find((section) => section.id === id) as CanvasSection)
    .elements;

test("a line's box is its stroke, thinner than anything else, and it validates", () => {
  const { layout, canvasId } = canvas();
  const added = addElement(layout, canvasId, {
    type: "shape",
    box: { x: 0.1, y: 0.2, w: 0.4, h: LINE_THICKNESS.default },
    config: { shape: "line", thickness: LINE_THICKNESS.default },
  });
  let next = ok(added);
  const id = added.ok ? added.focus! : "";
  // Thicker: the box follows around the same middle.
  next = ok(setLineThickness(next, id, 0.01));
  const [line] = elementsOf(next, canvasId);
  close(line.box.h, 0.01);
  close(line.box.y + line.box.h / 2, 0.2 + LINE_THICKNESS.default / 2);
  // Out of range is refused.
  assert.equal(setLineThickness(next, id, 0.2).ok, false);
  // A rectangle again: a shape that can be seen, around the same middle.
  next = ok(setShapeKind(next, id, "rect"));
  const [rect] = elementsOf(next, canvasId);
  close(rect.box.h, 0.2);
  // And a line once more: back to its stroke.
  next = ok(setShapeKind(next, id, "line"));
  close(elementsOf(next, canvasId)[0].box.h, 0.01);
});

test("hugging is not a move: a locked element hugs, and one in step changes nothing", () => {
  const { layout, canvasId } = canvas();
  const added = addElement(layout, canvasId, {
    type: "text",
    box: { x: 0.1, y: 0.1, w: 0.4, h: 0.1 },
    config: { text: "Olá" },
  });
  let next = ok(added);
  const id = added.ok ? added.focus! : "";
  next = ok(setElementLocked(next, id, true));
  next = ok(hugElement(next, id, 0.06));
  close(elementsOf(next, canvasId)[0].box.h, 0.06);
  const same = hugElement(next, id, 0.06);
  assert.equal(same.ok, false);
  if (!same.ok) assert.equal(same.reason, "edge");
  // A frame takes its picture's proportions, but a locked one stays.
  const image = addElement(next, canvasId, {
    type: "image",
    box: { x: 0.5, y: 0.1, w: 0.2, h: 0.2 },
  });
  next = ok(image);
  const imageId = image.ok ? image.focus! : "";
  const fitted = ok(
    fitImageToPicture(next, imageId, { width: 800, height: 400 }),
  );
  close(elementsOf(fitted, canvasId)[1].box.h, 0.1);
  const locked = ok(setElementLocked(next, imageId, true));
  assert.equal(
    fitImageToPicture(locked, imageId, { width: 800, height: 400 }).ok,
    false,
  );
});

test("a correction joins the edit it follows in the history", () => {
  const first = defaultLayout();
  const edited = { ...first, page: { ...first.page, width: "wide" as const } };
  const corrected = {
    ...edited,
    page: { ...edited.page, density: "compact" as const },
  };
  let history = record(startHistory(first), edited, { at: 0 });
  history = amend(history, corrected);
  assert.equal(history.present, corrected);
  assert.equal(history.past.length, 1, "no step of its own");
  // Undo takes the edit and its correction back together.
  assert.equal(undo(history).present, first);
});

test("texts and blocks are set at the reference width the class scales from", () => {
  // The reference, in rem: 1000px at the usual 16px root.
  assert.equal(CANVAS_REFERENCE_REM * 16, CANVAS_REFERENCE_WIDTH);
  const scaled = canvasContentClass("scale").split(" ");
  assert.ok(
    scaled.includes(`[scale:tan(atan2(100cqw,${CANVAS_REFERENCE_REM}rem))]`),
  );
  assert.ok(scaled.includes("w-(--el-bw)"));
  assert.ok(scaled.includes("origin-top-left"));
  // In the site's own face, whatever face the reader chose: the boxes hug
  // what is laid out, so it is laid out alike for everybody.
  assert.ok(
    scaled.includes("[--interface-font-family:var(--font-inter),sans-serif]"),
  );
  assert.ok(scaled.includes("font-(family-name:--interface-font-family)"));
  // At the face's own line height, so a hugged heading ends where its
  // letters do.
  assert.ok(scaled.includes("[line-height:normal]"));
  // In a phone's stacked column, real size at the column's width, in the
  // reader's own face.
  const stacked = canvasContentClass("stack").split(" ");
  assert.ok(stacked.includes("@max-3xl/profile:scale-none"));
  assert.ok(stacked.includes("@max-3xl/profile:w-full"));
  assert.ok(
    stacked.includes("@max-3xl/profile:[--interface-font-family:inherit]"),
  );
  assert.ok(stacked.includes("@max-3xl/profile:[line-height:inherit]"));
  // A block's box is as tall as its element, so a framed block fills it.
  const block = canvasBlockClass("scale").split(" ");
  assert.ok(block.includes("h-(--el-bh)"));
  assert.deepEqual(EMBEDDED_FRAME_CLASS.split(" "), [
    "h-full",
    "overflow-hidden",
  ]);
  assert.ok(
    canvasBlockClass("stack").split(" ").includes("@max-3xl/profile:h-auto"),
  );
});

test("a hugged height comes from the layout box, whatever the turn or the zoom", () => {
  // A text 0.5 wide laid out 500 by 50 reference pixels is 0.05 tall: what
  // the offsets give, which no scale, turn or editor zoom changes (a turned
  // element's drawn rectangle would have been taller).
  assert.equal(huggedHeight(50, 500, 0.5), 0.05);
  // At a larger root size the layout grows in both directions alike.
  assert.equal(huggedHeight(56, 560, 0.5), 0.05);
  // Kept at the precision of a box.
  assert.equal(huggedHeight(33, 300, 0.3), 0.033);
  assert.equal(huggedHeight(10, 3, 0.1), 0.3333);
  // Nothing laid out yet: nothing to hug.
  assert.equal(huggedHeight(0, 500, 0.5), null);
  assert.equal(huggedHeight(50, 0, 0.5), null);
});

test("in a canvas the shortcuts row wraps inside its box instead of scrolling", () => {
  const bundle = {
    profile: { id: "p", username: "ana" },
    summary: {},
    social: {},
    standing: null,
    mineralCount: 0,
  } as unknown as ProfileBundle;
  const block = createBlock("shortcuts", "shortcutsone");
  const draw = (embedded: boolean) =>
    renderToStaticMarkup(
      h(ShortcutsBlock, {
        block: {
          ...block,
          style: { ...block.style, align: "center" },
        } as never,
        data: true as never,
        bundle,
        lang: "pt-BR",
        placement: embedded
          ? EMBEDDED_PLACEMENT
          : { fullWidth: true, pageBanner: false },
      }),
    );
  const row = /<nav[^>]*>/.exec(draw(true))?.[0] ?? "";
  assert.match(row, /flex-wrap:wrap/);
  assert.match(row, /overflow-x:visible/);
  assert.match(row, /margin-inline:0/);
  assert.match(row, /justify-content:center/);
  // Under the header, the row it always was.
  assert.doesNotMatch(/<nav[^>]*>/.exec(draw(false))?.[0] ?? "", /style=/);
});

test("an embedded block's element box is never clipped: the editor's handles hang from it", () => {
  const all = { mobile: true, tablet: true, desktop: true };
  for (const phone of ["scale", "stack"] as const) {
    const classes = canvasElementClass(
      { type: "block", visibility: all },
      phone,
    ).split(" ");
    assert.ok(
      !classes.some((token) => token.includes("overflow")),
      classes.join(" "),
    );
  }
  // The clipping is the block's own frame, inside.
  assert.ok(EMBEDDED_FRAME_CLASS.split(" ").includes("overflow-hidden"));
});

test("blocks whose content can be narrower than their box follow an alignment", () => {
  const inline = createBlock("stats", "statsone");
  assert.equal(
    contentFollowsAlignment({
      ...inline,
      config: { ...inline.config, variant: "inline" },
    } as never),
    true,
  );
  assert.equal(contentFollowsAlignment(inline), false, "tiles fill their box");
  assert.equal(
    contentFollowsAlignment(createBlock("heading", "headone")),
    true,
  );
  const social = createBlock("social", "socialone");
  assert.equal(
    contentFollowsAlignment({
      ...social,
      config: { ...social.config, variant: "icons" },
    } as never),
    true,
  );
  assert.equal(contentFollowsAlignment(social), false, "a list fills its box");
  assert.equal(
    contentFollowsAlignment(createBlock("shortcuts", "shortone")),
    true,
  );
  assert.equal(
    contentFollowsAlignment(createBlock("image", "imageone")),
    false,
  );
});

test("in a canvas the numbers and the social marks line up by the block's alignment", () => {
  const bundle = {
    profile: {
      id: "p",
      username: "ana",
      display_name: "Ana",
      youtube_username: "ana",
      twitch_username: "ana",
    },
    summary: {},
    social: {},
    standing: null,
    mineralCount: 0,
  } as unknown as ProfileBundle;
  const stats = createBlock("stats", "statsone");
  const inline = {
    ...stats,
    config: { ...stats.config, variant: "inline" },
    style: { ...stats.style, align: "end" },
  } as never;
  const row = (placement: typeof EMBEDDED_PLACEMENT | null) =>
    renderToStaticMarkup(
      h(StatsBlock, {
        block: inline,
        data: true as never,
        bundle,
        lang: "en",
        placement: placement ?? { fullWidth: true, pageBanner: false },
      }),
    );
  // A row of its own in a canvas (no line box above its numbers), right
  // aligned as the block is; inline as it was in a column.
  const link = (html: string) =>
    /<a [^>]*class="([^"]*)"/.exec(html)?.[1] ?? "";
  assert.ok(link(row(EMBEDDED_PLACEMENT)).split(" ").includes("flex"));
  assert.ok(link(row(null)).split(" ").includes("inline-flex"));
  assert.match(row(EMBEDDED_PLACEMENT), /justify-end/);
  const social = createBlock("social", "socialone");
  const marks = (placement: typeof EMBEDDED_PLACEMENT | null) =>
    /<nav[^>]*>/.exec(
      renderToStaticMarkup(
        h(SocialBlock, {
          block: {
            ...social,
            config: { ...social.config, variant: "icons" },
            style: { ...social.style, align: "center" },
          } as never,
          data: true as never,
          bundle,
          lang: "en",
          placement: placement ?? { fullWidth: true, pageBanner: false },
        }),
      ),
    )?.[0] ?? "";
  assert.match(marks(EMBEDDED_PLACEMENT), /justify-content:center/);
  assert.doesNotMatch(marks(null), /justify-content/);
});

test("the rows a canvas embeds are sized in rem, so a larger text setting scales them with the rest", async () => {
  const sheet = (
    await readFile("src/features/profile/styles/profile.css", "utf8")
  ).replace(/\r\n/g, "\n");
  const rule = (selector: string) => {
    const at = sheet.indexOf(`\n${selector} {`);
    assert.ok(at >= 0, selector);
    return sheet.slice(at, sheet.indexOf("}", at));
  };
  // Every length but a hairline is in rem.
  for (const selector of [
    ".profile-social-links a",
    ".profile-stats > a",
    ".profile-stat-label",
    ".profile-stat-icon",
    ".profile-stat-icon svg",
  ]) {
    const lengths = [...rule(selector).matchAll(/(\d+(?:\.\d+)?)px/g)].map(
      (match) => Number(match[1]),
    );
    assert.ok(
      lengths.every((length) => length <= 2),
      `${selector} still has ${lengths.join(", ")}px`,
    );
  }
  // And the marks inside the social row.
  const parts = await readFile(
    "src/features/profile/components/layout/blocks/block-parts.tsx",
    "utf8",
  );
  const networks = parts.slice(
    parts.indexOf("export function socialNetworks"),
    parts.indexOf("export function SocialIcons"),
  );
  assert.ok(networks.includes("FaYoutube"));
  assert.doesNotMatch(networks, /size=\{\d+\}/);
});
