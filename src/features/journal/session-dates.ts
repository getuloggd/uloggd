/**
 * How early a session of a game may be dated: not before the game came out.
 *
 * The owner decided on 2026-10-21 that a session dated before its game's
 * release is refused (one was dated 1975). The release is the catalogue's
 * `first_release_date` (`Game.releaseTimestamp`, seconds), which the
 * product database does not hold, so the API checks it and the interface
 * stops its date controls there.
 *
 * The first allowed day is the day before the earliest the release can be
 * (`releaseFloor`). A release reaches the east of the world first and the
 * play timer dates a session by UTC: a session played on release morning in
 * Tokyo is still the UTC day before. Without a release date (the catalogue
 * does not know the game, or cannot be read) nothing is refused.
 */
const DAY = 86_400;

const isoDay = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * The earliest the game can have come out, and whether the catalogue's date
 * is a day at all. IGDB writes a date it knows only to the month, quarter or
 * year as midnight UTC on the period's last day ("2026" is 2026-12-31), and
 * the catalogue keeps no precision. So a midnight on a month's last day is
 * read as the most its period could mean: from the year's start on 31
 * December, the quarter's on 31 March, 30 June and 30 September, the
 * month's on any other. A release that really fell on such a day only gets
 * the rule from that period's start; a game out in March that the catalogue
 * knows only as "2026" is never refused.
 */
export function releaseFloor(releaseTimestamp: number | null | undefined) {
  if (releaseTimestamp == null || !Number.isFinite(releaseTimestamp))
    return null;
  const date = new Date(releaseTimestamp * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const midnight = releaseTimestamp % DAY === 0;
  const lastOfMonth =
    new Date(Date.UTC(year, month, date.getUTCDate() + 1)).getUTCDate() === 1;
  if (!midnight || !lastOfMonth)
    return { day: isoDay(releaseTimestamp), exact: true as const };
  const from =
    month === 11
      ? 0
      : month === 2 || month === 5 || month === 8
        ? month - 2
        : month;
  return {
    day: isoDay(Date.UTC(year, from, 1) / 1000),
    exact: false as const,
    // What a message can name: the year, or the month.
    named: (from === month ? "month" : "year") as "year" | "month",
  };
}

/** The release's day as the messages name it: the floor's, `YYYY-MM-DD`. */
export function releaseDay(releaseTimestamp: number | null | undefined) {
  return releaseFloor(releaseTimestamp)?.day ?? null;
}

/** The first day, `YYYY-MM-DD`, a session of the game may be dated. */
export function firstSessionDay(releaseTimestamp: number | null | undefined) {
  const floor = releaseFloor(releaseTimestamp);
  if (!floor) return null;
  return isoDay(Date.parse(`${floor.day}T00:00:00Z`) / 1000 - DAY);
}

/** Whether a session's day, `YYYY-MM-DD`, comes before the game was out. */
export function isBeforeRelease(
  day: string,
  releaseTimestamp: number | null | undefined,
) {
  const first = firstSessionDay(releaseTimestamp);
  return first !== null && day < first;
}
