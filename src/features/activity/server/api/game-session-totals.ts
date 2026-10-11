import type { PoolClient } from "pg";

/**
 * How much somebody (or everybody the reader may see) played one game: the
 * sessions, their minutes, and the calendar days they fell on.
 *
 * `days` is how many calendar days had a session, each counted once. It used
 * to add up every session's own span, so two sessions on one evening were two
 * days and a weekend session overlapping another was counted twice. The spans
 * are merged instead (`range_agg` joins ranges that overlap or touch) and the
 * merged lengths summed, which stays cheap however long a span is.
 *
 * The live session still open is not a session yet: it has no minutes and may
 * still be thrown away, so it is left out of all three totals, as the awards'
 * played years leave it out (`private.award_played_ids`).
 *
 * Read as the caller, so the totals are of the sessions the caller may see.
 * Kept apart from the route so `tests/db` runs this very statement.
 */
export const GAME_SESSION_TOTALS = `with logged as (
    select minutes,
           daterange(played_on, coalesce(ended_on, played_on), '[]') as span
      from public.diary_entries
     where igdb_id = $1 and open_since is null
       and ($2::uuid is null or profile_id = $2)
       and ($3::uuid[] is null or profile_id = any($3))
  )
  select count(*)::int as sessions,
         coalesce(sum(minutes), 0)::bigint as minutes,
         coalesce((select sum(upper(merged) - lower(merged))
                     from unnest((select range_agg(span) from logged)) merged),
                  0)::int as days
    from logged`;

export async function readGameSessionTotals(
  client: PoolClient,
  gameId: number,
  profileId: string | null,
  profileIds: string[] | null,
) {
  const { rows } = await client.query<{
    sessions: number;
    minutes: string;
    days: number;
  }>(GAME_SESSION_TOTALS, [gameId, profileId, profileIds]);
  return {
    sessions: rows[0]?.sessions ?? 0,
    minutes: Number(rows[0]?.minutes ?? 0),
    days: rows[0]?.days ?? 0,
  };
}
