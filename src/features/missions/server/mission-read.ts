import "server-only";
import type { PoolClient } from "pg";
import {
  missionStreak,
  PROTECTION_MAX,
  type MissionDayRow,
} from "@/features/missions/mission-streak";
import type {
  MissionHistoryAnswer,
  MissionsAnswer,
} from "@/features/missions/mission-types";

/**
 * The caller's missions, read as the caller. `settle_my_missions` writes
 * the day's plan if nobody has yet and records again what today and
 * yesterday hold in the source rows (a trigger that failed quietly is
 * healed here), and answers today in São Paulo. The tables' own policies
 * keep every row the caller's.
 */
async function settle(client: PoolClient) {
  const {
    rows: [row],
  } = await client.query<{ day: string; resets_at: Date }>(
    `select d::text as day,
            ((d + 1)::timestamp at time zone 'America/Sao_Paulo') as resets_at
       from public.settle_my_missions() d`,
  );
  return row;
}

async function days(client: PoolClient, profileId: string) {
  const { rows } = await client.query<MissionDayRow>(
    `select day, done, complete
       from public.mission_days
      where profile_id = $1
      order by day`,
    [profileId],
  );
  return rows;
}

export async function readMissions(
  client: PoolClient,
  profileId: string,
): Promise<MissionsAnswer> {
  const today = await settle(client);
  const { rows: daily } = await client.query<{
    slug: string;
    position: string;
    goal: number;
    progress: string;
  }>(
    `select ord.slug, ord.position, m.goal,
            (select count(*)
               from public.mission_progress pr
              where pr.profile_id = $1 and pr.day = p.day and pr.slug = ord.slug
            ) as progress
       from public.mission_days_plan p
      cross join lateral unnest(p.slugs) with ordinality as ord(slug, position)
       join public.missions m on m.slug = ord.slug
      where p.day = $2
      order by ord.position`,
    [profileId, today.day],
  );
  const missions = daily.map((row) => {
    const progress = Number(row.progress);
    return {
      slug: row.slug,
      position: Number(row.position),
      goal: row.goal,
      progress,
      done: progress >= row.goal,
    };
  });
  const done = missions.filter((mission) => mission.done).length;
  const streak = missionStreak(await days(client, profileId), today.day);
  return {
    day: today.day,
    time_zone: "America/Sao_Paulo",
    resets_at: today.resets_at.toISOString(),
    daily: missions,
    done,
    complete: missions.length > 0 && done === missions.length,
    streak: {
      current: streak.current,
      best: streak.best,
      protections: streak.protections,
      protections_max: PROTECTION_MAX,
      today: streak.today,
    },
  };
}

/**
 * A month of the caller's days: how many missions each had and whether a
 * protection covered it. The protections are worked out over the whole
 * history, since one earned in an earlier month may cover a day in this one.
 * It does not settle: the Missões page reads it beside `readMissions`, and
 * one settle per page is enough.
 */
export async function readMissionHistory(
  client: PoolClient,
  profileId: string,
  month: string | null,
): Promise<MissionHistoryAnswer> {
  const {
    rows: [today],
  } = await client.query<{ day: string }>(
    "select (now() at time zone 'America/Sao_Paulo')::date::text as day",
  );
  const shown = month ?? today.day.slice(0, 7);
  const rows = await days(client, profileId);
  const streak = missionStreak(rows, today.day);
  const byDay = new Map(
    rows
      .filter((row) => row.day.startsWith(shown))
      .map((row) => [
        row.day,
        {
          day: row.day,
          done: row.done,
          complete: row.complete,
          covered: false,
        },
      ]),
  );
  for (const day of streak.covered)
    if (day.startsWith(shown))
      byDay.set(day, { day, done: 0, complete: false, covered: true });
  return {
    month: shown,
    today: today.day,
    days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}
