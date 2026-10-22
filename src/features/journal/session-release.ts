import { ApiError } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate, calendarDateFromSeconds } from "@/shared/utils/dates";
import {
  firstSessionDay,
  releaseFloor,
} from "@/features/journal/session-dates";

/**
 * What the interface does with the rule that a session is not dated before
 * its game came out (`session-dates.ts`): where its date controls stop, how
 * the API's refusal is told, and what a game not out yet says instead of the
 * controls that could only be refused.
 *
 * The API is the one that refuses, with `reason: "before_release"` and the
 * release's own day in `release_date`; the controls only keep the reader from
 * asking for what would be refused.
 */

/** The release day the API named when it refused a date, or null. */
export function beforeReleaseDay(error: unknown) {
  if (!(error instanceof ApiError) || error.extra.reason !== "before_release")
    return null;
  const day = error.extra.release_date;
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? day
    : null;
}

/** The refusal in words, the release written as the game page writes it. */
export function beforeReleaseMessage(lang: UiLang, day: string) {
  const date = calendarDate(day, lang, "long");
  return tri(
    lang,
    `A sessão não pode ser de antes do lançamento do jogo, em ${date}.`,
    `A session cannot be dated before the game came out, on ${date}.`,
    `La sesión no puede ser de antes del lanzamiento del juego, el ${date}.`,
  );
}

/** A refused write's message: the release's when that was the reason. */
export function sessionFailureMessage(
  error: unknown,
  lang: UiLang,
  fallback: string,
) {
  const day = beforeReleaseDay(error);
  return day ? beforeReleaseMessage(lang, day) : fallback;
}

/** Today as the API dates and checks a session: the UTC day. */
export function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Whether no session of the game can be dated yet: its first allowed day is
 * after today. Today is the UTC day the API checks, not the reader's own:
 * in Tokyo early on the day before a release the reader's day already
 * allows it while the API still refuses the timer. A game out for days or
 * not out for days reads the same on the server and in the browser, so the
 * page does not change when it wakes.
 */
export function notOutYet(
  releaseTimestamp: number | null | undefined,
  today = utcToday(),
) {
  const first = firstSessionDay(releaseTimestamp);
  return first !== null && first > today;
}

/**
 * What a game not out yet shows where "Jogando agora" would be: a control
 * that cannot be pressed, named for when the game comes out (`label`, the
 * date short, so it keeps the row's height beside the other actions), and
 * why it cannot be pressed (`note`, its description and its tooltip). It was
 * one sentence with the date in full, three lines tall in a cell of the row
 * (2026-10-22). A catalogue date that is only a month or a year
 * (`releaseFloor`) is named as that, never as the period's last day.
 */
export function notOutYetNotice(lang: UiLang, releaseTimestamp: number) {
  const floor = releaseFloor(releaseTimestamp);
  if (!floor) return null;
  const note = tri(
    lang,
    "As sessões abrem no lançamento.",
    "Sessions open at release.",
    "Las sesiones se abren en el lanzamiento.",
  );
  if (floor.exact) {
    const date = calendarDateFromSeconds(releaseTimestamp, lang, "short");
    return {
      label: tri(lang, `Sai em ${date}`, `Out on ${date}`, `Sale el ${date}`),
      note,
    };
  }
  const when =
    floor.named === "month"
      ? calendarDate(floor.day, lang, "monthYearShort")
      : floor.day.slice(0, 4);
  return {
    label: tri(lang, `Sai em ${when}`, `Out in ${when}`, `Sale en ${when}`),
    note,
  };
}

/**
 * The earliest day a session's date field accepts. A session already dated
 * before the first allowed day keeps its own date as the floor, so a form
 * that validates natively still saves it unchanged (the API only checks a
 * date that changes).
 */
export function sessionDateMin(
  stored: string | null | undefined,
  firstDay: string | null,
) {
  if (!firstDay) return undefined;
  return stored && stored < firstDay ? stored : firstDay;
}

/**
 * The earliest end date: the later of the start and the floor above, applied
 * to the stored end.
 */
export function sessionEndMin(
  start: string,
  storedEnd: string | null | undefined,
  firstDay: string | null,
) {
  const floor = sessionDateMin(storedEnd, firstDay);
  if (!floor) return start || undefined;
  return start && start > floor ? start : floor;
}
