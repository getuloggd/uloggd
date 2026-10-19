import assert from "node:assert/strict";
import test from "node:test";
import {
  TRIM_MAX_SPAN_MS,
  TRIM_MIN_SPAN_MS,
  filmstripTimes,
  formatClipTime,
  formatSpan,
  movePoster,
  moveTrimEdge,
  moveTrimWindow,
  openingTrim,
  posterForUpload,
  timelinePercent,
  timelineValue,
  trimKeyStep,
  trimmable,
} from "@/features/screenshots/components/clip-trim.ts";
import { clipTrim } from "@/features/media/clip-encoder/clip-plan.ts";

/**
 * The trim editor's rules: a clip opens on its first 30 s, the selection is
 * 1 to 59.9 s (the encoder's own cap), an edge dragged past either limit
 * carries the other along, and the poster stays inside.
 */

test("a clip opens on its first 30 seconds, the poster in the middle", () => {
  assert.deepEqual(openingTrim(95_000), {
    startMs: 0,
    endMs: 30_000,
    posterMs: 15_000,
  });
  assert.deepEqual(openingTrim(12_345.6), {
    startMs: 0,
    endMs: 12_345,
    posterMs: 6_173,
  });
  assert.equal(trimmable(999), false);
  assert.equal(trimmable(1_000), true);
});

test("the editor's longest selection is the one the encoder cuts", () => {
  assert.equal(TRIM_MAX_SPAN_MS, 59_900);
  assert.equal(TRIM_MIN_SPAN_MS, 1_000);
  const trim = moveTrimEdge(
    openingTrim(120_000),
    "end",
    90_000,
    120_000,
    false,
  );
  // What the editor shows is exactly what `encodeClip` will cut.
  const cut = clipTrim(120_000, trim.startMs, trim.endMs);
  assert.equal(cut.startMs, trim.startMs);
  assert.equal(cut.endMs, trim.endMs);
});

test("an edge dragged past 60 s carries the other edge along", () => {
  const start = openingTrim(120_000);
  const later = moveTrimEdge(start, "end", 90_000, 120_000, false);
  assert.deepEqual(later, {
    startMs: 30_100,
    endMs: 90_000,
    posterMs: 60_050,
  });
  const earlier = moveTrimEdge(later, "start", 10_000, 120_000, false);
  assert.equal(earlier.startMs, 10_000);
  assert.equal(earlier.endMs, 69_900);
});

test("an edge pushed into the other keeps a second between them", () => {
  const trim = openingTrim(40_000);
  const pushed = moveTrimEdge(trim, "start", 35_000, 40_000, false);
  assert.equal(pushed.startMs, 35_000);
  assert.equal(pushed.endMs, 36_000);
  // At the end of the video the start stops a second short of it.
  const stopped = moveTrimEdge(trim, "start", 45_000, 40_000, false);
  assert.equal(stopped.startMs, 39_000);
  assert.equal(stopped.endMs, 40_000);
  const end = moveTrimEdge(trim, "end", -50, 40_000, false);
  assert.equal(end.startMs, 0);
  assert.equal(end.endMs, 1_000);
});

test("a short video keeps its whole length and cannot be cut under a second", () => {
  const trim = openingTrim(3_000);
  assert.deepEqual(moveTrimEdge(trim, "end", 2_000, 3_000, false), {
    startMs: 0,
    endMs: 2_000,
    posterMs: 1_000,
  });
  const tight = moveTrimEdge(trim, "start", 2_500, 3_000, false);
  assert.equal(tight.startMs, 2_000);
  assert.equal(tight.endMs, 3_000);
});

test("the poster follows the middle until chosen, then stays inside", () => {
  const trim = openingTrim(60_000);
  const chosen = movePoster(trim, 4_000);
  assert.equal(chosen.posterMs, 4_000);
  const kept = moveTrimEdge(chosen, "end", 20_000, 60_000, true);
  assert.equal(kept.posterMs, 4_000);
  const clamped = moveTrimEdge(chosen, "start", 10_000, 60_000, true);
  assert.equal(clamped.posterMs, 10_000);
  const followed = moveTrimEdge(chosen, "start", 10_000, 60_000, false);
  assert.equal(followed.posterMs, 20_000);
  assert.equal(movePoster(trim, 45_000).posterMs, 30_000);
  assert.equal(movePoster(trim, -10).posterMs, 0);
});

test("the selection moves as a whole and stops at either end", () => {
  const trim = movePoster(openingTrim(50_000), 5_000);
  const moved = moveTrimWindow(trim, 12_000, 50_000, true);
  assert.deepEqual(moved, { startMs: 12_000, endMs: 42_000, posterMs: 17_000 });
  const end = moveTrimWindow(trim, 100_000, 50_000, true);
  assert.deepEqual(end, { startMs: 20_000, endMs: 50_000, posterMs: 25_000 });
  const back = moveTrimWindow(end, -100_000, 50_000, false);
  assert.deepEqual(back, { startMs: 0, endMs: 30_000, posterMs: 15_000 });
});

test("keys step by a tenth, a second with Shift, five with Page keys", () => {
  assert.equal(trimKeyStep("ArrowRight", false), 100);
  assert.equal(trimKeyStep("ArrowUp", false), 100);
  assert.equal(trimKeyStep("ArrowLeft", true), -1_000);
  assert.equal(trimKeyStep("ArrowDown", false), -100);
  assert.equal(trimKeyStep("PageUp", false), 5_000);
  assert.equal(trimKeyStep("PageDown", true), -5_000);
  assert.equal(trimKeyStep("Home", false), null);
  assert.equal(trimKeyStep("a", false), null);
});

test("the timeline maps times to places and back, clamped", () => {
  assert.equal(timelinePercent(15_000, 60_000), 25);
  assert.equal(timelinePercent(90_000, 60_000), 100);
  assert.equal(timelinePercent(10, 0), 0);
  assert.equal(timelineValue(0.5, 61_000), 30_500);
  assert.equal(timelineValue(-1, 61_000), 0);
  assert.equal(timelineValue(2, 61_000), 61_000);
});

test("times read in each language's numbers, to the tenth", () => {
  assert.equal(formatClipTime(5_240, "pt-BR"), "0:05,2");
  assert.equal(formatClipTime(5_240, "es"), "0:05,2");
  assert.equal(formatClipTime(5_240, "en"), "0:05.2");
  assert.equal(formatClipTime(65_000, "en"), "1:05.0");
  assert.equal(formatClipTime(3_723_400, "pt-BR"), "1:02:03,4");
  assert.equal(formatClipTime(-5, "en"), "0:00.0");
  assert.equal(formatSpan(30_000, "pt-BR"), "30,0 s");
  assert.equal(formatSpan(59_900, "en"), "59.9 s");
});

test("the filmstrip shows the middle of each of its cells", () => {
  assert.deepEqual(filmstripTimes(8_000, 4), [1_000, 3_000, 5_000, 7_000]);
  assert.deepEqual(filmstripTimes(0, 4), []);
  assert.deepEqual(filmstripTimes(1_000, 0), []);
});

test("a poster moved after compression moves on the clip without compressing again", () => {
  const encoded = { posterMs: 4_000, durationMs: 20_000 };
  // Asked at 14 s on the source, the clip cut at 10 s: 4 s on the clip.
  assert.equal(posterForUpload(encoded, 14_000, 14_000), 4_000);
  assert.equal(posterForUpload(encoded, 14_000, 19_500), 9_500);
  assert.equal(posterForUpload(encoded, 14_000, 2_000), 0);
  assert.equal(posterForUpload(encoded, 14_000, 60_000), 19_999);
});
