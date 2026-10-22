import assert from "node:assert/strict";
import test from "node:test";
import {
  firstSessionDay,
  isBeforeRelease,
  releaseDay,
  releaseFloor,
} from "@/features/journal/session-dates";

/**
 * A session is not dated before its game came out, with a day of grace for
 * the time zones east of UTC (`session-dates.ts`).
 */
const june15 = Date.UTC(2025, 5, 15) / 1000;

test("the release's day and the first day a session may have", () => {
  assert.equal(releaseDay(june15), "2025-06-15");
  assert.equal(firstSessionDay(june15), "2025-06-14");
  // A release given later in its day is still that day.
  assert.equal(firstSessionDay(june15 + 7 * 3600), "2025-06-14");
});

test("a day before the grace is refused, the grace and after are not", () => {
  assert.equal(isBeforeRelease("1975-03-01", june15), true);
  assert.equal(isBeforeRelease("2025-06-13", june15), true);
  assert.equal(isBeforeRelease("2025-06-14", june15), false);
  assert.equal(isBeforeRelease("2025-06-15", june15), false);
  assert.equal(isBeforeRelease("2026-01-01", june15), false);
});

test("a game whose release the catalogue does not give refuses nothing", () => {
  for (const unknown of [null, undefined, Number.NaN]) {
    assert.equal(releaseDay(unknown), null);
    assert.equal(firstSessionDay(unknown), null);
    assert.equal(isBeforeRelease("1975-03-01", unknown), false);
  }
});
