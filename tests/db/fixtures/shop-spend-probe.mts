import "../../../scripts/testing/require-test-database";
import pg from "pg";
import type { PoolClient } from "pg";

/**
 * Runs Missões' swap (`spendOrBuy`, the reader behind POST
 * /missions/reroll) against the local test database, inside one transaction
 * that is always rolled back, and prints what each call answered and what
 * was spent. Run in a child process by `tests/db/shop.test.mts`: the reader
 * carries the `server-only` marker, which needs the react-server condition.
 */

const { spendOrBuy } = await import("@/features/shop/server/shop-read");

const url = process.env.DIRECT_URL ?? "";
if (!url) {
  console.log(JSON.stringify({ skipped: true }));
  process.exit(0);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const reader = client as unknown as PoolClient;

async function become(role: "authenticated" | "base", id = "") {
  await client.query("reset role");
  if (role !== "base")
    await client.query("set local role uloggd_authenticated");
  await client.query(
    `select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)`,
    [id],
  );
}

async function copper(id: string) {
  const { rows } = await client.query<{ amount: string }>(
    "select amount::text from public.profile_minerals($1) where mineral = 'COPPER'",
    [id],
  );
  return Number(rows[0]?.amount ?? 0);
}

async function swap(id: string, key: string) {
  await become("authenticated", id);
  await client.query("savepoint swap");
  try {
    const answer = await spendOrBuy(reader, {
      item: "mission-reroll",
      requestKey: key,
      position: 1,
    });
    await client.query("release savepoint swap");
    await become("base");
    return { used_held: answer.used_held, replayed: answer.replayed };
  } catch (error) {
    await client.query("rollback to savepoint swap");
    await become("base");
    const failure = error as { message?: string; extra?: { reason?: string } };
    return { refused: failure.extra?.reason ?? failure.message ?? "unknown" };
  }
}

try {
  await client.query("begin");
  const {
    rows: [{ id }],
  } = await client.query<{ id: string }>(
    `insert into uloggd_auth."user" (id, name, email, email_verified)
     values (gen_random_uuid(), '', 'test-' || gen_random_uuid() || '@uloggd.invalid', true)
     returning id`,
  );
  const suffix = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
  await client.query(
    "update public.profiles set username = $2, created_at = now() - interval '30 days' where id = $1",
    [id, `sp${suffix}`],
  );
  await client.query(
    `insert into public.mineral_grants (profile_id, level, mineral)
     select $1, i, 'COPPER'::public."MineralKind" from generate_series(2, 4) as i`,
    [id],
  );
  await client.query(
    "select private.ensure_mission_plan(private.mission_day(now()))",
  );
  await become("authenticated", id);
  await client.query(
    "select * from public.buy_shop_item_kept('mission-reroll', null, 'probe-kept-1')",
  );
  await become("base");
  const bought = await copper(id);

  const first = await swap(id, "probe-swap-1");
  const retry = await swap(id, "probe-swap-1");
  const other = await swap(id, "probe-swap-2");
  console.log(
    JSON.stringify({
      answers: { bought, first, retry, other, after: await copper(id) },
    }),
  );
} finally {
  await client.query("rollback").catch(() => {});
  await client.end().catch(() => {});
}
