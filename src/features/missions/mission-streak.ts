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
 */

export const PROTECTION_EVERY = 7;
export const PROTECTION_MAX = 2;

export type MissionDayRow = { day: string; done: number; complete: boolean };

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

export function missionStreak(
  rows: readonly MissionDayRow[],
  today: string,
): MissionStreak {
  const counted = new Set(
    rows
      .filter((row) => row.done > 0 && row.day <= today)
      .map((row) => row.day),
  );
  const answer: MissionStreak = {
    current: 0,
    best: 0,
    protections: 0,
    today: counted.has(today),
    covered: [],
  };
  if (counted.size === 0) return answer;
  let run = 0;
  for (let day = [...counted].sort()[0]; day <= today; day = addDays(day, 1)) {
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
      run = 0;
    } else {
      answer.current = 0;
      run = 0;
    }
  }
  return answer;
}
