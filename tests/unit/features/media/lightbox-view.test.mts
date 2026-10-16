import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  CLICK_ZOOM,
  FIT_VIEW,
  MAX_ZOOM,
  clampView,
  fittedSize,
  panBy,
  stepZoom,
  zoomAt,
  type LightboxBounds,
} from "@/features/media/lightbox-view";

/**
 * The viewer's zoom: a click lands where it was aimed, a drag stops at the
 * picture's edge, and + / - / 0 step about the middle. The old zoom scaled
 * the middle of the picture by 1.75 and could not move, so a corner of a
 * capture (a minimap, a menu) could never be looked at.
 */

// A 1600x900 stage holding a 16:9 picture edge to edge.
const wide: LightboxBounds = {
  width: 1600,
  height: 900,
  contentWidth: 1600,
  contentHeight: 900,
};

test("the picture is fitted the way object-contain draws it", () => {
  assert.deepEqual(
    fittedSize({ width: 1600, height: 900 }, { width: 1920, height: 1080 }),
    { width: 1600, height: 900 },
  );
  // A tall picture on a wide stage: as tall as the stage, narrower than it.
  assert.deepEqual(
    fittedSize({ width: 1600, height: 900 }, { width: 900, height: 1600 }),
    { width: 506.25, height: 900 },
  );
  // Not loaded yet: the stage stands in for it.
  assert.deepEqual(fittedSize({ width: 390, height: 600 }, null), {
    width: 390,
    height: 600,
  });
});

test("zooming keeps the point under the pointer where it was", () => {
  const corner = { x: 600, y: -300 };
  const view = zoomAt(FIT_VIEW, CLICK_ZOOM, corner, wide);
  assert.equal(view.scale, CLICK_ZOOM);
  // The picture's point under the pointer, before and after.
  const before = { x: corner.x, y: corner.y };
  const after = {
    x: (corner.x - view.x) / view.scale,
    y: (corner.y - view.y) / view.scale,
  };
  assert.ok(Math.abs(after.x - before.x) < 1e-9, `${after.x}`);
  assert.ok(Math.abs(after.y - before.y) < 1e-9, `${after.y}`);
  // The middle of the stage zooms straight in.
  assert.deepEqual(zoomAt(FIT_VIEW, 2, { x: 0, y: 0 }, wide), {
    scale: 2,
    x: 0,
    y: 0,
  });
});

test("an enlarged picture moves until its edge meets the stage, no further", () => {
  const view = zoomAt(FIT_VIEW, 2, { x: 0, y: 0 }, wide);
  // Twice the stage's size: 800px of picture past each side, 450 past the
  // top and the bottom.
  assert.deepEqual(panBy(view, 5000, -5000, wide), {
    scale: 2,
    x: 800,
    y: -450,
  });
  // A tall picture is narrower than the stage at 1.5x, so it does not move
  // sideways at all, only up and down.
  const tall: LightboxBounds = { ...wide, contentWidth: 506.25 };
  const zoomed = zoomAt(FIT_VIEW, 1.5, { x: 0, y: 0 }, tall);
  assert.equal(panBy(zoomed, 300, 0, tall).x, 0);
  assert.equal(panBy(zoomed, 0, 300, tall).y, 225);
});

test("the zoom stays between the whole picture and four times it", () => {
  assert.equal(zoomAt(FIT_VIEW, 40, { x: 0, y: 0 }, wide).scale, MAX_ZOOM);
  // Back to the whole picture is back to the middle, whatever was moved.
  assert.deepEqual(clampView({ scale: 0.4, x: 90, y: -30 }, wide), FIT_VIEW);
});

test("+ and - step about the middle and - lands back on the whole picture", () => {
  let view = FIT_VIEW;
  view = stepZoom(view, 1, wide);
  view = stepZoom(view, 1, wide);
  assert.equal(view.scale, 2.25);
  view = stepZoom(view, -1, wide);
  view = stepZoom(view, -1, wide);
  assert.deepEqual(view, FIT_VIEW);
  for (let index = 0; index < 10; index += 1) view = stepZoom(view, 1, wide);
  assert.equal(view.scale, MAX_ZOOM);
});

test("the viewer wires the keys, the pointer and the wheel to that maths", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/media/components/media-lightbox.tsx",
    ),
    "utf8",
  );
  for (const key of ['"+"', '"="', '"-"', '"0"', '"ArrowLeft"', '"ArrowRight"'])
    assert.ok(source.includes(`event.key === ${key}`), key);
  assert.match(source, /onPointerDown=\{pointerDown\}/);
  assert.match(
    source,
    /addEventListener\("wheel", wheel, \{ passive: false \}\)/,
  );
  // The hooks the browser specs find the stage and the caption by.
  assert.match(source, /"media-lightbox-stage /);
  assert.match(source, /data-zoomed=\{zoomed \|\| undefined\}/);
  assert.match(source, /"media-lightbox-caption /);
  // No stylesheet draws it any more.
  for (const sheet of [
    "src/features/search/styles/global-search.css",
    "src/features/lists/styles/editor-controls.css",
    "src/features/auth/styles/access.css",
  ])
    assert.doesNotMatch(
      await readFile(path.join(process.cwd(), sheet), "utf8"),
      /\.media-lightbox/,
      sheet,
    );
});
