import assert from "node:assert/strict";
import test from "node:test";
import { edgeBand, edgeScrollDelta } from "@/shared/utils/edge-scroll";

/**
 * Dragging a game down a long list on a phone used to crawl: a fixed 150px
 * band, a quadratic ramp and a top speed only at the very edge. The page now
 * moves as soon as the pointer enters the band and speeds up with depth and
 * with time held there.
 */
const phone = { top: 64, bottom: 780 };
const frame = (y: number, heldMs = 0, elapsedMs = 16) =>
  edgeScrollDelta({ y, ...phone, heldMs, elapsedMs });

test("nothing moves away from the edges", () => {
  assert.equal(frame(400), 0);
});

test("the page moves as soon as the pointer enters a band", () => {
  // The band is 22% of the visible height: about 158px on this phone.
  assert.ok(frame(780 - 150) > 0, "just inside the bottom band");
  assert.ok(frame(64 + 150) < 0, "just inside the top band, upwards");
  // Already about 10px a frame there, where the old ramp gave 1.
  assert.ok(frame(780 - 150) >= 9);
});

test("deeper and longer held means faster", () => {
  const shallow = frame(780 - 140);
  const deep = frame(778);
  assert.ok(deep > shallow * 3, `${deep} vs ${shallow}`);
  assert.ok(frame(778, 900) > deep * 1.6, "holding accelerates");
});

test("the speed is per millisecond, not per frame", () => {
  // A 120Hz display moves half as far a frame and the same distance a second.
  const sixty = frame(770, 0, 16.7) * 60;
  const oneTwenty = frame(770, 0, 8.3) * 120;
  assert.ok(
    Math.abs(sixty - oneTwenty) / sixty < 0.12,
    `${sixty} ${oneTwenty}`,
  );
  // A stalled frame does not jump the page.
  assert.ok(frame(778, 0, 500) <= frame(778, 0, 34));
});

test("the bands are a share of the area, within limits", () => {
  assert.equal(edgeBand(0, 600), 132);
  assert.equal(edgeBand(0, 200), 96, "never shallower than 96px");
  assert.equal(edgeBand(0, 2000), 180, "never deeper than 180px");
});

test("the same arithmetic scrolls sideways", () => {
  // A canvas from x = 300 to x = 1300, passed as top and bottom.
  const sideways = (x: number) =>
    edgeScrollDelta({ y: x, top: 300, bottom: 1300, heldMs: 0, elapsedMs: 16 });
  assert.equal(sideways(800), 0);
  assert.ok(sideways(310) < 0, "near the left edge, to the left");
  assert.ok(sideways(1290) > 0, "near the right edge, to the right");
});
