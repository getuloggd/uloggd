/**
 * The mission streak, worked out from a person's days on read.
 *
 * Nothing stores it: the database keeps one row per day with how many of
 * the day's missions were done (`public.mission_days`), and this is a pure
 * function of those rows and today, so every replica and every request
 * arrives at the same number. Days are São Paulo calendar days written as
 * YYYY-MM-DD, compared as strings and stepped in UTC, where no day is ever
 * 23 or 25 hours long.
 *
 * - A day counts when at least one of its missions was done.
 * - The streak is the run of counted days up to today, or up to yesterday
 *   while today can still be saved.
 * - Every 7 counted days in a row earn a protection, 2 held at most. A day
 *   missed while the streak is alive spends one and is covered: the streak
 *   goes on without growing, and the run toward the next protection starts
 *   over. With none left, the streak breaks.
 * - The shop adds two covers (migration 0163, docs/architecture/shop.md):
 *   a bought protection, which covers a missed day from the day it was
 *   bought on, after the earned ones; and a repair, bought for one missed
 *   day that broke the streak. A bought cover, of either kind, at most once
 *   per São Paulo week (Monday to Sunday). Both keep the streak without
 *   growing it and restart the run toward the next earned protection.
 *
 * `private.mission_streak_detail` is the same rule in SQL, and
 * `tests/db/shop.test.mts` holds the two to the same answers.
 */

export const PROTECTION_EVERY = 7;
export const PROTECTION_MAX = 2;

export type MissionDayRow = { day: string; done: number; complete: boolean };

/** A bought protection as the streak reads it. */
export type BoughtProtectionRow = {
  id: string;
  /** The São Paulo day it was bought on. */
  acquired_on: string;
  /** The missed day it covered, once recorded. */
  used_on: string | null;
};

/** What the shop added to a person's streak: bought protections and repairs. */
export type StreakPurchases = {
  protections: readonly BoughtProtectionRow[];
  /** Missed days restored with a repair. */
  repairs: readonly string[];
};

export type CoverSource = "earned" | "bought" | "repair";

export type MissionStreak = {
  /** Days in the streak, today included once it counts. */
  current: number;
  /** The longest the streak has ever been. */
  best: number;
  /** Protections held now. */
  protections: number;
  /** Whether today already counts. */
  today: boolean;
  /** The missed days a protection covered, oldest first. */
  covered: string[];
};

/** The calendar day n days after (or before) a YYYY-MM-DD day. */
export function addDays(day: string, n: number) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + n))
    .toISOString()
    .slice(0, 10);
}

export type MissionStreakDetail = MissionStreak & {
  /** What covered each day in `covered`, in the same order. */
  coveredBy: CoverSource[];
  /** Bought protections held and not spent. */
  boughtHeld: number;
  /** Whether a held bought protection would cover today if it ends with nothing done. */
  boughtReady: boolean;
  /** The bought protections spent, and the day each covered. */
  spent: { id: string; day: string }[];
  /** The latest missed day that broke the streak, and how long it was. */
  broke: { day: string; length: number } | null;
};

/** The Monday of the São Paulo week a day falls in. */
export function weekOf(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  const weekday =
    (new Date(Date.UTC(year, month - 1, date)).getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
}

const NO_PURCHASES: StreakPurchases = { protections: [], repairs: [] };

export function missionStreakDetail(
  rows: readonly MissionDayRow[],
  today: string,
  purchases: StreakPurchases = NO_PURCHASES,
): MissionStreakDetail {
  const counted = new Set(
    rows
      .filter((row) => row.done > 0 && row.day <= today)
      .map((row) => row.day),
  );
  const repaired = new Set(purchases.repairs.filter((day) => day < today));
  const bought = purchases.protections
    .filter((row) => row.acquired_on <= today)
    .slice()
    .sort((a, b) =>
      a.acquired_on === b.acquired_on
        ? a.id < b.id
          ? -1
          : a.id > b.id
            ? 1
            : 0
        : a.acquired_on < b.acquired_on
          ? -1
          : 1,
    )
    .map((row) => ({ ...row, left: true }));
  const answer: MissionStreakDetail = {
    current: 0,
    best: 0,
    protections: 0,
    today: counted.has(today),
    covered: [],
    coveredBy: [],
    boughtHeld: 0,
    boughtReady: false,
    spent: [],
    broke: null,
  };
  let boughtWeek: string | null = null;
  if (counted.size > 0) {
    let run = 0;
    for (
      let day = [...counted].sort()[0];
      day <= today;
      day = addDays(day, 1)
    ) {
      if (counted.has(day)) {
        answer.current += 1;
        run += 1;
        answer.best = Math.max(answer.best, answer.current);
        if (run % PROTECTION_EVERY === 0)
          answer.protections = Math.min(PROTECTION_MAX, answer.protections + 1);
      } else if (day === today) {
        // Today is still open: it neither counts nor breaks anything yet.
      } else if (answer.current > 0 && answer.protections > 0) {
        answer.protections -= 1;
        answer.covered.push(day);
        answer.coveredBy.push("earned");
        run = 0;
      } else if (answer.current > 0 && repaired.has(day)) {
        answer.covered.push(day);
        answer.coveredBy.push("repair");
        boughtWeek = weekOf(day);
        run = 0;
      } else {
        const usable =
          answer.current > 0 && boughtWeek !== weekOf(day)
            ? (bought.find(
                (row) =>
                  row.left && row.acquired_on <= day && row.used_on === day,
              ) ??
              bought.find(
                (row) =>
                  row.left && row.acquired_on <= day && row.used_on === null,
              ))
            : undefined;
        if (usable) {
          usable.left = false;
          answer.covered.push(day);
          answer.coveredBy.push("bought");
          answer.spent.push({ id: usable.id, day });
          boughtWeek = weekOf(day);
          run = 0;
        } else {
          if (answer.current > 0)
            answer.broke = { day, length: answer.current };
          answer.current = 0;
          run = 0;
        }
      }
    }
  }
  answer.boughtHeld = bought.filter(
    (row) => row.left && row.used_on === null,
  ).length;
  answer.boughtReady = answer.boughtHeld > 0 && boughtWeek !== weekOf(today);
  return answer;
}

export function missionStreak(
  rows: readonly MissionDayRow[],
  today: string,
  purchases: StreakPurchases = NO_PURCHASES,
): MissionStreak {
  const { current, best, protections, covered } = missionStreakDetail(
    rows,
    today,
    purchases,
  );
  return {
    current,
    best,
    protections,
    today: rows.some((row) => row.done > 0 && row.day === today),
    covered,
  };
}
