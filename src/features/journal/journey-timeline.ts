import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarFormatter } from "@/shared/utils/dates";

/**
 * A journey's page, worked out before it is drawn: its sessions grouped by
 * month and by day, the pauses between them, the index of the months it was
 * played in, and the span it covers.
 *
 * A plain module, so the page, its placeholder and the unit tests read the
 * same rules. Every day here is a calendar day (`2021-03-05`) that belongs to
 * nobody's clock, read and formatted in UTC, as `dates.ts` decides.
 */

/** How many sessions one page of a journey holds, as its API pages them. */
export const JOURNEY_PAGE_SIZE = 40;

/** A day the journey was played, and the day it ran to when it spans several. */
type Played = { played_on: string; ended_on: string | null };

/** What the page shows of a session's likes and replies. */
export type JourneyReaction = {
  like_count: number;
  liked_by_viewer: boolean;
  comment_count: number;
};

/**
 * A shot or a clip a session claims through a SHOT event: its small picture
 * (the clip's poster for a clip), its marks, and a clip's length and video.
 *
 * `video_url` is absolute, as `image_url` and `thumbnail_url` are in the
 * answer, and only on a clip; the card plays it muted as a preview on hover
 * (2026-10-22). Optional because a replica on the build before it answers a
 * clip without one, and the card then shows the poster alone.
 */
export type JourneyMoment = {
  public_id: string;
  image_url: string;
  thumbnail_url: string | null;
  contains_spoilers: boolean;
  sensitive: boolean;
  kind?: ScreenshotKind;
  duration_ms?: number;
  video_url?: string;
};

/**
 * What the sessions answer adds for its page of sessions, each keyed by the
 * session's id as `images` is. Optional because a replica on the build before
 * them answers without, and the page then leaves them out rather than
 * drawing a like count of zero for a session that has likes.
 *
 * `moments` carries the first twelve of each session's (2026-10-20) and
 * `moment_counts` how many the reader may see in all, the same picture
 * claimed twice counted once.
 */
export type JourneySessionExtras = {
  reactions?: Record<string, JourneyReaction>;
  moments?: Record<string, JourneyMoment[]>;
  moment_counts?: Record<string, number>;
};

/**
 * How many moments a session has in all: the answer's count, or the ones
 * it carried where it has none (an answer from before the count), and
 * never fewer than it carried.
 */
export function sessionMomentTotal(
  moments: readonly unknown[],
  count: number | undefined,
) {
  return Math.max(moments.length, count ?? 0);
}

function dayNumber(day: string) {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

/** The midday of a calendar day, so no zone can move it to the day before. */
export function calendarDay(day: string) {
  return new Date(`${day}T12:00:00Z`);
}

/** The last day a session covers. */
function lastDay(session: Played) {
  return session.ended_on && session.ended_on > session.played_on
    ? session.ended_on
    : session.played_on;
}

/**
 * Distinct calendar days a set of entries touches.
 *
 * Summing each entry's span would double-count now that a day can hold several
 * entries: three sessions logged on one afternoon are one day played, not
 * three. Ranges still contribute every day they cover.
 */
export function distinctPlayedDays(entries: readonly Played[]) {
  const days = new Set<number>();
  for (const entry of entries) {
    const start = dayNumber(entry.played_on);
    if (!Number.isFinite(start)) continue;
    // Guard against a malformed range standing in for an unbounded loop.
    const span = Math.min(Math.max(0, dayNumber(lastDay(entry)) - start), 3650);
    for (let offset = 0; offset <= span; offset += 1) days.add(start + offset);
  }
  return days.size;
}

/**
 * The days the sessions really cover, first to last. The run's own dates
 * (the ones written in its dialog) are said beside its state, as what was
 * declared; this is what was logged, so the two can disagree and both be
 * read for what they are.
 */
export function journeySpan(
  sessions: readonly Played[],
): { from: string; to: string } | null {
  let from: string | null = null;
  let to: string | null = null;
  for (const session of sessions) {
    if (!from || session.played_on < from) from = session.played_on;
    const end = lastDay(session);
    if (!to || end > to) to = end;
  }
  return from && to ? { from, to } : null;
}

const whole = (text: string) => text.replace(/ /g, " ");

/**
 * The span, short enough for one tile: a day on its own, a stretch inside
 * one year with the year said once, and a run over several years by its
 * months (`mar. de 1975 – set. de 2026`), since a day at each end of a span
 * of years is detail the timeline under it already gives. Each date's spaces
 * are no-break spaces, so where the tile is narrower than the span it wraps
 * after the dash and never inside a date.
 */
export function journeyPeriodLabel(
  span: { from: string; to: string },
  lang: UiLang,
) {
  const start = calendarDay(span.from);
  const end = calendarDay(span.to);
  const short = calendarFormatter(lang, "short");
  if (span.from === span.to) return whole(short.format(start));
  if (span.from.slice(0, 4) === span.to.slice(0, 4))
    return `${whole(calendarFormatter(lang, "dayMonth").format(start))} – ${whole(short.format(end))}`;
  const months = calendarFormatter(lang, "monthYearShort");
  return `${whole(months.format(start))} – ${whole(months.format(end))}`;
}

/** A pause between two days of play, in the unit it is best told in. */
export type JourneyGap = {
  unit: "day" | "week" | "month" | "year";
  count: number;
};

/**
 * The pause before a day, when it is long enough to say: a week or more
 * between the last day played and the next. Shorter pauses are the ordinary
 * rhythm of a run and are not marked.
 */
export function journeyGap(after: string, next: string): JourneyGap | null {
  const days = dayNumber(next) - dayNumber(after);
  if (!Number.isFinite(days) || days < 7) return null;
  if (days < 14) return { unit: "day", count: days };
  if (days < 30) return { unit: "week", count: Math.floor(days / 7) };
  const months = Math.round(days / 30.4375);
  if (months < 12) return { unit: "month", count: Math.max(1, months) };
  return { unit: "year", count: Math.max(1, Math.round(days / 365.25)) };
}

export function journeyGapLabel(gap: JourneyGap, lang: UiLang) {
  const n = gap.count;
  switch (gap.unit) {
    case "day":
      return tri(
        lang,
        `${n} dias depois`,
        `${n} days later`,
        `${n} días después`,
      );
    case "week":
      return n === 1
        ? tri(lang, "1 semana depois", "1 week later", "1 semana después")
        : tri(
            lang,
            `${n} semanas depois`,
            `${n} weeks later`,
            `${n} semanas después`,
          );
    case "month":
      return n === 1
        ? tri(lang, "1 mês depois", "1 month later", "1 mes después")
        : tri(
            lang,
            `${n} meses depois`,
            `${n} months later`,
            `${n} meses después`,
          );
    case "year":
      return n === 1
        ? tri(lang, "1 ano depois", "1 year later", "1 año después")
        : tri(
            lang,
            `${n} anos depois`,
            `${n} years later`,
            `${n} años después`,
          );
  }
}

/** One day of play: its sessions in the page's order, and the pause before it. */
export type JourneyDay<T> = {
  day: string;
  sessions: T[];
  gap: JourneyGap | null;
};

/** One month of play, keyed `YYYY-MM`, as the index names it. */
export type JourneyMonth<T> = {
  key: string;
  year: number;
  month: number;
  days: JourneyDay<T>[];
};

/**
 * A page of sessions as the timeline draws it: by month, then by day, so a
 * month or a day is said once however many sessions it holds (forty rows of
 * "05 de mar." read as one session repeated). `before` is the session just
 * ahead of this page, so a pause across the page boundary is still told.
 */
export function groupJourney<T extends Played>(
  sessions: readonly T[],
  before: Played | null = null,
): JourneyMonth<T>[] {
  const months: JourneyMonth<T>[] = [];
  let reached = before ? lastDay(before) : null;
  for (const session of sessions) {
    const key = session.played_on.slice(0, 7);
    let month = months.at(-1);
    if (!month || month.key !== key) {
      month = {
        key,
        year: Number(key.slice(0, 4)),
        month: Number(key.slice(5, 7)),
        days: [],
      };
      months.push(month);
    }
    let day = month.days.at(-1);
    if (!day || day.day !== session.played_on) {
      day = {
        day: session.played_on,
        sessions: [],
        gap: reached ? journeyGap(reached, session.played_on) : null,
      };
      month.days.push(day);
    }
    day.sessions.push(session);
    const end = lastDay(session);
    if (!reached || end > reached) reached = end;
  }
  return months;
}

/**
 * Days with nothing to read in them, folded into one row when there are
 * three or more side by side in a month: a stretch painted on the
 * calendar in one drag is a month of days with a date and nothing else,
 * and drawn one card a day it was a page of "Sem anotações". A pause long
 * enough to be told ends a stretch, so it is still said where it falls.
 * `consecutive` is whether the days follow one another on the calendar.
 */
export type JourneyMonthItem<T> =
  | { kind: "day"; day: JourneyDay<T> }
  | { kind: "stretch"; days: JourneyDay<T>[]; consecutive: boolean };

export const QUIET_STRETCH = 3;

export function foldQuietDays<T extends Played>(
  days: readonly JourneyDay<T>[],
  quiet: (session: T) => boolean,
): JourneyMonthItem<T>[] {
  const items: JourneyMonthItem<T>[] = [];
  let run: JourneyDay<T>[] = [];
  const flush = () => {
    if (run.length >= QUIET_STRETCH) {
      const consecutive = run.every(
        (day, position) =>
          position === 0 ||
          dayNumber(day.day) - dayNumber(run[position - 1].day) === 1,
      );
      items.push({ kind: "stretch", days: run, consecutive });
    } else for (const day of run) items.push({ kind: "day", day });
    run = [];
  };
  for (const day of days) {
    const still = day.sessions.every(quiet);
    if (still && (run.length === 0 || !day.gap)) {
      run.push(day);
      continue;
    }
    flush();
    if (still) run.push(day);
    else items.push({ kind: "day", day });
  }
  flush();
  return items;
}

/** `31 dias seguidos sem anotações`, the folded stretch's own words. */
export function quietStretchLabel(
  count: number,
  consecutive: boolean,
  lang: UiLang,
) {
  return consecutive
    ? tri(
        lang,
        `${count} dias seguidos sem anotações`,
        `${count} days in a row with no notes`,
        `${count} días seguidos sin notas`,
      )
    : tri(
        lang,
        `${count} dias sem anotações`,
        `${count} days with no notes`,
        `${count} días sin notas`,
      );
}

export type JourneyIndexMonth = {
  key: string;
  year: number;
  month: number;
  count: number;
  minutes: number;
  /** The page of the journey the month's first session is on. */
  page: number;
};

export type JourneyIndexYear = {
  year: number;
  count: number;
  minutes: number;
  months: JourneyIndexMonth[];
};

/**
 * The months the journey was played in, by year, with how many sessions and
 * how long each holds, from the whole journey's summary (which is ordered by
 * day, as the pages are, so a month's first session lands on the page its
 * position says).
 */
export function journeyIndex(
  summary: readonly { played_on: string; minutes: number | null }[],
  pageSize = JOURNEY_PAGE_SIZE,
): JourneyIndexYear[] {
  const years: JourneyIndexYear[] = [];
  summary.forEach((session, position) => {
    const key = session.played_on.slice(0, 7);
    const yearNumber = Number(key.slice(0, 4));
    let year = years.at(-1);
    if (!year || year.year !== yearNumber) {
      year = { year: yearNumber, count: 0, minutes: 0, months: [] };
      years.push(year);
    }
    let month = year.months.at(-1);
    if (!month || month.key !== key) {
      month = {
        key,
        year: yearNumber,
        month: Number(key.slice(5, 7)),
        count: 0,
        minutes: 0,
        page: Math.floor(position / pageSize) + 1,
      };
      year.months.push(month);
    }
    const minutes = session.minutes ?? 0;
    month.count += 1;
    month.minutes += minutes;
    year.count += 1;
    year.minutes += minutes;
  });
  return years;
}

/** `março de 2021`, a month's heading in the timeline. */
export function journeyMonthLabel(
  month: { year: number; month: number },
  lang: UiLang,
) {
  return calendarFormatter(lang, "monthYear").format(
    new Date(Date.UTC(month.year, month.month - 1, 15)),
  );
}

/** `mar.`, a month in the index, whose year is the row's. */
export function journeyMonthShort(
  month: { year: number; month: number },
  lang: UiLang,
) {
  return calendarFormatter(lang, "month").format(
    new Date(Date.UTC(month.year, month.month - 1, 15)),
  );
}

/** `16 sessões`, said the same way wherever the page counts them. */
export function sessionCountLabel(count: number, lang: UiLang) {
  const n = count.toLocaleString(lang);
  return count === 1
    ? tri(lang, "1 sessão", "1 session", "1 sesión")
    : tri(lang, `${n} sessões`, `${n} sessions`, `${n} sesiones`);
}
