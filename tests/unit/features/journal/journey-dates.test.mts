import assert from "node:assert/strict";
import test from "node:test";
import { journeyStartFinish } from "@/features/journal/journey-dates";

const session = (start: string, marksStart = false, marksFinish = false) => ({
  start,
  marksStart,
  marksFinish,
});

/**
 * The diary summary read only the sessions' marks and the run page read only
 * the run's own dates, so one run showed two different starts.
 */
test("a date written on the run wins over the sessions' marks", () => {
  assert.deepEqual(
    journeyStartFinish({ startedOn: "2026-01-01", finishedOn: "2026-03-01" }, [
      session("2026-01-05", true),
      session("2026-02-10", false, true),
    ]),
    { started: "2026-01-01", finished: "2026-03-01" },
  );
});

test("without written dates, the marked sessions say it", () => {
  assert.deepEqual(
    journeyStartFinish({}, [
      session("2026-02-10", false, true),
      session("2026-01-03"),
      session("2026-01-05", true),
      session("2026-02-20", false, true),
    ]),
    { started: "2026-01-05", finished: "2026-02-20" },
  );
});

test("a start falls back to the first session; a finish is never guessed", () => {
  assert.deepEqual(
    journeyStartFinish({ startedOn: null, finishedOn: null }, [
      session("2026-04-09"),
      session("2026-04-02"),
    ]),
    { started: "2026-04-02", finished: null },
  );
  assert.deepEqual(journeyStartFinish({}, []), {
    started: null,
    finished: null,
  });
});
