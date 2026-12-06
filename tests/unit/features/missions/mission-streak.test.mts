import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  missionStreak,
  PROTECTION_EVERY,
  PROTECTION_MAX,
  type MissionDayRow,
} from "@/features/missions/mission-streak.ts";
import { untilText } from "@/features/missions/components/mission-reset.tsx";

/**
 * The mission streak is a pure function of a person's days and today, so
 * every replica gives the same number for the same history.
 */

const TODAY = "2026-12-06";

/** Days done, each n days before today. */
const ago = (...offsets: number[]): MissionDayRow[] =>
  offsets.map((n) => ({ day: addDays(TODAY, -n), done: 1, complete: false }));

const range = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, index) => from - index);

test("days are stepped on the calendar, across months, years and leap days", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(addDays("2026-03-08", 1), "2026-03-09");
});

test("no days is no streak", () => {
  assert.deepEqual(missionStreak([], TODAY), {
    current: 0,
    best: 0,
    protections: 0,
    today: false,
    covered: [],
  });
});

test("one mission today starts a streak, and yesterday's is still alive today", () => {
  assert.equal(missionStreak(ago(0), TODAY).current, 1);
  assert.equal(missionStreak(ago(0), TODAY).today, true);
  const alive = missionStreak(ago(1), TODAY);
  assert.equal(alive.current, 1);
  assert.equal(alive.today, false);
});

test("a day without a mission and without a protection breaks it", () => {
  const broken = missionStreak(ago(...range(5, 2)), TODAY);
  assert.equal(broken.current, 0);
  assert.equal(broken.best, 4);
  assert.equal(missionStreak(ago(...range(5, 2), 0), TODAY).current, 1);
});

test("seven days in a row earn a protection, which covers one missed day", () => {
  const earned = missionStreak(ago(...range(PROTECTION_EVERY, 1)), TODAY);
  assert.equal(earned.current, 7);
  assert.equal(earned.protections, 1);

  const covered = missionStreak(ago(...range(8, 2), 0), TODAY);
  assert.deepEqual(covered.covered, [addDays(TODAY, -1)]);
  assert.equal(covered.current, 8, "the covered day keeps it without adding");
  assert.equal(covered.protections, 0);

  const twoMissed = missionStreak(ago(...range(9, 3), 0), TODAY);
  assert.equal(twoMissed.current, 1, "one protection covers one day only");
});

test("protections are held two at most, and the run toward one restarts after a cover", () => {
  assert.equal(
    missionStreak(ago(...range(21, 1)), TODAY).protections,
    PROTECTION_MAX,
  );
  // 7 days, a covered miss, then 6 more: the 6 are not yet another 7.
  const restarted = missionStreak(ago(...range(14, 8), ...range(6, 1)), TODAY);
  assert.equal(restarted.covered.length, 1);
  assert.equal(restarted.protections, 0);
  assert.equal(restarted.current, 13);
  const again = missionStreak(ago(...range(15, 9), ...range(7, 1)), TODAY);
  assert.equal(again.protections, 1);
});

test("days with nothing done and days after today do not count", () => {
  const rows: MissionDayRow[] = [
    { day: addDays(TODAY, -1), done: 0, complete: false },
    { day: addDays(TODAY, 1), done: 3, complete: true },
  ];
  assert.equal(missionStreak(rows, TODAY).current, 0);
});

test("the same history gives the same streak, in any order", () => {
  const rows = ago(...range(12, 4), 2, 1, 0);
  assert.deepEqual(
    missionStreak(rows, TODAY),
    missionStreak([...rows].reverse(), TODAY),
  );
});

test("the time to the renewal reads in hours and minutes", () => {
  assert.equal(untilText((4 * 60 + 12) * 60_000), "4h 12min");
  assert.equal(untilText(2 * 3_600_000), "2h");
  assert.equal(untilText(59 * 60_000 + 1), "1h");
  assert.equal(untilText(10_000), "1 min");
});
