/**
 * The wishlist's release calendar: which games are still to come, by month,
 * and which have no day yet.
 *
 * IGDB keeps one first_release_date per game and the catalogue does not
 * store how precise it is. A game announced for "2027" or "Q2 2027" is given
 * the last day of that year or quarter, so a date on 31 March, 30 June,
 * 30 September or 31 December is read as a placeholder: listed under "Sem
 * data" and never announced as out. A real release on one of those days
 * waits there with the undated ones, which costs less than telling people a
 * game came out when it did not.
 */

const DAY = 86_400;

/** Whether a release timestamp (seconds, UTC midnight) names a real day. */
export function isExactReleaseDay(timestamp: number | null | undefined) {
  if (!timestamp || !Number.isFinite(timestamp)) return false;
  const date = new Date(timestamp * 1000);
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const quarterEnd =
    (month === 2 && day === 31) ||
    (month === 5 && day === 30) ||
    (month === 8 && day === 30) ||
    (month === 11 && day === 31);
  return !quarterEnd;
}

export type CalendarGame = {
  id: number;
  name: string;
  slug: string;
  coverUrl: string;
  releaseTimestamp: number | null;
};

export type ReleaseMonth<T extends CalendarGame> = {
  /** "2027-03": the month's key, UTC. */
  key: string;
  games: T[];
};

export type ReleaseCalendar<T extends CalendarGame> = {
  months: ReleaseMonth<T>[];
  undated: T[];
};

/**
 * Groups wishlisted games into the months still to come (today included,
 * UTC), each in release order, then the games with no real day. A game
 * already out is left off: the calendar is about what is coming.
 */
export function releaseCalendar<T extends CalendarGame>(
  games: T[],
  nowMs = Date.now(),
): ReleaseCalendar<T> {
  const today = Math.floor(nowMs / 1000 / DAY) * DAY;
  const dated = games
    .filter(
      (game) =>
        isExactReleaseDay(game.releaseTimestamp) &&
        (game.releaseTimestamp ?? 0) >= today,
    )
    .sort(
      (a, b) =>
        (a.releaseTimestamp ?? 0) - (b.releaseTimestamp ?? 0) ||
        a.name.localeCompare(b.name),
    );
  const months: ReleaseMonth<T>[] = [];
  for (const game of dated) {
    const key = new Date((game.releaseTimestamp ?? 0) * 1000)
      .toISOString()
      .slice(0, 7);
    const last = months.at(-1);
    if (last?.key === key) last.games.push(game);
    else months.push({ key, games: [game] });
  }
  const undated = games
    .filter(
      (game) =>
        !isExactReleaseDay(game.releaseTimestamp) &&
        (!game.releaseTimestamp || game.releaseTimestamp >= today),
    )
    .sort(
      (a, b) =>
        (a.releaseTimestamp ?? Infinity) - (b.releaseTimestamp ?? Infinity) ||
        a.name.localeCompare(b.name),
    );
  return { months, undated };
}
