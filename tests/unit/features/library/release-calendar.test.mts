import assert from "node:assert/strict";
import test from "node:test";
import {
  isExactReleaseDay,
  releaseCalendar,
} from "@/features/library/release-calendar";
import {
  releaseCountdown,
  releaseMonthTitle,
} from "@/features/library/components/release-calendar-view";

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000;
const NOW = Date.parse("2026-12-06T15:00:00Z");

const game = (id: number, iso: string | null, name = `Game ${id}`) => ({
  id,
  name,
  slug: `game-${id}`,
  coverUrl: "",
  releaseTimestamp: iso ? day(iso) : null,
});

test("a year's or a quarter's placeholder is not a release day", () => {
  for (const iso of ["2027-03-31", "2027-06-30", "2027-09-30", "2027-12-31"])
    assert.equal(isExactReleaseDay(day(iso)), false, iso);
  for (const iso of ["2027-03-30", "2027-07-01", "2027-12-30", "2027-02-28"])
    assert.equal(isExactReleaseDay(day(iso)), true, iso);
  assert.equal(isExactReleaseDay(null), false);
  assert.equal(isExactReleaseDay(0), false);
});

test("the calendar is the months still to come, in order, then the undated", () => {
  const calendar = releaseCalendar(
    [
      game(1, "2027-02-14"),
      game(2, "2026-12-06"),
      game(3, "2026-12-20"),
      game(4, "2026-12-05"),
      game(5, null),
      game(6, "2027-12-31"),
      game(7, "2027-02-14", "Another"),
      game(8, "2025-12-31"),
    ],
    NOW,
  );
  assert.deepEqual(
    calendar.months.map((month) => [
      month.key,
      month.games.map((one) => one.id),
    ]),
    [
      ["2026-12", [2, 3]],
      ["2027-02", [7, 1]],
    ],
  );
  // Undated: a placeholder still ahead first, then no date at all; a
  // placeholder already behind is a game out, and is left off.
  assert.deepEqual(
    calendar.undated.map((one) => one.id),
    [6, 5],
  );
});

test("how soon reads as a day, and stops after a month", () => {
  assert.equal(releaseCountdown(day("2026-12-06"), NOW, "pt-BR"), "Hoje");
  assert.equal(releaseCountdown(day("2026-12-07"), NOW, "en"), "Tomorrow");
  assert.equal(releaseCountdown(day("2026-12-11"), NOW, "es"), "en 5 días");
  assert.equal(releaseCountdown(day("2027-02-14"), NOW, "pt-BR"), null);
});

test("a month's heading is capitalised in every language", () => {
  assert.equal(releaseMonthTitle("2027-03", "pt-BR"), "Março de 2027");
  assert.equal(releaseMonthTitle("2027-03", "en"), "March 2027");
  assert.equal(releaseMonthTitle("2027-03", "es"), "Marzo de 2027");
});
