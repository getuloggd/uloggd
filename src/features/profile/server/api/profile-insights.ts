import "server-only";
import type { PoolClient } from "pg";
import { getGameFactsByIds } from "@/integrations/igdb/igdb";
import type {
  ActivityDaysAnswer,
  TopGenresAnswer,
} from "@/features/profile/layout/block-data";

/**
 * The two readings behind the profile's charts: what somebody did on each of
 * their last days, and which genres the games they played belong to.
 *
 * Both are aggregates computed where the rows are, one statement each, and
 * both read as the caller, through the tables' own row-level policies, as
 * `/profiles/{username}/stats` does: a private session is not in a stranger's
 * map, and a library closed to the reader has no genres for them.
 */

/**
 * The zone a day is counted in. A session's day is the date its author gave
 * it (`played_on`); a review or a shot only has the moment it was written,
 * and that moment becomes a day in the site's own zone, the one its readers
 * live in, rather than in UTC, where an evening in Brazil is already
 * tomorrow.
 */
const DAY_ZONE = "America/Sao_Paulo";

/**
 * Activity per day over the last `days` days, today included: play sessions
 * on the day they were played (a session still running is not one yet),
 * reviews and shots on the day they were posted. Those are the three things
 * the profile's activity stream shows. A library row knows only when it last
 * changed, not each change, so a status change has no day to be counted on.
 * Only days with something in them are answered.
 */
export async function readActivityDays(
  client: PoolClient,
  profileId: string,
  days: number,
): Promise<ActivityDaysAnswer> {
  const { rows } = await client.query<{
    from_day: string;
    to_day: string;
    day: string | null;
    sessions: number;
    reviews: number;
    shots: number;
  }>(
    `with bounds as (
       select (now() at time zone '${DAY_ZONE}')::date as today
     ), span as (
       select today - ($2::int - 1) as first_day, today as last_day,
              ((today - ($2::int - 1))::timestamp at time zone '${DAY_ZONE}') as since
         from bounds
     ), happened as (
       select entry.played_on as day, 1 as sessions, 0 as reviews, 0 as shots
         from public.diary_entries entry, span
        where entry.profile_id = $1 and entry.open_since is null
          and entry.played_on between span.first_day and span.last_day
       union all
       select (review.created_at at time zone '${DAY_ZONE}')::date, 0, 1, 0
         from public.reviews review, span
        where review.profile_id = $1 and review.created_at >= span.since
       union all
       select (shot.created_at at time zone '${DAY_ZONE}')::date, 0, 0, 1
         from public.screenshots shot, span
        where shot.profile_id = $1 and shot.deleted_at is null
          and shot.created_at >= span.since
     ), counted as (
       select happened.day, sum(happened.sessions)::int as sessions,
              sum(happened.reviews)::int as reviews,
              sum(happened.shots)::int as shots
         from happened, span
        where happened.day between span.first_day and span.last_day
        group by happened.day
     )
     select to_char(span.first_day, 'YYYY-MM-DD') as from_day,
            to_char(span.last_day, 'YYYY-MM-DD') as to_day,
            to_char(counted.day, 'YYYY-MM-DD') as day,
            coalesce(counted.sessions, 0) as sessions,
            coalesce(counted.reviews, 0) as reviews,
            coalesce(counted.shots, 0) as shots
       from span left join counted on true
      order by counted.day nulls first`,
    [profileId, days],
  );
  return {
    from: rows[0].from_day,
    to: rows[0].to_day,
    days: rows.flatMap((row) =>
      row.day
        ? [
            {
              day: row.day,
              sessions: row.sessions,
              reviews: row.reviews,
              shots: row.shots,
            },
          ]
        : [],
    ),
  };
}

/**
 * How much of somebody's shelf the catalogue is asked about: the library's
 * games they played (a backlog or a wishlist is not playing, unless a
 * session says otherwise), most played first, at most this many, in one
 * catalogue read.
 */
const GENRE_SHELF = 500;

/**
 * The genres of the games somebody played, most games first and, between
 * equals, most minutes. A game counts once in each of its genres, so the
 * counts add up to more than the games; `games` is how many were counted,
 * which is what each share is out of. The catalogue's full genre list is
 * read (`getGameFactsByIds`), not a card's first two.
 */
export async function readTopGenres(
  client: PoolClient,
  profileId: string,
  limit: number,
): Promise<TopGenresAnswer> {
  const { rows } = await client.query<{ igdb_id: number; minutes: number }>(
    `select game.igdb_id,
            coalesce(sum(entry.minutes), 0)::int as minutes
       from public.user_games game
       left join public.diary_entries entry
         on entry.profile_id = game.profile_id
        and entry.igdb_id = game.igdb_id
        and entry.open_since is null
      where game.profile_id = $1
      group by game.igdb_id, game.status, game.playing
     having game.status not in ('BACKLOG', 'WISHLIST')
         or game.playing
         or coalesce(sum(entry.minutes), 0) > 0
      order by minutes desc, game.igdb_id
      limit ${GENRE_SHELF}`,
    [profileId],
  );
  if (!rows.length) return { genres: [], games: 0 };
  const facts = await getGameFactsByIds(rows.map((row) => row.igdb_id));
  const tally = new Map<string, { games: number; minutes: number }>();
  let games = 0;
  for (const row of rows) {
    const names = new Set(
      (facts.get(row.igdb_id)?.genres ?? [])
        .map((genre) => genre.name.trim())
        .filter(Boolean),
    );
    if (!names.size) continue;
    games += 1;
    for (const name of names) {
      const entry = tally.get(name) ?? { games: 0, minutes: 0 };
      entry.games += 1;
      entry.minutes += Math.max(0, row.minutes);
      tally.set(name, entry);
    }
  }
  const genres = [...tally]
    .map(([name, entry]) => ({ name, ...entry }))
    .sort(
      (a, b) =>
        b.games - a.games ||
        b.minutes - a.minutes ||
        a.name.localeCompare(b.name),
    )
    .slice(0, limit);
  return { genres, games };
}
