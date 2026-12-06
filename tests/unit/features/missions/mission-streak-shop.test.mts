import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  missionStreak,
  missionStreakDetail,
  weekOf,
  type MissionDayRow,
} from "@/features/missions/mission-streak.ts";

/**
 * The streak with what the shop adds (migration 0163): bought protections,
 * repairs, and one bought cover a São Paulo week. 2026-11-18 is a
 * Wednesday; tests/db/shop.test.mts holds the database to these answers.
 */

const TODAY = "2026-11-18";
const done = (...days: string[]): MissionDayRow[] =>
  days.map((day) => ({ day, done: 1, complete: false }));
const span = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => addDays(from, index));
const bought = (acquired_on: string, id = acquired_on) => ({
  id,
  acquired_on,
  used_on: null,
});

test("weeks start on Monday", () => {
  assert.equal(weekOf("2026-11-18"), "2026-11-16");
  assert.equal(weekOf("2026-11-16"), "2026-11-16");
  assert.equal(weekOf("2026-11-15"), "2026-11-09");
});

test("without purchases the answer is the one it always was", () => {
  const rows = done(...span("2026-11-09", 7), "2026-11-17");
  const plain = missionStreak(rows, TODAY);
  assert.deepEqual(plain, {
    current: 8,
    best: 8,
    protections: 0,
    today: false,
    covered: ["2026-11-16"],
  });
});

test("earned protections go first, then a bought one", () => {
  const rows = done(...span("2026-11-09", 7), "2026-11-17");
  const answer = missionStreakDetail(rows, TODAY, {
    protections: [bought("2026-11-01")],
    repairs: [],
  });
  assert.deepEqual(answer.coveredBy, ["earned"]);
  assert.equal(answer.boughtHeld, 1);
  assert.equal(answer.boughtReady, true);
});

test("one bought cover a week", () => {
  const rows = done(...span("2026-11-09", 5), "2026-11-16", "2026-11-17");
  const answer = missionStreakDetail(rows, TODAY, {
    protections: [bought("2026-11-01", "a"), bought("2026-11-01", "b")],
    repairs: [],
  });
  assert.deepEqual(answer.covered, ["2026-11-14"]);
  assert.deepEqual(answer.broke, { day: "2026-11-15", length: 5 });
  assert.equal(answer.current, 2);
  assert.deepEqual(answer.spent, [{ id: "a", day: "2026-11-14" }]);
});

test("a bought protection covers nothing before the day it was bought", () => {
  const rows = done(...span("2026-11-12", 4), "2026-11-17");
  const answer = missionStreakDetail(rows, TODAY, {
    protections: [bought("2026-11-17")],
    repairs: [],
  });
  assert.deepEqual(answer.broke, { day: "2026-11-16", length: 4 });
  assert.equal(answer.current, 1);
  assert.equal(answer.boughtHeld, 1);
});

test("a repair covers its day without growing the streak", () => {
  const rows = done(...span("2026-11-12", 4), "2026-11-17");
  const answer = missionStreakDetail(rows, TODAY, {
    protections: [],
    repairs: ["2026-11-16"],
  });
  assert.equal(answer.current, 5);
  assert.deepEqual(answer.coveredBy, ["repair"]);
  assert.equal(answer.broke, null);
});

test("a repair takes the week's bought cover", () => {
  const week = done(
    ...span("2026-11-10", 3),
    "2026-11-14",
    "2026-11-16",
    "2026-11-17",
  );
  const answer = missionStreakDetail(week, TODAY, {
    protections: [bought("2026-11-01")],
    repairs: ["2026-11-13"],
  });
  assert.deepEqual(answer.covered, ["2026-11-13"]);
  assert.equal(answer.broke?.day, "2026-11-15");
  assert.equal(answer.boughtHeld, 1);
});

test("a recorded use covers only its own day", () => {
  const rows = done(...span("2026-11-09", 5), "2026-11-15", "2026-11-17");
  const answer = missionStreakDetail(rows, TODAY, {
    protections: [
      { id: "p", acquired_on: "2026-11-01", used_on: "2026-11-14" },
    ],
    repairs: [],
  });
  assert.deepEqual(answer.covered, ["2026-11-14"]);
  assert.equal(answer.broke?.day, "2026-11-16");
  assert.equal(answer.boughtHeld, 0);
});
