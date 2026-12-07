import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Avatar frames (migration 0164, docs/architecture/shop.md, phase 2): each
 * bought once in its own mineral and owned for good, worn only by who owns
 * it, given to a mutual follow, a seasonal one no longer sold after its
 * end, and listed under cosmetics in the inventory.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const MONTH_AGO = () => new Date(Date.now() - 30 * 86_400_000).toISOString();

type Refusal = { code: string | null; message: string | null };

async function attempt(tx: Tx, sql: string, values: unknown[] = []) {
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

let draw = 9000;
async function give(tx: Tx, id: string, mineral: string, count: number) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.mineral_grants (profile_id, level, mineral)
     select $1, $3 + i, $2::public."MineralKind" from generate_series(1, $4) as i`,
    [id, mineral, draw, count],
  );
  draw += count + 1;
}

async function buyer(
  tx: Tx,
  name: string,
  minerals: Record<string, number> = {},
  createdAt = MONTH_AGO(),
) {
  const id = await makeProfile(tx, { username: name, created_at: createdAt });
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
  return Number(row?.amount ?? 0);
}

async function mutual(tx: Tx, a: string, b: string) {
  await tx.query("reset role");
  await tx.query(
    "insert into public.follows (follower_id, following_id) values ($1, $2), ($2, $1) on conflict do nothing",
    [a, b],
  );
}

const BUY = "select * from public.buy_shop_item($1, $2, $3, $4)";

async function buy(
  tx: Tx,
  as: string,
  item: string,
  options: { gift?: string; key?: string } = {},
) {
  await tx.become("authenticated", as);
  const [row] = await tx.query<{ purchase_id: string; replayed: boolean }>(
    BUY,
    [item, options.gift ?? null, options.key ?? null, null],
  );
  await tx.query("reset role");
  return row;
}

async function refused(
  tx: Tx,
  as: string,
  item: string,
  options: { gift?: string; key?: string } = {},
) {
  await tx.become("authenticated", as);
  const result = await attempt(tx, BUY, [
    item,
    options.gift ?? null,
    options.key ?? null,
    null,
  ]);
  await tx.query("reset role");
  return result;
}

async function wear(tx: Tx, as: string, frame: string | null) {
  await tx.become("authenticated", as);
  const result = await attempt(tx, "select public.set_avatar_frame($1)", [
    frame,
  ]);
  await tx.query("reset role");
  return result;
}

async function worn(tx: Tx, id: string) {
  await tx.become("anon");
  const [row] = await tx.query<{ avatar_frame: string | null }>(
    "select avatar_frame from public.profiles where id = $1",
    [id],
  );
  await tx.query("reset role");
  return row.avatar_frame;
}

async function catalogue(tx: Tx, as: string) {
  await tx.become("authenticated", as);
  const rows = await tx.query<{
    slug: string;
    held: number;
    reason: string | null;
  }>("select slug, held, reason from public.shop_catalogue()");
  await tx.query("reset role");
  return new Map(rows.map((row) => [row.slug, row]));
}

const FRAMES = [
  ["frame-copper", "COPPER", 4],
  ["frame-arcade-pad", "GOLD", 2],
  ["frame-pixel-hero", "GOLD", 2],
  ["frame-neon", "EMERALD", 2],
  ["frame-eternal-flame", "EMERALD", 2],
  ["frame-goty-2026", "GOLD", 3],
  ["frame-diamond", "DIAMOND", 2],
  ["frame-ruby-crown", "RUBY", 1],
] as const;

test("the eight frames are priced as approved, each owned once", { skip }, () =>
  withRollback(async (tx) => {
    const rows = await tx.query<{
      slug: string;
      mineral: string;
      price: number;
      hold_max: number;
      kind: string;
    }>(
      "select slug, mineral::text, price, hold_max, kind from public.shop_items where kind = 'frame' order by position",
    );
    assert.deepEqual(
      rows.map((row) => [row.slug, row.mineral, row.price]),
      FRAMES.map((frame) => [...frame]),
    );
    assert.ok(rows.every((row) => row.hold_max === 1));
    const ends = await tx.query<{ ends: string }>(
      "select (sold_until at time zone 'America/Sao_Paulo')::text as ends from public.shop_items where slug = 'frame-goty-2026'",
    );
    assert.equal(ends[0].ends, "2026-12-16 00:00:00");
    const broken = await attempt(
      tx,
      "update public.shop_items set hold_max = 2 where slug = 'frame-copper'",
    );
    assert.equal(broken.code, "23514", "a frame is owned once");
  }),
);

test("a frame is bought once, in its own mineral, and kept", { skip }, () =>
  withRollback(async (tx) => {
    const me = await buyer(tx, "framebuyer", { COPPER: 5, GOLD: 1 });
    const before = await catalogue(tx, me);
    assert.equal(before.get("frame-copper")?.reason, null);
    assert.equal(
      before.get("frame-arcade-pad")?.reason,
      "insufficient_balance",
      "one gold is not two",
    );
    const first = await buy(tx, me, "frame-copper", { key: "frame-key-0001" });
    assert.equal(first.replayed, false);
    assert.equal(await balance(tx, me, "COPPER"), 1);
    assert.equal(await balance(tx, me, "GOLD"), 1, "only copper is spent");
    assert.deepEqual(await refused(tx, me, "frame-copper"), {
      code: "55006",
      message: "already_owned",
    });
    const again = await buy(tx, me, "frame-copper", { key: "frame-key-0001" });
    assert.deepEqual(again, { purchase_id: first.purchase_id, replayed: true });
    assert.equal(await balance(tx, me, "COPPER"), 1, "a replay is not paid");
    const after = await catalogue(tx, me);
    assert.deepEqual(after.get("frame-copper"), {
      slug: "frame-copper",
      held: 1,
      reason: "already_owned",
    });
    await tx.become("authenticated", me);
    const owned = await tx.query<{ item: string }>(
      "select item from public.shop_cosmetics",
    );
    await tx.query("reset role");
    assert.deepEqual(
      owned.map((row) => row.item),
      ["frame-copper"],
    );
  }),
);

test("only accounts the mineral rules trust may buy a frame", { skip }, () =>
  withRollback(async (tx) => {
    const fresh = await buyer(
      tx,
      "framefresh",
      { COPPER: 10 },
      new Date().toISOString(),
    );
    assert.equal(
      (await refused(tx, fresh, "frame-copper")).message,
      "account_too_new",
    );
  }),
);

test("a frame is worn only by who owns it", { skip }, () =>
  withRollback(async (tx) => {
    const me = await buyer(tx, "framewearer", { COPPER: 4 });
    const other = await buyer(tx, "frameother");
    assert.deepEqual(await wear(tx, me, "frame-copper"), {
      code: "42501",
      message: "frame_not_owned",
    });
    assert.deepEqual(await wear(tx, me, "streak-protection"), {
      code: "22023",
      message: "unknown_item",
    });
    assert.equal((await wear(tx, me, "frame-nope")).message, "unknown_item");
    await buy(tx, me, "frame-copper");
    assert.equal((await wear(tx, me, "frame-copper")).code, null);
    assert.equal(await worn(tx, me), "frame-copper", "visitors see it");
    assert.equal(await worn(tx, other), null);
    assert.equal((await wear(tx, me, null)).code, null);
    assert.equal(await worn(tx, me), null);

    // No other path equips one: the column is not the caller's to write,
    // and the trigger holds even a privileged writer to what is owned.
    await tx.become("authenticated", me);
    const direct = await attempt(
      tx,
      "update public.profiles set avatar_frame = 'frame-copper' where id = $1",
      [me],
    );
    await tx.query("reset role");
    assert.equal(direct.code, "42501");
    const privileged = await attempt(
      tx,
      "update public.profiles set avatar_frame = 'frame-neon' where id = $1",
      [me],
    );
    assert.deepEqual(privileged, {
      code: "42501",
      message: "frame_not_owned",
    });

    // A frame no longer owned is no longer worn.
    await wear(tx, me, "frame-copper");
    await tx.query(
      "delete from public.shop_cosmetics where profile_id = $1 and item = 'frame-copper'",
      [me],
    );
    assert.equal(await worn(tx, me), null);
  }),
);

test("a frame gift goes to a mutual, once, and is told", { skip }, () =>
  withRollback(async (tx) => {
    const me = await buyer(tx, "framegiver", { RUBY: 2 });
    const friend = await buyer(tx, "framefriend");
    const fan = await buyer(tx, "framefan");
    await tx.query(
      "insert into public.follows (follower_id, following_id) values ($1, $2)",
      [me, fan],
    );
    assert.equal(
      (await refused(tx, me, "frame-ruby-crown", { gift: fan })).message,
      "not_mutual",
    );
    await mutual(tx, me, friend);
    const gift = await buy(tx, me, "frame-ruby-crown", { gift: friend });
    assert.equal(await balance(tx, me, "RUBY"), 1, "the giver pays");
    assert.deepEqual(
      await refused(tx, me, "frame-ruby-crown", { gift: friend }),
      {
        code: "55006",
        message: "recipient_owns",
      },
    );
    // The giver does not own what was given, and may still buy it.
    assert.equal(
      (await catalogue(tx, me)).get("frame-ruby-crown")?.reason,
      null,
    );
    const [notice] = await tx.query<{ actor_id: string; target_id: string }>(
      "select actor_id, target_id from public.notifications where recipient_id = $1 and kind = 'shop_gift'",
      [friend],
    );
    assert.deepEqual(notice, { actor_id: me, target_id: gift.purchase_id });
    // The recipient can tell what it was from their own row of it.
    await tx.become("authenticated", friend);
    const [given] = await tx.query<{ item: string }>(
      "select item from public.shop_cosmetics where purchase_id = $1",
      [gift.purchase_id],
    );
    assert.equal(given.item, "frame-ruby-crown");
    const inventory = await tx.query<{
      item: string;
      category: string;
      state: string;
      gift_received: boolean;
      counterpart_username: string;
      price: number | null;
    }>(
      "select item, category, state, gift_received, counterpart_username, price from public.my_shop_inventory()",
    );
    assert.deepEqual(inventory, [
      {
        item: "frame-ruby-crown",
        category: "cosmetics",
        state: "available",
        gift_received: true,
        counterpart_username: "framegiver",
        price: null,
      },
    ]);
    const [summary] = await tx.query<{ counts: Record<string, number> }>(
      "select counts from public.my_shop_inventory_summary()",
    );
    assert.equal(summary.counts.cosmetics, 1);
    assert.equal(summary.counts.gift_received, 1);
    assert.equal(
      (await attempt(tx, "select public.set_avatar_frame('frame-ruby-crown')"))
        .code,
      null,
      "a gift can be worn",
    );
    await tx.query("reset role");

    await tx.become("authenticated", me);
    const sent = await tx.query<{ category: string; state: string }>(
      "select category, state from public.my_shop_inventory(of_category => 'cosmetics')",
    );
    await tx.query("reset role");
    assert.deepEqual(sent, [{ category: "cosmetics", state: "gift_sent" }]);
  }),
);

test(
  "an account that may not buy yet can still receive and wear a frame",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await buyer(tx, "framepatron", { GOLD: 2 });
      const fresh = await buyer(tx, "framenew", {}, new Date().toISOString());
      await mutual(tx, me, fresh);
      await buy(tx, me, "frame-pixel-hero", { gift: fresh });
      const shop = await catalogue(tx, fresh);
      assert.equal(shop.get("frame-pixel-hero")?.reason, "already_owned");
      assert.equal(shop.get("frame-copper")?.reason, "account_too_new");
      assert.equal((await wear(tx, fresh, "frame-pixel-hero")).code, null);
    }),
);

test(
  "a seasonal frame leaves the shop at its end, and stays with its owners",
  { skip },
  () =>
    withRollback(async (tx) => {
      const early = await buyer(tx, "frameearly", { GOLD: 3 });
      const late = await buyer(tx, "framelate", { GOLD: 3 });
      // On the sale's own clock, so the test reads the same after 2026.
      await tx.query(
        "update public.shop_items set sold_until = now() + interval '1 hour' where slug = 'frame-goty-2026'",
      );
      await buy(tx, early, "frame-goty-2026", { key: "goty-key-0001" });
      await tx.query(
        "update public.shop_items set sold_until = now() - interval '1 second' where slug = 'frame-goty-2026'",
      );
      assert.deepEqual(await refused(tx, late, "frame-goty-2026"), {
        code: "55006",
        message: "sale_ended",
      });
      assert.equal(
        (await catalogue(tx, late)).has("frame-goty-2026"),
        false,
        "no longer sold",
      );
      const replay = await buy(tx, early, "frame-goty-2026", {
        key: "goty-key-0001",
      });
      assert.equal(replay.replayed, true, "a purchase made before the end");
      assert.equal((await wear(tx, early, "frame-goty-2026")).code, null);
      await tx.become("anon");
      const visitor = await tx.query<{ slug: string }>(
        "select slug from public.shop_catalogue() where slug = 'frame-goty-2026'",
      );
      await tx.query("reset role");
      assert.equal(visitor.length, 0);
    }),
);

test("a visitor sees the frames with a sign-in reason", { skip }, () =>
  withRollback(async (tx) => {
    await tx.become("anon");
    const rows = await tx.query<{ slug: string; reason: string }>(
      "select slug, reason from public.shop_catalogue() where slug like 'frame-%'",
    );
    await tx.query("reset role");
    assert.ok(rows.length >= 7);
    assert.ok(rows.every((row) => row.reason === "authentication_required"));
  }),
);

test("a comment thread carries each author's frame", { skip }, () =>
  withRollback(async (tx) => {
    const columns = await tx.query<{ name: string }>(
      `select unnest(proargnames) as name from pg_proc
        where oid = 'public.get_content_comments(text, uuid)'::regprocedure`,
    );
    assert.ok(columns.some((column) => column.name === "avatar_frame"));
    // A visitor may still read a thread, the frame included.
    await tx.become("anon");
    const rows = await tx.query(
      "select avatar_frame from public.get_content_comments('review', gen_random_uuid())",
    );
    await tx.query("reset role");
    assert.deepEqual(rows, []);
  }),
);
