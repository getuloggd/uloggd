import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  addDays,
  missionStreakDetail,
  type MissionDayRow,
} from "../../src/features/missions/mission-streak.ts";
import {
  DATABASE_URL,
  hasDatabase,
  makeProfile,
  withRollback,
  type Tx,
} from "./harness.mts";

/**
 * The shop (migration 0163, docs/architecture/shop.md): what a purchase
 * costs and in which mineral, who may buy, the ceilings, gifts, and the
 * mission streak with bought protections, repairs and rerolls, held to the
 * TypeScript rule and to everything that reads the streak (the profile, the
 * ranking, the marks and their badges, the risk notice).
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const MONTH_AGO = () => new Date(Date.now() - 30 * 86_400_000).toISOString();

type Refusal = { code: string | null; message: string | null };

async function refusal(tx: Tx, sql: string, values: unknown[] = []) {
  await tx.query("savepoint refused");
  try {
    await tx.query(sql, values);
    await tx.query("release savepoint refused");
    return { code: null, message: null } as Refusal;
  } catch (error) {
    await tx.query("rollback to savepoint refused");
    const failure = error as Record<string, string | undefined>;
    return { code: failure.code ?? null, message: failure.message ?? null };
  }
}

let draw = 5000;
async function give(tx: Tx, id: string, mineral: string, count: number) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.mineral_grants (profile_id, level, mineral)
     select $1, $3 + i, $2::public."MineralKind" from generate_series(1, $4) as i`,
    [id, mineral, draw, count],
  );
  draw += count + 1;
}

/** An account the mineral rules trust, holding what it is given. */
async function buyer(
  tx: Tx,
  name: string,
  minerals: Record<string, number> = {},
) {
  const id = await makeProfile(tx, { username: name, created_at: MONTH_AGO() });
  for (const [mineral, count] of Object.entries(minerals))
    await give(tx, id, mineral, count);
  return id;
}

async function balance(tx: Tx, id: string, mineral: string) {
  await tx.query("reset role");
  const [row] = await tx.query<{ amount: string }>(
    "select amount::text from public.profile_minerals($1) where mineral = $2",
    [id, mineral],
  );
  return Number(row.amount);
}

const BUY = "select * from public.buy_shop_item($1, $2, $3, $4)";

async function buy(
  tx: Tx,
  as: string,
  item: string,
  options: { gift?: string; key?: string; position?: number } = {},
) {
  await tx.become("authenticated", as);
  const [row] = await tx.query<{ purchase_id: string; replayed: boolean }>(
    BUY,
    [item, options.gift ?? null, options.key ?? null, options.position ?? null],
  );
  await tx.query("reset role");
  return row;
}

async function refused(
  tx: Tx,
  as: string,
  item: string,
  options: { gift?: string; key?: string; position?: number } = {},
) {
  await tx.become("authenticated", as);
  const result = await refusal(tx, BUY, [
    item,
    options.gift ?? null,
    options.key ?? null,
    options.position ?? null,
  ]);
  await tx.query("reset role");
  return result;
}

async function today(tx: Tx) {
  await tx.query("reset role");
  const [row] = await tx.query<{ day: string }>(
    "select private.mission_day(now())::text as day",
  );
  return row.day;
}

/** Days with a mission done, given as São Paulo dates. */
async function days(tx: Tx, id: string, list: string[]) {
  await tx.query("reset role");
  for (const day of list)
    await tx.query(
      "insert into public.mission_days (profile_id, day, done, complete) values ($1, $2::date, 1, false) on conflict do nothing",
      [id, day],
    );
}

const span = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => addDays(from, index));

async function detail(tx: Tx, id: string, day: string) {
  await tx.query("reset role");
  const [row] = await tx.query<{
    streak: number;
    best: number;
    protections: number;
    bought_held: number;
    bought_ready: boolean;
    covered: string[];
    covered_by: string[];
    broke_on: string | null;
    broke_length: number | null;
  }>(
    `select streak, best, protections, bought_held, bought_ready,
            covered::text[] as covered, covered_by,
            broke_on::text as broke_on, broke_length
       from private.mission_streak_detail($1, $2::date)`,
    [id, day],
  );
  return row;
}

async function protection(
  tx: Tx,
  id: string,
  acquired: string,
  used: string | null = null,
) {
  await tx.query("reset role");
  const [row] = await tx.query<{ id: string }>(
    "insert into public.shop_protections (profile_id, acquired_on, used_on) values ($1, $2::date, $3::date) returning id",
    [id, acquired, used],
  );
  return row.id;
}

// ---------------------------------------------------------------------------
// Buying.
// ---------------------------------------------------------------------------

test(
  "a purchase spends its price in its own mineral, once per key",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopprice", { COPPER: 5, GOLD: 1 });
      const key = randomUUID();
      const first = await buy(tx, me, "streak-protection", { key });
      assert.equal(first.replayed, false);
      assert.equal(await balance(tx, me, "COPPER"), 3);
      assert.equal(await balance(tx, me, "GOLD"), 1, "gold untouched");

      const again = await buy(tx, me, "streak-protection", { key });
      assert.deepEqual(again, {
        purchase_id: first.purchase_id,
        replayed: true,
      });
      assert.equal(await balance(tx, me, "COPPER"), 3, "a replay pays nothing");

      const reused = await refused(tx, me, "mission-reroll", {
        key,
        position: 1,
      });
      assert.deepEqual(reused, {
        code: "55006",
        message: "request_key_reused",
      });
      const badKey = await refused(tx, me, "streak-protection", { key: "x" });
      assert.equal(badKey.message, "invalid_request_key");
      const unknown = await refused(tx, me, "golden-frame");
      assert.deepEqual(unknown, { code: "22023", message: "unknown_item" });
    }),
);

test(
  "the balance is checked per mineral, and a short one buys nothing",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopshort", { COPPER: 9 });
      const short = await refused(tx, me, "streak-repair");
      // Nothing to repair is said before the balance.
      assert.equal(short.message, "no_break");
      const poor = await buyer(tx, "shoppoor", { COPPER: 1 });
      const one = await refused(tx, poor, "streak-protection");
      assert.deepEqual(one, { code: "22023", message: "insufficient_balance" });
      assert.equal(await balance(tx, poor, "COPPER"), 1);
      await tx.query("reset role");
      const rows = await tx.query(
        "select 1 from public.shop_purchases where buyer_id = $1",
        [poor],
      );
      assert.equal(rows.length, 0);
    }),
);

test("only accounts the mineral rules trust may buy", { skip }, () =>
  withRollback(async (tx) => {
    const fresh = await makeProfile(tx, { username: "shopfresh" });
    await give(tx, fresh, "COPPER", 3);
    assert.equal(
      (await refused(tx, fresh, "streak-protection")).message,
      "account_too_new",
    );
    const unverified = await buyer(tx, "shopunverified", { COPPER: 3 });
    await tx.query(
      `update uloggd_auth."user" set email_verified = false where id = $1`,
      [unverified],
    );
    assert.equal(
      (await refused(tx, unverified, "streak-protection")).message,
      "email_unverified",
    );
    const banned = await buyer(tx, "shopbanned", { COPPER: 3 });
    await tx.query(
      "insert into public.profile_moderation_state (profile_id, banned_until, reason) values ($1, null, 'test suspension')",
      [banned],
    );
    assert.equal(
      (await refused(tx, banned, "streak-protection")).message,
      "account_suspended",
    );
    await tx.become("anon");
    const anon = await refusal(tx, BUY, [
      "streak-protection",
      null,
      null,
      null,
    ]);
    assert.equal(anon.code, "42501");
    await tx.query("reset role");

    await tx.become("authenticated", fresh);
    const [card] = await tx.query<{ reason: string }>(
      "select reason from public.shop_catalogue() where slug = 'streak-protection'",
    );
    assert.equal(card.reason, "account_too_new", "the catalogue says why");
    await tx.become("anon");
    const anonymous = await tx.query<{ reason: string }>(
      "select reason from public.shop_catalogue()",
    );
    assert.ok(anonymous.length >= 3);
    assert.ok(
      anonymous.every((row) => row.reason === "authentication_required"),
    );
    await tx.query("reset role");
  }),
);

test("one bought protection held at a time", { skip }, () =>
  withRollback(async (tx) => {
    const me = await buyer(tx, "shophold", { COPPER: 6 });
    await buy(tx, me, "streak-protection");
    const second = await refused(tx, me, "streak-protection");
    assert.deepEqual(second, { code: "55006", message: "hold_limit" });
    assert.equal(await balance(tx, me, "COPPER"), 4);
    await tx.become("authenticated", me);
    const [card] = await tx.query<{ held: number; reason: string }>(
      "select held, reason from public.shop_catalogue() where slug = 'streak-protection'",
    );
    assert.deepEqual(card, { held: 1, reason: "hold_limit" });
    await tx.query("reset role");
  }),
);

test("REPEATABLE READ callers are refused", { skip }, async () => {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read");
    await client.query("set local role uloggd_authenticated");
    await client.query(
      "select set_config('uloggd.profile_id', gen_random_uuid()::text, true)",
    );
    await assert.rejects(
      client.query(BUY, ["streak-protection", null, null, null]),
      (error: { message: string }) => error.message === "purchase_isolation",
    );
  } finally {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
});

// ---------------------------------------------------------------------------
// Gifts.
// ---------------------------------------------------------------------------

async function mutual(tx: Tx, a: string, b: string) {
  await tx.query("reset role");
  await tx.query(
    "insert into public.follows (follower_id, following_id) values ($1, $2), ($2, $1) on conflict do nothing",
    [a, b],
  );
}

test(
  "a gift goes to a mutual, within their ceiling, and is told",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopgiver", { COPPER: 10 });
      const friend = await buyer(tx, "shopfriend");
      const fan = await buyer(tx, "shopfan");
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [me, fan],
      );
      assert.deepEqual(
        await refused(tx, me, "streak-protection", { gift: fan }),
        {
          code: "42501",
          message: "not_mutual",
        },
      );
      assert.equal(
        (await refused(tx, me, "streak-protection", { gift: me })).message,
        "cannot_gift_self",
      );
      await mutual(tx, me, friend);
      // A swap given is held by the friend (0165), so it has no place
      // among anybody's missions.
      assert.equal(
        (await refused(tx, me, "mission-reroll", { gift: friend, position: 1 }))
          .message,
        "invalid_position",
      );
      const gift = await buy(tx, me, "streak-protection", { gift: friend });
      assert.equal(await balance(tx, me, "COPPER"), 8, "the giver pays");
      const held = await detail(tx, friend, await today(tx));
      assert.equal(held.bought_held, 1);
      const [notice] = await tx.query<{ actor_id: string; target_id: string }>(
        "select actor_id, target_id from public.notifications where recipient_id = $1 and kind = 'shop_gift'",
        [friend],
      );
      assert.deepEqual(notice, { actor_id: me, target_id: gift.purchase_id });
      assert.deepEqual(
        await refused(tx, me, "streak-protection", { gift: friend }),
        { code: "55006", message: "recipient_hold_limit" },
      );
      // The recipient's own purchase meets the same ceiling.
      await give(tx, friend, "COPPER", 2);
      assert.equal(
        (await refused(tx, friend, "streak-protection")).message,
        "hold_limit",
      );
      await tx.become("authenticated", friend);
      const [mine] = await tx.query<{ gifted_by_username: string }>(
        "select gifted_by_username from public.my_shop_protections()",
      );
      assert.equal(mine.gifted_by_username, "shopgiver");
      await tx.query("reset role");
    }),
);

test("a gift respects blocks either way and a daily ceiling", { skip }, () =>
  withRollback(async (tx) => {
    const me = await buyer(tx, "shopblocker", { COPPER: 20 });
    const blocked = await buyer(tx, "shopblocked");
    const blocking = await buyer(tx, "shopblocking");
    await mutual(tx, me, blocked);
    await mutual(tx, me, blocking);
    await tx.query(
      "insert into public.blocks (blocker_id, blocked_id) values ($1, $2), ($3, $1)",
      [me, blocked, blocking],
    );
    assert.equal(
      (await refused(tx, me, "streak-protection", { gift: blocked })).message,
      "blocked",
    );
    assert.equal(
      (await refused(tx, me, "streak-protection", { gift: blocking })).message,
      "blocked",
    );
    const friends = [];
    for (let n = 0; n < 4; n++) {
      const friend = await buyer(tx, `shopmany${n}`);
      await mutual(tx, me, friend);
      friends.push(friend);
    }
    for (const friend of friends.slice(0, 3))
      await buy(tx, me, "streak-protection", { gift: friend });
    assert.deepEqual(
      await refused(tx, me, "streak-protection", { gift: friends[3] }),
      { code: "53400", message: "gift_limit" },
    );
  }),
);

// ---------------------------------------------------------------------------
// The streak with bought covers. Fixed dates: the rule takes today as an
// argument. 2026-11-18 is a Wednesday.
// ---------------------------------------------------------------------------

const WED = "2026-11-18";

test("earned protections are spent before a bought one", { skip }, () =>
  withRollback(async (tx) => {
    const me = await buyer(tx, "shoporder");
    // Seven days to 2026-11-15 (Sunday) earn one; the 16th is missed.
    await days(tx, me, [...span("2026-11-09", 7), "2026-11-17"]);
    await protection(tx, me, "2026-11-01");
    const answer = await detail(tx, me, WED);
    assert.deepEqual(answer.covered, ["2026-11-16"]);
    assert.deepEqual(answer.covered_by, ["earned"]);
    assert.equal(answer.bought_held, 1, "the bought one is still held");
    assert.equal(answer.streak, 8);
  }),
);

test(
  "a bought protection covers a day once the earned are gone, once a week",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopweek");
      // 2026-11-09 to 13 done, 14 (Sat) and 15 (Sun) missed, 16 and 17 done.
      await days(tx, me, [
        ...span("2026-11-09", 5),
        "2026-11-16",
        "2026-11-17",
      ]);
      await protection(tx, me, "2026-11-01");
      await protection(tx, me, "2026-11-01");
      const sameWeek = await detail(tx, me, WED);
      assert.deepEqual(sameWeek.covered, ["2026-11-14"]);
      assert.equal(
        sameWeek.broke_on,
        "2026-11-15",
        "the second in one week breaks",
      );
      assert.equal(sameWeek.streak, 2);

      const other = await buyer(tx, "shopweeks");
      // 15 (Sun) and 16 (Mon) are in two weeks: both are covered.
      await days(tx, other, [...span("2026-11-10", 5), "2026-11-17"]);
      await protection(tx, other, "2026-11-01");
      await protection(tx, other, "2026-11-01");
      const twoWeeks = await detail(tx, other, WED);
      assert.deepEqual(twoWeeks.covered, ["2026-11-15", "2026-11-16"]);
      assert.deepEqual(twoWeeks.covered_by, ["bought", "bought"]);
      assert.equal(twoWeeks.streak, 6);
      assert.equal(twoWeeks.bought_held, 0);
    }),
);

test(
  "a bought protection covers only days from its purchase on",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shoplate");
      await days(tx, me, [...span("2026-11-12", 4), "2026-11-17"]);
      // Bought on the 17th, after the 16th had already broken the streak.
      await protection(tx, me, "2026-11-17");
      const answer = await detail(tx, me, WED);
      assert.equal(answer.broke_on, "2026-11-16");
      assert.equal(answer.streak, 1);
      assert.equal(answer.bought_held, 1);
      assert.equal(answer.bought_ready, true, "it would cover today");
    }),
);

test(
  "a recorded use is honoured, so recording changes no answer",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shoprecord");
      const day = await today(tx);
      await days(tx, me, [
        ...span(addDays(day, -10), 5),
        ...span(addDays(day, -4), 5),
      ]);
      const id = await protection(tx, me, addDays(day, -20));
      const before = await detail(tx, me, day);
      assert.deepEqual(before.covered, [addDays(day, -5)]);
      await tx.query("select private.record_shop_protection_uses($1)", [me]);
      const [row] = await tx.query<{ used_on: string }>(
        "select used_on::text as used_on from public.shop_protections where id = $1",
        [id],
      );
      assert.equal(row.used_on, addDays(day, -5));
      assert.deepEqual(await detail(tx, me, day), before);
    }),
);

test(
  "the database counts bought covers exactly as the build does",
  { skip },
  () =>
    withRollback(async (tx) => {
      const today = "2026-11-25";
      type Case = {
        offsets: number[];
        bought?: [number, number | null][];
        repairs?: number[];
      };
      const cases: Case[] = [
        { offsets: [10, 9, 8, 7, 5, 4, 3, 2, 1], bought: [[20, null]] },
        {
          offsets: [10, 9, 8, 7, 5, 4, 2, 1],
          bought: [
            [20, null],
            [20, null],
          ],
        },
        { offsets: [12, 11, 10, 9, 7, 6, 5, 4, 3, 1, 0], bought: [[8, null]] },
        { offsets: [9, 8, 7, 6, 4, 3, 2, 1], repairs: [5] },
        {
          offsets: [9, 8, 7, 6, 4, 3, 2, 1],
          repairs: [5],
          bought: [[30, null]],
        },
        { offsets: [9, 8, 7, 6, 4, 3, 1], repairs: [5], bought: [[30, null]] },
        {
          offsets: [16, 15, 14, 13, 12, 11, 10, 8, 7, 6, 5, 3, 2, 1],
          bought: [[30, 9]],
        },
        {
          offsets: [16, 15, 14, 13, 12, 11, 10, 8, 7, 6, 5, 3, 2, 1],
          bought: [[30, 4]],
        },
        { offsets: [3, 2, 1], bought: [[0, null]] },
        { offsets: [], bought: [[2, null]] },
      ];
      for (const sample of cases) {
        const me = await makeProfile(tx);
        const rows: MissionDayRow[] = sample.offsets.map((n) => ({
          day: addDays(today, -n),
          done: 1,
          complete: false,
        }));
        await days(
          tx,
          me,
          rows.map((row) => row.day),
        );
        const protections = [];
        for (const [acquired, used] of sample.bought ?? []) {
          const id = await protection(
            tx,
            me,
            addDays(today, -acquired),
            used === null ? null : addDays(today, -used),
          );
          protections.push({
            id,
            acquired_on: addDays(today, -acquired),
            used_on: used === null ? null : addDays(today, -used),
          });
        }
        const repairs = (sample.repairs ?? []).map((n) => addDays(today, -n));
        for (const day of repairs)
          await tx.query(
            "insert into public.mission_repairs (profile_id, day, restored) values ($1, $2::date, 3)",
            [me, day],
          );
        const expected = missionStreakDetail(rows, today, {
          protections,
          repairs,
        });
        const sql = await detail(tx, me, today);
        assert.deepEqual(
          sql,
          {
            streak: expected.current,
            best: expected.best,
            protections: expected.protections,
            bought_held: expected.boughtHeld,
            bought_ready: expected.boughtReady,
            covered: expected.covered,
            covered_by: expected.coveredBy,
            broke_on: expected.broke?.day ?? null,
            broke_length: expected.broke?.length ?? null,
          },
          `case ${JSON.stringify(sample)}`,
        );
      }
    }),
);

// ---------------------------------------------------------------------------
// Repairs. These use the real today: the window is counted from now().
// ---------------------------------------------------------------------------

test(
  "a break of three days or more is repaired within 48 hours, once in 30 days",
  { skip },
  () =>
    withRollback(async (tx) => {
      const day = await today(tx);
      // Four days to the day before yesterday; yesterday missed.
      const me = await buyer(tx, "shoprepair", { GOLD: 2 });
      await days(tx, me, span(addDays(day, -5), 4));
      await tx.become("authenticated", me);
      const [offer] = await tx.query<{
        repair_day: string;
        repair_restored: number;
        repair_reason: string | null;
      }>(
        "select repair_day::text as repair_day, repair_restored, repair_reason from public.my_mission_streak_extras()",
      );
      await tx.query("reset role");
      assert.equal(offer.repair_day, addDays(day, -1));
      assert.equal(offer.repair_restored, 4);
      // The week of yesterday may already hold a bought cover only if one
      // was bought, which this account never did.
      assert.equal(offer.repair_reason, null);

      await buy(tx, me, "streak-repair");
      assert.equal(await balance(tx, me, "GOLD"), 1);
      const after = await detail(tx, me, day);
      assert.equal(after.streak, 4, "restored, without growing");
      assert.deepEqual(after.covered_by, ["repair"]);
      assert.equal(
        (await refused(tx, me, "streak-repair")).message,
        "no_break",
        "nothing left to repair",
      );

      // Another account that repaired 10 days ago waits; 31 days ago does not.
      const recent = await buyer(tx, "shoprecent", { GOLD: 1 });
      await days(tx, recent, span(addDays(day, -5), 4));
      await tx.query(
        "insert into public.mission_repairs (profile_id, day, restored, created_at) values ($1, $2::date, 3, now() - interval '10 days')",
        [recent, addDays(day, -40)],
      );
      assert.deepEqual(await refused(tx, recent, "streak-repair"), {
        code: "55006",
        message: "repair_recent",
      });
      await tx.query(
        "update public.mission_repairs set created_at = now() - interval '31 days' where profile_id = $1",
        [recent],
      );
      await buy(tx, recent, "streak-repair");
    }),
);

test("which breaks qualify", { skip }, () =>
  withRollback(async (tx) => {
    const day = await today(tx);
    const short = await buyer(tx, "shopshortrun", { GOLD: 1 });
    await days(tx, short, span(addDays(day, -3), 2));
    assert.equal(
      (await refused(tx, short, "streak-repair")).message,
      "no_break",
    );

    // Broke the day before yesterday, and yesterday was missed too.
    const twice = await buyer(tx, "shoptwice", { GOLD: 1 });
    await days(tx, twice, span(addDays(day, -6), 4));
    assert.equal(
      (await refused(tx, twice, "streak-repair")).message,
      "no_break",
    );

    // Broke the day before yesterday, yesterday done: still within 48 hours.
    const back = await buyer(tx, "shopback", { GOLD: 1 });
    await days(tx, back, [...span(addDays(day, -6), 4), addDays(day, -1)]);
    await buy(tx, back, "streak-repair");
    assert.equal((await detail(tx, back, day)).streak, 5);

    // Three days ago is past the window.
    const late = await buyer(tx, "shoplaterepair", { GOLD: 1 });
    await days(tx, late, [
      ...span(addDays(day, -7), 4),
      ...span(addDays(day, -2), 2),
    ]);
    assert.equal(
      (await refused(tx, late, "streak-repair")).message,
      "no_break",
    );
  }),
);

test(
  "a repaired day and a bought protection share the week's one bought cover",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopshare");
      // 2026-11-10 to 12 done, 13 (Fri) repaired, 14 done, 15 (Sun) missed.
      await days(tx, me, [
        ...span("2026-11-10", 3),
        "2026-11-14",
        "2026-11-16",
        "2026-11-17",
      ]);
      await tx.query(
        "insert into public.mission_repairs (profile_id, day, restored) values ($1, '2026-11-13', 3)",
        [me],
      );
      await protection(tx, me, "2026-11-01");
      const answer = await detail(tx, me, WED);
      assert.deepEqual(answer.covered, ["2026-11-13"]);
      assert.equal(answer.broke_on, "2026-11-15");
      assert.equal(answer.bought_held, 1);
    }),
);

// ---------------------------------------------------------------------------
// Rerolls.
// ---------------------------------------------------------------------------

test(
  "a reroll swaps one undone mission, once a day, counting only what comes after",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopreroll", { COPPER: 3 });
      const day = await today(tx);
      const [{ plan }] = await tx.query<{ plan: string[] }>(
        "select private.ensure_mission_plan($1::date) as plan",
        [day],
      );
      // Done before the swap: every mission outside today's plan, and the
      // first of the plan.
      await tx.query(
        `insert into public.mission_progress (profile_id, day, slug, target, created_at)
       select $1, $2::date, m.slug, 'before', now() - interval '1 minute'
         from public.missions m
        where m.active and (not (m.slug = any ($3::text[])) or m.slug = $3[1])`,
        [me, day, plan],
      );
      await tx.query(
        "select private.refresh_mission_days($1::uuid[], $2::date[])",
        [[me], [day]],
      );
      assert.deepEqual(
        await refused(tx, me, "mission-reroll", { position: 1 }),
        { code: "55006", message: "mission_done" },
      );
      assert.equal(
        (await refused(tx, me, "mission-reroll", { position: 9 })).message,
        "invalid_position",
      );
      await buy(tx, me, "mission-reroll", { position: 2 });
      assert.equal(await balance(tx, me, "COPPER"), 2);
      await tx.become("authenticated", me);
      const mine = await tx.query<{
        position: number;
        slug: string;
        progress: number;
        rerolled: boolean;
      }>(
        "select position, slug, progress, rerolled from public.my_mission_plan()",
      );
      await tx.query("reset role");
      const swapped = mine.find((row) => row.position === 2)!;
      assert.equal(swapped.rerolled, true);
      assert.ok(
        !plan.includes(swapped.slug),
        "a mission outside today's three",
      );
      assert.equal(swapped.progress, 0, "what was done before does not count");
      const [{ done }] = await tx.query<{ done: number }>(
        "select done from public.mission_days where profile_id = $1 and day = $2::date",
        [me, day],
      );
      assert.equal(done, 1);

      assert.deepEqual(
        await refused(tx, me, "mission-reroll", { position: 3 }),
        { code: "55006", message: "reroll_used" },
      );

      await tx.query(
        `insert into public.mission_progress (profile_id, day, slug, target, created_at)
       values ($1, $2::date, $3, 'after', clock_timestamp() + interval '1 second')`,
        [me, day, swapped.slug],
      );
      await tx.query(
        "select private.refresh_mission_days($1::uuid[], $2::date[])",
        [[me], [day]],
      );
      const [{ done: later }] = await tx.query<{ done: number }>(
        "select done from public.mission_days where profile_id = $1 and day = $2::date",
        [me, day],
      );
      assert.equal(later, 2, "done after the swap, it counts");
    }),
);

// ---------------------------------------------------------------------------
// Everything that reads the streak.
// ---------------------------------------------------------------------------

test(
  "a repair reaches the profile, the ranking, the marks and the badge",
  { skip },
  () =>
    withRollback(async (tx) => {
      const day = await today(tx);
      const me = await buyer(tx, "shopconsistent", { GOLD: 1 });
      const fan = await buyer(tx, "shopviewer");
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [fan, me],
      );
      // Six days to the day before yesterday, yesterday missed.
      await days(tx, me, span(addDays(day, -7), 6));
      assert.equal((await detail(tx, me, day)).streak, 0);
      await buy(tx, me, "streak-repair");
      await days(tx, me, [day]);
      await tx.query("select private.record_mission_reached($1)", [me]);
      const marks = await tx.query<{ mark: number }>(
        "select mark from public.mission_streak_marks where profile_id = $1",
        [me],
      );
      assert.deepEqual(
        marks.map((row) => row.mark),
        [7],
      );
      const badge = await tx.query(
        "select 1 from public.profile_badges where profile_id = $1 and slug = 'mission-streak-7'",
        [me],
      );
      assert.equal(badge.length, 1);

      await tx.become("authenticated", fan);
      const [profile] = await tx.query<{ streak: number }>(
        "select streak from public.profile_mission_streak($1)",
        [me],
      );
      assert.equal(profile.streak, 7);
      const ranking = await tx.query<{ profile_id: string; streak: number }>(
        "select profile_id, streak from public.mission_following_ranking()",
      );
      assert.equal(ranking.find((row) => row.profile_id === me)?.streak, 7);
      await tx.query("reset role");
    }),
);

test("a held bought protection means the streak is not at risk", { skip }, () =>
  withRollback(async (tx) => {
    const day = await today(tx);
    const [{ evening }] = await tx.query<{ evening: string }>(
      "select (($1::date + time '21:00') at time zone 'America/Sao_Paulo')::text as evening",
      [day],
    );
    const covered = await buyer(tx, "shoprisk");
    const exposed = await buyer(tx, "shopexposed");
    for (const id of [covered, exposed])
      await days(tx, id, span(addDays(day, -4), 4));
    await protection(tx, covered, addDays(day, -1));
    await tx.query(
      "select private.notify_mission_streak_risk($1::timestamptz)",
      [evening],
    );
    const told = await tx.query<{ recipient_id: string }>(
      "select recipient_id from public.notifications where kind = 'mission_streak_risk' and recipient_id = any($1::uuid[])",
      [[covered, exposed]],
    );
    assert.deepEqual(
      told.map((row) => row.recipient_id),
      [exposed],
    );
  }),
);

// ---------------------------------------------------------------------------
// Races: these commit, and every account made is deleted in the finally.
// ---------------------------------------------------------------------------

async function connect(profile: string) {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query(
    "begin; set local statement_timeout = '30s'; set local lock_timeout = '20s'",
  );
  await client.query("set local role uloggd_authenticated");
  await client.query(
    "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
    [profile],
  );
  return { client, pid };
}

async function blockedBy(watch: Client, pid: number, holder: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const {
      rows: [row],
    } = await watch.query<{ blocked: boolean }>(
      "select $2::int = any(pg_blocking_pids($1)) as blocked",
      [pid, holder],
    );
    if (row.blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`backend ${pid} never waited on ${holder}`);
}

test(
  "two purchases at once cannot spend the same minerals",
  { skip },
  async () => {
    const setup = new Client({ connectionString: DATABASE_URL });
    await setup.connect();
    const made: string[] = [];
    const open: Client[] = [];
    try {
      const id = randomUUID();
      await setup.query(
        `insert into uloggd_auth."user" (id, name, email, email_verified) values ($1, '', $2, true)`,
        [id, `test-${id}@uloggd.invalid`],
      );
      made.push(id);
      await setup.query(
        "update public.profiles set username = $2, created_at = now() - interval '30 days' where id = $1",
        [id, `shoprace${id.slice(0, 6)}`],
      );
      await setup.query(
        "insert into public.mineral_grants (profile_id, level, mineral) select $1, i, 'COPPER' from generate_series(1, 2) as i",
        [id],
      );
      const one = await connect(id);
      const two = await connect(id);
      open.push(one.client, two.client);
      await one.client.query(BUY, ["streak-protection", null, null, null]);
      const racing = two.client
        .query(BUY, ["mission-reroll", null, null, 1])
        .then(
          () => null,
          (error: { message: string }) => error.message,
        );
      await blockedBy(setup, two.pid, one.pid);
      await one.client.query("commit");
      const lost = await racing;
      await two.client.query("rollback");
      assert.equal(lost, "insufficient_balance");
      const {
        rows: [left],
      } = await setup.query<{ amount: string }>(
        "select amount::text from public.profile_minerals($1) where mineral = 'COPPER'",
        [id],
      );
      assert.equal(Number(left.amount), 0);
    } finally {
      for (const client of open) await client.end().catch(() => {});
      if (made.length)
        await setup.query(
          'delete from uloggd_auth."user" where id = any($1::uuid[])',
          [made],
        );
      await setup.end();
    }
  },
);

// ---------------------------------------------------------------------------
// The inventory.
// ---------------------------------------------------------------------------
type InventoryRow = {
  rank: number;
  entry_id: string;
  item: string;
  category: string;
  state: string;
  gift_received: boolean;
  at_text: string;
  counterpart_username: string | null;
  used_on: string | null;
  price: number | null;
  reroll_from: string | null;
};

async function inventory(
  tx: Tx,
  as: string,
  args: Record<string, unknown> = {},
) {
  await tx.become("authenticated", as);
  const names = Object.keys(args);
  const rows = await tx.query<InventoryRow>(
    `select rank, entry_id, item, category, state, gift_received,
            at::text as at_text, counterpart_username, used_on::text as used_on,
            price, reroll_from
       from public.my_shop_inventory(${names
         .map((name, index) => `${name} => $${index + 1}`)
         .join(", ")})`,
    names.map((name) => args[name]),
  );
  await tx.query("reset role");
  return rows;
}

test(
  "the inventory holds what was bought, given and received, and filters it",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopinvme", { COPPER: 10 });
      const friend = await buyer(tx, "shopinvfriend", { COPPER: 4 });
      await mutual(tx, me, friend);
      await buy(tx, me, "streak-protection");
      await buy(tx, me, "streak-protection", { gift: friend });
      await buy(tx, me, "mission-reroll", { position: 1 });

      const all = await inventory(tx, me);
      assert.deepEqual(all.map((row) => [row.item, row.state]).sort(), [
        ["mission-reroll", "used"],
        ["streak-protection", "available"],
        ["streak-protection", "gift_sent"],
      ]);
      const sent = all.find((row) => row.state === "gift_sent");
      assert.equal(sent?.counterpart_username, "shopinvfriend");
      assert.equal(sent?.price, 2);
      const swap = all.find((row) => row.item === "mission-reroll");
      assert.equal(swap?.used_on, await today(tx), "a swap acts on its day");
      assert.ok(swap?.reroll_from);

      assert.deepEqual(
        (await inventory(tx, me, { in_state: "gift_sent" })).map(
          (row) => row.item,
        ),
        ["streak-protection"],
      );
      assert.deepEqual(
        (await inventory(tx, me, { of_category: "rerolls" })).map(
          (row) => row.item,
        ),
        ["mission-reroll"],
      );
      assert.equal(
        (await inventory(tx, me, { of_category: "cosmetics" })).length,
        0,
      );
      assert.deepEqual(
        (await inventory(tx, me, { search_user: "invfri" })).map(
          (row) => row.state,
        ),
        ["gift_sent"],
      );
      assert.deepEqual(
        (
          await inventory(tx, me, {
            search_missions: [swap?.reroll_from],
          })
        ).map((row) => row.item),
        ["mission-reroll"],
      );
      assert.equal(
        (await inventory(tx, me, { search_user: "%" })).length,
        0,
        "a search's wildcards are the letters typed",
      );

      // The recipient sees the gift as received, from the giver, unpaid.
      const theirs = await inventory(tx, friend, { in_state: "gift_received" });
      assert.equal(theirs.length, 1);
      assert.equal(theirs[0].counterpart_username, "shopinvme");
      assert.equal(theirs[0].price, null);
      assert.equal(theirs[0].state, "available");

      await tx.become("authenticated", me);
      const [summary] = await tx.query<{
        bought_held: number;
        bought_max: number;
        earned_held: number;
        rerolled_today: boolean;
        counts: Record<string, number>;
      }>("select * from public.my_shop_inventory_summary()");
      await tx.query("reset role");
      assert.equal(summary.bought_held, 1);
      assert.equal(summary.bought_max, 1);
      assert.equal(summary.earned_held, 0);
      assert.equal(summary.rerolled_today, true);
      assert.deepEqual(summary.counts, {
        all: 3,
        protections: 2,
        repairs: 0,
        rerolls: 1,
        cosmetics: 0,
        available: 1,
        used: 1,
        gift_received: 0,
        gift_sent: 1,
      });

      await tx.become("authenticated", me);
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.my_shop_inventory(of_category => 'wands')",
        ),
        { code: "22023", message: "invalid_inventory_filter" },
      );
      await tx.query("reset role");
    }),
);

test(
  "the inventory pages by its order, and a used protection says its day",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopinvpages");
      const day = await today(tx);
      const used = await protection(
        tx,
        me,
        addDays(day, -20),
        addDays(day, -10),
      );
      for (let n = 0; n < 4; n += 1)
        await protection(tx, me, addDays(day, -(n + 1)));
      await tx.query(
        "update public.shop_protections set created_at = now() - (random() * interval '9 days') where profile_id = $1",
        [me],
      );
      const everything = await inventory(tx, me, { page_size: 51 });
      assert.equal(everything.length, 5);
      assert.equal(
        everything.find((row) => row.entry_id === used)?.used_on,
        addDays(day, -10),
      );
      const seen: string[] = [];
      let after: InventoryRow | null = null;
      for (let page = 0; page < 5; page += 1) {
        const rows: InventoryRow[] = await inventory(tx, me, {
          page_size: 2,
          after_rank: after?.rank ?? null,
          after_at: after?.at_text ?? null,
          after_id: after?.entry_id ?? null,
        });
        if (rows.length === 0) break;
        seen.push(...rows.map((row) => row.entry_id));
        after = rows[rows.length - 1];
      }
      assert.deepEqual(
        seen,
        everything.map((row) => row.entry_id),
        "the pages together are the list, once each, in order",
      );
      const byName = await inventory(tx, me, {
        sort_by: "name",
        name_order: ["streak-protection"],
      });
      assert.ok(byName.every((row) => row.rank === 1));
    }),
);

// ---------------------------------------------------------------------------
// Held swaps and repairs (0165): every item can be bought ahead and given.
// ---------------------------------------------------------------------------

const KEPT = "select * from public.buy_shop_item_kept($1, $2, $3)";
const USE = "select * from public.use_held_shop_item($1, $2, $3)";

async function kept(
  tx: Tx,
  as: string,
  item: string,
  options: { gift?: string; key?: string } = {},
) {
  await tx.become("authenticated", as);
  const result = await refusal(tx, KEPT, [
    item,
    options.gift ?? null,
    options.key ?? null,
  ]);
  await tx.query("reset role");
  return result;
}

async function use(
  tx: Tx,
  as: string,
  item: string,
  options: { key?: string; position?: number } = {},
) {
  await tx.become("authenticated", as);
  const result = await refusal(tx, USE, [
    item,
    options.key ?? null,
    options.position ?? null,
  ]);
  await tx.query("reset role");
  return result;
}

async function holding(tx: Tx, id: string, item: string) {
  await tx.query("reset role");
  const [row] = await tx.query<{ n: number }>(
    "select count(*)::int as n from public.shop_held_items where profile_id = $1 and item = $2 and used_at is null",
    [id, item],
  );
  return row.n;
}

test(
  "a swap or a repair is kept, given and held up to its ceiling",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopkeeper", { COPPER: 20, GOLD: 4 });
      const friend = await buyer(tx, "shopkeptfriend", { COPPER: 10 });
      await mutual(tx, me, friend);

      // A swap without a place is held, from either purchase.
      await buy(tx, me, "mission-reroll");
      assert.deepEqual(await kept(tx, me, "mission-reroll"), {
        code: null,
        message: null,
      });
      assert.equal(await holding(tx, me, "mission-reroll"), 2);
      assert.equal(await balance(tx, me, "COPPER"), 18, "each one paid");
      assert.equal(
        (await kept(tx, me, "streak-repair")).code,
        null,
        "a repair is kept even with nothing to repair",
      );
      assert.equal(await holding(tx, me, "streak-repair"), 1);
      assert.equal(await balance(tx, me, "GOLD"), 3);

      // Given: held by the friend, told by the notice, paid by the giver.
      const gift = await buy(tx, me, "mission-reroll", { gift: friend });
      assert.equal(await holding(tx, friend, "mission-reroll"), 1);
      const [notice] = await tx.query<{ target_id: string }>(
        "select target_id from public.notifications where recipient_id = $1 and kind = 'shop_gift'",
        [friend],
      );
      assert.equal(notice.target_id, gift.purchase_id);
      const [given] = await tx.query<{ gifted_by: string }>(
        "select gifted_by from public.shop_held_items where purchase_id = $1",
        [gift.purchase_id],
      );
      assert.equal(given.gifted_by, me);

      // The ceiling: five swaps, for oneself and for whoever receives one.
      for (let n = 0; n < 3; n++) await buy(tx, me, "mission-reroll");
      assert.equal(await holding(tx, me, "mission-reroll"), 5);
      assert.deepEqual(await kept(tx, me, "mission-reroll"), {
        code: "55006",
        message: "hold_limit",
      });
      for (let n = 0; n < 4; n++) await buy(tx, friend, "mission-reroll");
      assert.deepEqual(
        await refused(tx, me, "mission-reroll", { gift: friend }),
        { code: "55006", message: "recipient_hold_limit" },
      );

      // The catalogue says what is held and why no more can be bought.
      await tx.become("authenticated", me);
      const catalogue = await tx.query<{
        slug: string;
        held: number;
        reason: string | null;
      }>("select slug, held, reason from public.shop_catalogue()");
      await tx.query("reset role");
      const swap = catalogue.find((row) => row.slug === "mission-reroll");
      assert.deepEqual(
        { held: swap?.held, reason: swap?.reason },
        { held: 5, reason: "hold_limit" },
      );
      const repair = catalogue.find((row) => row.slug === "streak-repair");
      assert.deepEqual(
        { held: repair?.held, reason: repair?.reason },
        { held: 1, reason: null },
      );
    }),
);

test(
  "a held swap is spent on today's missions without minerals, once",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "shopspender", { COPPER: 2 });
      const day = await today(tx);
      await tx.query("select private.ensure_mission_plan($1::date)", [day]);
      assert.deepEqual(await use(tx, me, "mission-reroll", { position: 1 }), {
        code: "55006",
        message: "none_held",
      });
      await buy(tx, me, "mission-reroll");
      const [{ purchase_id: paid }] = await tx.query<{ purchase_id: string }>(
        "select purchase_id from public.shop_held_items where profile_id = $1",
        [me],
      );
      assert.equal(await balance(tx, me, "COPPER"), 1);

      await tx.become("authenticated", me);
      const [first] = await tx.query<{
        purchase_id: string;
        replayed: boolean;
      }>(USE, ["mission-reroll", "spend-key-0001", 2]);
      const [again] = await tx.query<{
        purchase_id: string;
        replayed: boolean;
      }>(USE, ["mission-reroll", "spend-key-0001", 2]);
      await tx.query("reset role");
      assert.deepEqual(first, { purchase_id: paid, replayed: false });
      assert.deepEqual(again, { purchase_id: paid, replayed: true });
      assert.equal(
        await balance(tx, me, "COPPER"),
        1,
        "nothing paid to use it",
      );
      assert.equal(await holding(tx, me, "mission-reroll"), 0);
      const [swap] = await tx.query<{ position: number; purchase_id: string }>(
        "select position, purchase_id from public.mission_rerolls where profile_id = $1",
        [me],
      );
      assert.deepEqual(swap, { position: 2, purchase_id: paid });

      // Another held one waits for tomorrow: one swap a day, however paid.
      await buy(tx, me, "mission-reroll");
      assert.deepEqual(await use(tx, me, "mission-reroll", { position: 3 }), {
        code: "55006",
        message: "reroll_used",
      });
      assert.equal(await holding(tx, me, "mission-reroll"), 1);
      await tx.become("authenticated", me);
      const held = await tx.query<{
        item: string;
        held: number;
        hold_max: number;
        use_reason: string | null;
      }>(
        "select item, held, hold_max, use_reason from public.my_held_shop_items()",
      );
      await tx.query("reset role");
      assert.deepEqual(held, [
        {
          item: "mission-reroll",
          held: 1,
          hold_max: 5,
          use_reason: "reroll_used",
        },
        {
          item: "streak-repair",
          held: 0,
          hold_max: 2,
          use_reason: "no_break",
        },
      ]);
      assert.equal((await use(tx, me, "streak-repair")).message, "none_held");
      assert.equal(
        (await use(tx, me, "mission-reroll")).message,
        "invalid_position",
      );
    }),
);

test(
  "a repair given is used by the friend, who needs no minerals and no trust",
  { skip },
  () =>
    withRollback(async (tx) => {
      const day = await today(tx);
      const me = await buyer(tx, "shoprepairgiver", { GOLD: 1 });
      // Joined today: may not buy yet, but may use what it was given.
      const friend = await makeProfile(tx, { username: "shoprepairnew" });
      await mutual(tx, me, friend);
      await days(tx, friend, span(addDays(day, -5), 4));
      await buy(tx, me, "streak-repair", { gift: friend });
      assert.equal(await balance(tx, me, "GOLD"), 0);

      assert.equal((await use(tx, friend, "streak-repair")).code, null);
      const after = await detail(tx, friend, day);
      assert.equal(after.streak, 4, "restored");
      assert.deepEqual(after.covered_by, ["repair"]);
      assert.equal(
        (await use(tx, friend, "streak-repair")).message,
        "none_held",
      );

      const [entry] = (await inventory(tx, friend)).filter(
        (row) => row.item === "streak-repair",
      );
      assert.equal(entry.state, "used");
      assert.equal(entry.gift_received, true);
      assert.equal(entry.counterpart_username, "shoprepairgiver");
      assert.equal(entry.price, null, "the friend paid nothing");
      const [sent] = (await inventory(tx, me)).filter(
        (row) => row.state === "gift_sent",
      );
      assert.equal(sent.category, "repairs");
    }),
);

test(
  "Missões spends a held swap first, and a retry of it answers the same spend",
  { skip },
  async () => {
    // spendOrBuy is marked server-only, so it runs in a child process with
    // the react-server condition, inside a transaction it rolls back.
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "--import",
        "tsx",
        "--conditions=react-server",
        "--no-warnings",
        path.join(process.cwd(), "tests/db/fixtures/shop-spend-probe.mts"),
      ],
      { env: process.env, timeout: 90_000 },
    );
    const { answers } = JSON.parse(stdout.trim().split("\n").pop()!);
    assert.equal(answers.bought, 2, "the held swap cost 1 of 3 copper");
    assert.deepEqual(answers.first, { used_held: true, replayed: false });
    // The last held swap is gone, yet the same key answers that spend
    // rather than buying another.
    assert.deepEqual(answers.retry, { used_held: true, replayed: true });
    assert.deepEqual(answers.other, { refused: "reroll_used" });
    assert.equal(answers.after, 2, "nothing more was paid");
  },
);
