/**
 * The library rows a year moved, and which of them are a game played in it.
 *
 * A row is listed for the year it moved in, whichever way it moved: finished,
 * started, added, or a status changed by hand. That is the source that makes
 * a year page work for somebody who logs games without ever writing a
 * session about one.
 *
 * Moving is not playing, though. Adding a game to the wishlist or the
 * backlog, rating it again or changing its cover touches the row, and every
 * one of those was counted as a game played that year, which could make a
 * wishlisted game the game of the year. `played` says which rows are a game
 * played in it:
 *
 * - finished in the year (`completed_at`, stamped the first time it is), or
 *   started in it;
 * - added that year already in a played state (PLAYING, COMPLETED, DROPPED,
 *   ON_HOLD, or the playing flag), the way an import or a quick "I played
 *   this" adds one;
 * - still marked as being played and last changed that year: a game being
 *   played now was being played when it was last touched.
 *
 * Played rows sort first, so the cap never drops one for a wishlist entry.
 *
 * Parameters: $1 the profile, $2/$3 the year's first instant and the next
 * year's, $4/$5 the same as dates. Kept apart from the route so `tests/db`
 * runs this very statement.
 */
export const YEAR_LIBRARY = `select igdb_id, status, quick_rating, liked, started_at, completed_at,
         added, played
    from (
      select igdb_id, status, quick_rating, liked, started_at, completed_at,
             updated_at,
             (created_at >= $2::timestamptz and created_at < $3::timestamptz) as added,
             -- A date that is not there makes its comparison null rather than
             -- false, and a null would sort first under "desc".
             coalesce(
               (completed_at >= $4::date and completed_at < $5::date)
               or (started_at >= $4::date and started_at < $5::date)
               or (created_at >= $2::timestamptz and created_at < $3::timestamptz
                   and (playing or status in ('PLAYING', 'COMPLETED', 'DROPPED', 'ON_HOLD')))
               or (updated_at >= $2::timestamptz and updated_at < $3::timestamptz
                   and (playing or status = 'PLAYING')),
               false
             ) as played
        from public.user_games
       where profile_id = $1
         and (
           (completed_at >= $4::date and completed_at < $5::date)
           or (started_at >= $4::date and started_at < $5::date)
           or (created_at >= $2::timestamptz and created_at < $3::timestamptz)
           or (updated_at >= $2::timestamptz and updated_at < $3::timestamptz)
         )
    ) moved
   order by played desc, coalesce(completed_at, started_at, updated_at::date) desc
   limit 1200`;

/** The five parameters, in order, for a calendar year. */
export function yearLibraryParameters(profileId: string, year: number) {
  return [
    profileId,
    `${year}-01-01T00:00:00Z`,
    `${year + 1}-01-01T00:00:00Z`,
    `${year}-01-01`,
    `${year + 1}-01-01`,
  ];
}
