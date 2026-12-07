import "server-only";
import type { PoolClient } from "pg";
import {
  missionStreakDetail,
  PROTECTION_MAX,
  type MissionDayRow,
  type StreakPurchases,
} from "@/features/missions/mission-streak";
import type { MineralKind } from "@/features/wallet/minerals";
import { isChallengeKind } from "@/features/missions/challenge-catalogue";
import { ApiFailure } from "@/server/api/route";
import type {
  ClaimedReward,
  MissionChallenge,
  MissionFollowingAnswer,
  MissionFollowingPerson,
  MissionHistoryAnswer,
  MissionHistoryDay,
  MissionRewards,
  MissionRewardWait,
  MissionsAnswer,
  MissionShopOffers,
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

/**
 * The caller's bought protections and repaired days, which the streak
 * counts (migration 0163). Owner-readable rows.
 */
async function purchases(
  client: PoolClient,
  profileId: string,
): Promise<StreakPurchases> {
  const [{ rows: protections }, { rows: repairs }] = await Promise.all([
    client.query<{ id: string; acquired_on: string; used_on: string | null }>(
      `select id::text as id, acquired_on::text as acquired_on, used_on::text as used_on
         from public.shop_protections
        where profile_id = $1`,
      [profileId],
    ),
    client.query<{ day: string }>(
      "select day::text as day from public.mission_repairs where profile_id = $1",
      [profileId],
    ),
  ]);
  return { protections, repairs: repairs.map((row) => row.day) };
}

/**
 * The reroll and the repair as the page offers them, from the shop's own
 * catalogue (`shop_catalogue`, which says why each cannot be bought) and
 * the repair offer (`my_mission_streak_extras`).
 */
async function shopOffers(client: PoolClient): Promise<{
  offers: MissionShopOffers;
  bought: { held: number; max: number; ready: boolean };
}> {
  const [{ rows: items }, { rows: extras }, { rows: holding }] =
    await Promise.all([
      client.query<{
        slug: string;
        mineral: MineralKind;
        price: number;
        reason: string | null;
        available_at: Date | null;
      }>(
        "select slug, mineral, price, reason, available_at from public.shop_catalogue()",
      ),
      client.query<{
        bought_held: number;
        bought_max: number | null;
        bought_ready: boolean;
        rerolled: boolean;
        repair_day: string | null;
        repair_restored: number | null;
        repair_until: Date | null;
        repair_reason: string | null;
        repair_available_at: Date | null;
      }>(
        `select bought_held, bought_max, bought_ready, rerolled,
              repair_day::text as repair_day, repair_restored, repair_until,
              repair_reason, repair_available_at
         from public.my_mission_streak_extras()`,
      ),
      client.query<{
        item: string;
        held: number;
        use_reason: string | null;
        use_available_at: Date | null;
      }>(
        "select item, held, use_reason, use_available_at from public.my_held_shop_items()",
      ),
    ]);
  const item = (slug: string) =>
    items.find((row) => row.slug === slug) ?? {
      mineral: "COPPER" as MineralKind,
      price: 1,
      reason: "unknown_item",
      available_at: null,
    };
  const reroll = item("mission-reroll");
  const repair = item("streak-repair");
  const extra = extras[0];
  const held = (slug: string) => holding.find((row) => row.item === slug);
  const heldReroll = held("mission-reroll");
  const heldRepair = held("streak-repair");
  const used = extra?.rerolled ?? false;
  return {
    offers: {
      reroll: {
        mineral: reroll.mineral,
        price: reroll.price,
        used,
        held: heldReroll?.held ?? 0,
        // One held is spent for free, so only its own rule applies. Bought
        // here it is spent at once: the shop's ceiling on what is held does
        // not stop it, the day's swap does.
        reason: heldReroll?.held
          ? heldReroll.use_reason
          : used
            ? "reroll_used"
            : reroll.reason === "hold_limit"
              ? null
              : reroll.reason,
      },
      repair: {
        mineral: repair.mineral,
        price: repair.price,
        held: heldRepair?.held ?? 0,
        day: extra?.repair_day ?? null,
        restored: extra?.repair_restored ?? null,
        until: extra?.repair_until?.toISOString() ?? null,
        reason: heldRepair?.held
          ? heldRepair.use_reason
          : extra
            ? extra.repair_reason
            : "no_break",
        available_at: heldRepair?.held
          ? (heldRepair.use_available_at?.toISOString() ?? null)
          : (extra?.repair_available_at?.toISOString() ?? null),
      },
    },
    bought: {
      held: extra?.bought_held ?? 0,
      max: extra?.bought_max ?? 1,
      ready: extra?.bought_ready ?? false,
    },
  };
}

/**
 * The weekly and monthly challenges running today, with the caller's place
 * in each and how many people joined and completed them. Read after the
 * settle, which writes down what the caller has completed. A kind this
 * build does not know is left out.
 */
async function challenges(client: PoolClient): Promise<MissionChallenge[]> {
  const { rows } = await client.query<{
    slug: string;
    period: "WEEK" | "MONTH";
    kind: string;
    goal: number;
    starts_on: string;
    ends_on: string;
    reward_draws: number;
    joined: boolean;
    progress: number;
    completed: boolean;
    people_joined: number | null;
    people_completed: number | null;
    genre: string | null;
  }>(
    `select ch.slug, ch.period, ch.kind, ch.goal,
            ch.starts_on::text as starts_on, ch.ends_on::text as ends_on,
            ch.reward_draws, ch.joined, ch.progress, ch.completed,
            n.joined as people_joined, n.completed as people_completed,
            c.params ->> 'genre' as genre
       from public.my_mission_challenges() ch
       join public.mission_challenges c on c.slug = ch.slug
       left join public.mission_challenge_counts() n on n.slug = ch.slug`,
  );
  return rows
    .filter(
      (row) => isChallengeKind(row.kind) && (row.kind !== "GENRE" || row.genre),
    )
    .map((row) => ({
      slug: row.slug,
      period: row.period,
      kind: row.kind,
      genre: row.genre,
      goal: row.goal,
      starts_on: row.starts_on,
      ends_on: row.ends_on,
      reward_draws: row.reward_draws,
      joined: row.joined,
      progress: row.progress,
      completed: row.completed,
      people: {
        joined: row.people_joined ?? 0,
        completed: row.people_completed ?? 0,
      },
    }));
}

/**
 * What the caller has reached and not been paid, and whether the mineral
 * rules let it be paid now. Nothing here pays: `claimMissionRewards` does.
 */
async function rewards(client: PoolClient): Promise<MissionRewards> {
  const [{ rows: owed }, { rows: waits }] = await Promise.all([
    client.query<{
      reward_key: string;
      source: "challenge" | "streak";
      challenge: string | null;
      period: "WEEK" | "MONTH" | null;
      mark: number | null;
      draws: number;
      paid: number;
    }>(
      `select r.reward_key, r.source, r.challenge, ch.period, r.mark, r.draws, r.paid
         from public.my_mission_rewards() r
         left join public.mission_challenges ch on ch.slug = r.challenge
        where r.paid < r.draws
        order by r.reward_key`,
    ),
    client.query<{
      reason: MissionRewardWait | null;
      available_at: Date | null;
    }>("select reason, available_at from public.mission_reward_wait()"),
  ]);
  const wait = waits[0];
  return {
    ready: owed.reduce((sum, row) => sum + row.draws - row.paid, 0),
    waiting: wait?.reason ?? null,
    available_at: wait?.available_at?.toISOString() ?? null,
    owed,
  };
}

export async function readMissions(
  client: PoolClient,
  profileId: string,
): Promise<MissionsAnswer> {
  const today = await settle(client);
  // The caller's own three: a mission swapped today in its place, counting
  // only what was done after the swap (migration 0163).
  const { rows: daily } = await client.query<{
    slug: string;
    position: number;
    goal: number;
    progress: number;
    rerolled: boolean;
  }>(
    `select slug, position, goal, progress, rerolled
       from public.my_mission_plan()`,
  );
  const missions = daily.map((row) => ({
    slug: row.slug,
    position: Number(row.position),
    goal: row.goal,
    progress: Number(row.progress),
    done: Number(row.progress) >= row.goal,
    rerolled: row.rerolled,
  }));
  const done = missions.filter((mission) => mission.done).length;
  const [rows, bought, shop] = await Promise.all([
    days(client, profileId),
    purchases(client, profileId),
    shopOffers(client),
  ]);
  const streak = missionStreakDetail(rows, today.day, bought);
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
      bought: shop.bought,
    },
    shop: shop.offers,
    challenges: await challenges(client),
    rewards: await rewards(client),
  };
}

/**
 * Pays what the caller has reached, in the caller's transaction, and
 * answers with the draws paid now: none when everything was paid already,
 * so asking again is harmless. While the mineral rules do not trust the
 * account yet it is refused with their reason, and what was reached waits.
 */
export async function claimMissionRewards(client: PoolClient) {
  const {
    rows: [wait],
  } = await client.query<{
    reason: MissionRewardWait | null;
    available_at: Date | null;
  }>("select reason, available_at from public.mission_reward_wait()");
  if (wait?.reason)
    throw new ApiFailure(
      "forbidden",
      wait.reason === "account_too_new"
        ? "Rewards are paid once the account is a week old."
        : wait.reason === "email_unverified"
          ? "Rewards are paid once the email is confirmed."
          : "A suspended account is not paid rewards.",
      {
        reason: wait.reason,
        ...(wait.available_at
          ? { available_at: wait.available_at.toISOString() }
          : {}),
      },
    );
  const { rows } = await client.query<ClaimedReward>(
    "select reward_key, draw, mineral from public.claim_mission_rewards()",
  );
  return rows;
}

/** Joins a challenge running today. Joining twice changes nothing. */
export async function joinMissionChallenge(client: PoolClient, slug: string) {
  await client.query("select public.join_mission_challenge($1)", [slug]);
}

/** Leaves a challenge not completed yet. Leaving one not joined changes nothing. */
export async function leaveMissionChallenge(client: PoolClient, slug: string) {
  await client.query("select public.leave_mission_challenge($1)", [slug]);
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
  const [rows, bought] = await Promise.all([
    days(client, profileId),
    purchases(client, profileId),
  ]);
  const streak = missionStreakDetail(rows, today.day, bought);
  const byDay = new Map<string, MissionHistoryDay>(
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
  streak.covered.forEach((day, index) => {
    if (day.startsWith(shown))
      byDay.set(day, {
        day,
        done: 0,
        complete: false,
        covered: true,
        covered_by: streak.coveredBy[index],
      });
  });
  return {
    month: shown,
    today: today.day,
    days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

/**
 * The caller and the people they follow, by mission streak and then by the
 * daily missions done this São Paulo week. The database decides who is in
 * it (blocks, suspension, a profile closed to the caller, the streak switch
 * off) and caps it at 20 rows and the caller's own.
 */
export async function readMissionFollowing(
  client: PoolClient,
): Promise<MissionFollowingAnswer> {
  const [
    {
      rows: [today],
    },
    { rows },
  ] = await Promise.all([
    client.query<{ day: string; starts_on: string; ends_on: string }>(
      `select d::text as day,
              date_trunc('week', d::timestamp)::date::text as starts_on,
              (date_trunc('week', d::timestamp)::date + 6)::text as ends_on
         from (select (now() at time zone 'America/Sao_Paulo')::date as d) t`,
    ),
    client.query<{
      place: number;
      username: string | null;
      display_name: string | null;
      avatar_url: string | null;
      avatar_frame: string | null;
      streak: number;
      week_done: number;
      viewer: boolean;
    }>(
      `select ranking.place, ranking.username, ranking.display_name,
              ranking.avatar_url, wearer.avatar_frame, ranking.streak,
              ranking.week_done, ranking.viewer
         from public.mission_following_ranking() ranking
         left join public.profiles wearer on wearer.username = ranking.username
        order by ranking.place, ranking.username`,
    ),
  ]);
  const people: MissionFollowingPerson[] = rows.flatMap((row) =>
    row.username
      ? [
          {
            place: row.place,
            username: row.username,
            display_name: row.display_name,
            avatar_url: row.avatar_url,
            avatar_frame: row.avatar_frame,
            streak: row.streak,
            week_done: row.week_done,
            you: row.viewer,
          },
        ]
      : [],
  );
  return {
    day: today.day,
    week: { starts_on: today.starts_on, ends_on: today.ends_on },
    people,
  };
}
