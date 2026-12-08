import type { ProfileYear } from "@/features/profile/profile-types";

type YearData = ProfileYear["data"];

/**
 * A year's headline numbers, as its recap page (`/u/<name>/year/<year>`) and
 * the home page's invitation to it count them, so the two cannot disagree.
 *
 * Every game the year played, from either side. Writing a session is one
 * way to record playing something and keeping a library is the other, and a
 * page that read only the first told somebody who uses the second that they
 * had done nothing all year. A library row counts only when the year played
 * it (`played`): adding to the wishlist or rating again moves a row too, and
 * used to count as a game played, even as the game of the year.
 *
 * A finish counts when a session marked it or the library's completion date
 * falls in the year: a row the year moved can carry a finish or a start from
 * another year, which is not something this year did (dates arrive as
 * YYYY-MM-DD).
 */
export function yearFigures(
  { sessions, library }: Pick<YearData, "sessions" | "library">,
  year: number,
) {
  const inYear = (date: string | null) => Boolean(date?.startsWith(`${year}-`));
  const playedIds = [
    ...new Set([
      ...sessions.map((session) => session.igdb_id),
      ...library.filter((row) => row.played).map((row) => row.igdb_id),
    ]),
  ];
  const finishedRows = library.filter((row) => inYear(row.completed_at));
  const finishedIds = new Set([
    ...sessions
      .filter((session) => session.marks_finish)
      .map((session) => session.igdb_id),
    ...finishedRows.map((row) => row.igdb_id),
  ]);
  const totalMinutes = sessions.reduce(
    (total, session) => total + (session.minutes ?? 0),
    0,
  );
  return { playedIds, finishedRows, finishedIds, totalMinutes, inYear };
}
