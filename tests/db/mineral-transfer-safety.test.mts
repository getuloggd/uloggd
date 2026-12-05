import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  DATABASE_URL,
  hasDatabase,
  makeProfile,
  withRollback,
  type Tx,
} from "./harness.mts";

/**
 * The rules a send has to pass since 0146 (docs/architecture/minerals.md):
 * who may send, to whom, how much, how often, with what note, and what
 * happens when the same request arrives twice or two arrive at once.
 *
 * Each refusal is checked by its stable code (the exception's message, which
 * the API carries as error.reason) as well as its SQLSTATE, because the
 * dialog explains each one differently and a renamed code would turn a clear
 * sentence into "Could not send".
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const MONTH_AGO = () => new Date(Date.now() - 30 * 86_400_000).toISOString();

type Refusal = {
  code: string | null;
  message: string | null;
  detail: string | null;
  hint: string | null;
};

/** Runs a statement expected to fail, in a savepoint, and says how. */
async function refusal(tx: Tx, sql: string, values: unknown[] = []) {
  await tx.query("savepoint refused");
  try {
    await tx.query(sql, values);
    await tx.query("release savepoint refused");
    return { code: null, message: null, detail: null, hint: null } as Refusal;
  } catch (error) {
    await tx.query("rollback to savepoint refused");
    const failure = error as Record<string, string | undefined>;
    return {
      code: failure.code ?? null,
      message: failure.message ?? null,
      detail: failure.detail || null,
      hint: failure.hint || null,
    };
  }
}

/** An account old enough to send, holding `count` of one mineral. */
async function sender(tx: Tx, name: string, count: number, mineral = "COPPER") {
  const id = await makeProfile(tx, { username: name, created_at: MONTH_AGO() });
  await give(tx, id, mineral, count);
  return id;
}

let level = 1000;
async function give(tx: Tx, id: string, mineral: string, count: number) {
  await tx.query(
    `insert into public.mineral_grants (profile_id, level, mineral)
     select $1, $3 + i, $2::public."MineralKind" from generate_series(1, $4) as i`,
    [id, mineral, level, count],
  );
  level += count + 1;
}

async function balanceOf(tx: Tx, id: string, mineral = "COPPER") {
  const [row] = await tx.query<{ amount: string }>(
    `select amount::text from public.profile_minerals($1) where mineral = $2`,
    [id, mineral],
  );
  return Number(row.amount);
}

const SEND = `select * from public.transfer_minerals($1, $2::jsonb, $3, $4)`;

async function send(
  tx: Tx,
  from: string,
  to: string,
  items: Record<string, unknown>,
  options: { note?: string | null; key?: string | null; proven?: boolean } = {},
) {
  await tx.become("authenticated", from);
  if (options.proven)
    await tx.query(
      `select set_config('uloggd.presence_verified', 'true', true)`,
    );
  try {
    const [row] = await tx.query<{ transfer_id: string; replayed: boolean }>(
      SEND,
      [to, JSON.stringify(items), options.note ?? null, options.key ?? null],
    );
    return row;
  } finally {
    await tx.query("reset role");
    await tx.query(`select set_config('uloggd.presence_verified', '', true)`);
  }
}

async function refused(
  tx: Tx,
  from: string,
  to: string,
  items: unknown,
  options: { note?: string | null; key?: string | null; proven?: boolean } = {},
) {
  await tx.become("authenticated", from);
  if (options.proven)
    await tx.query(
      `select set_config('uloggd.presence_verified', 'true', true)`,
    );
  const result = await refusal(tx, SEND, [
    to,
    JSON.stringify(items),
    options.note ?? null,
    options.key ?? null,
  ]);
  await tx.query("reset role");
  await tx.query(`select set_config('uloggd.presence_verified', '', true)`);
  return result;
}

test(
  "a request key pays once, however often it is sent",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtkeyfrom", 5);
      const to = await makeProfile(tx, { username: "mtkeyto" });
      const key = randomUUID();

      const first = await send(
        tx,
        from,
        to,
        { COPPER: 2 },
        { key, note: "oi" },
      );
      const again = await send(
        tx,
        from,
        to,
        { COPPER: 2 },
        { key, note: "oi" },
      );

      assert.equal(first.replayed, false);
      assert.equal(again.replayed, true, "the retry was not recognised");
      assert.equal(again.transfer_id, first.transfer_id);
      assert.equal(
        await balanceOf(tx, from),
        3,
        "the retry paid a second time",
      );
      assert.equal(await balanceOf(tx, to), 2);
      const notices = await tx.query(
        `select 1 from public.notifications
        where recipient_id = $1 and kind = 'mineral_transfer'`,
        [to],
      );
      assert.equal(notices.length, 1, "the retry notified a second time");
    });
  },
);

test("the same key for a different send is a conflict", { skip }, async () => {
  await withRollback(async (tx) => {
    const from = await sender(tx, "mtkeyclash", 5);
    const to = await makeProfile(tx, { username: "mtkeyclashto" });
    const other = await makeProfile(tx, { username: "mtkeyclashot" });
    const key = randomUUID();
    await send(tx, from, to, { COPPER: 1 }, { key });

    const amount = await refused(tx, from, to, { COPPER: 2 }, { key });
    const person = await refused(tx, from, other, { COPPER: 1 }, { key });
    const words = await refused(
      tx,
      from,
      to,
      { COPPER: 1 },
      { key, note: "x" },
    );
    const malformed = await refused(
      tx,
      from,
      to,
      { COPPER: 1 },
      { key: "a b" },
    );

    for (const clash of [amount, person, words]) {
      assert.equal(clash.code, "55006");
      assert.equal(clash.message, "request_key_reused");
    }
    assert.equal(malformed.message, "invalid_request_key");
    assert.equal(await balanceOf(tx, from), 4);
  });
});

test(
  "a new account, an unconfirmed email or a suspension cannot send",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const to = await makeProfile(tx, { username: "mteligibleto" });

      const fresh = await makeProfile(tx, { username: "mtfresh" });
      await give(tx, fresh, "COPPER", 2);
      const young = await refused(tx, fresh, to, { COPPER: 1 });
      assert.equal(young.code, "42501");
      assert.equal(young.message, "account_too_new");
      // When it lifts, so the dialog can say the day rather than "not yet".
      const lifts = Date.parse(young.detail ?? "");
      assert.ok(lifts > Date.now() + 6 * 86_400_000, young.detail ?? "no date");

      const unverified = await sender(tx, "mtunverified", 2);
      await tx.query(
        `update uloggd_auth."user" set email_verified = false where id = $1`,
        [unverified],
      );
      const email = await refused(tx, unverified, to, { COPPER: 1 });
      assert.equal(email.code, "42501");
      assert.equal(email.message, "email_unverified");

      // Suspended accounts were able to empty their wallet into another one
      // on the way out.
      const banned = await sender(tx, "mtbanned", 2);
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_at, banned_until, reason)
       values ($1, now(), null, 'test')`,
        [banned],
      );
      const suspended = await refused(tx, banned, to, { COPPER: 1 });
      assert.equal(suspended.message, "account_suspended");

      assert.equal(await balanceOf(tx, to), 0);
    });
  },
);

test(
  "blocked, suspended and private recipients are refused",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtrecipfrom", 6);

      const blocker = await makeProfile(tx, { username: "mtblocker" });
      await tx.query(
        `insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`,
        [blocker, from],
      );
      const blockedBy = await refused(tx, from, blocker, { COPPER: 1 });
      assert.equal(blockedBy.code, "42501");
      assert.equal(blockedBy.message, "blocked");

      const blockedOne = await makeProfile(tx, { username: "mtblockedone" });
      await tx.query(
        `insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`,
        [from, blockedOne],
      );
      assert.equal(
        (await refused(tx, from, blockedOne, { COPPER: 1 })).message,
        "blocked",
      );

      const banned = await makeProfile(tx, { username: "mtbannedto" });
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_at, banned_until, reason)
       values ($1, now(), now() + interval '3 days', 'test')`,
        [banned],
      );
      assert.equal(
        (await refused(tx, from, banned, { COPPER: 1 })).message,
        "recipient_unavailable",
      );

      const closed = await makeProfile(tx, {
        username: "mtprivate",
        profile_visibility: "FOLLOWERS",
      });
      const stranger = await refused(tx, from, closed, { COPPER: 1 });
      assert.equal(stranger.code, "42501");
      assert.equal(stranger.message, "recipient_unavailable");
      // Somebody they accepted may.
      await tx.query(
        `insert into public.follows (follower_id, following_id) values ($1, $2)`,
        [from, closed],
      );
      await send(tx, from, closed, { COPPER: 1 });
      assert.equal(await balanceOf(tx, closed), 1);

      const missing = await refused(tx, from, randomUUID(), { COPPER: 1 });
      assert.equal(missing.code, "P0002");
      assert.equal(missing.message, "recipient_not_found");
    });
  },
);

test(
  "items must be minerals in whole amounts, ten at most",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtitems", 20);
      const to = await makeProfile(tx, { username: "mtitemsto" });

      // Each of these used to reach a cast and come back as a 500.
      for (const items of [
        { QUARTZ: 1 },
        { COPPER: 1.5 },
        { COPPER: "2" },
        { COPPER: 99999999999 },
        [1, 2],
      ]) {
        const bad = await refused(tx, from, to, items);
        assert.equal(bad.code, "22023", JSON.stringify(items));
        assert.equal(bad.message, "invalid_items", JSON.stringify(items));
      }

      const many = await refused(
        tx,
        from,
        to,
        { COPPER: 11 },
        { proven: true },
      );
      assert.equal(many.code, "22023");
      assert.equal(many.message, "too_many_minerals");
      assert.equal(many.detail, "10");
      assert.equal(await balanceOf(tx, from), 20);
    });
  },
);

test(
  "the balance refusal names the mineral that ran short",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtshort", 3);
      const to = await makeProfile(tx, { username: "mtshortto" });
      const short = await refused(tx, from, to, { COPPER: 1, IRON: 1 });
      assert.equal(short.code, "22023");
      assert.equal(short.message, "insufficient_balance");
      assert.equal(short.detail, "IRON");
    });
  },
);

test("a note is one short line with no links", { skip }, async () => {
  await withRollback(async (tx) => {
    const from = await sender(tx, "mtnote", 8);
    const to = await makeProfile(tx, { username: "mtnoteto" });

    for (const note of [
      "olha isso https://example.com",
      "entra em discord.gg/abcdef",
      "www.loja-de-minerios.com",
      "bit.ly/presente",
    ]) {
      const linked = await refused(tx, from, to, { COPPER: 1 }, { note });
      assert.equal(linked.message, "note_links", note);
    }
    const long = await refused(
      tx,
      from,
      to,
      { COPPER: 1 },
      { note: "a".repeat(141) },
    );
    assert.equal(long.message, "invalid_note");
    const flipped = await refused(
      tx,
      from,
      to,
      { COPPER: 1 },
      { note: "oi \u202Etxt.exe" },
    );
    assert.equal(flipped.message, "invalid_note");

    await send(
      tx,
      from,
      to,
      { COPPER: 1 },
      { note: "  valeu pela\n\n ajuda!  " },
    );
    const [row] = await tx.query<{ note: string }>(
      `select note from public.mineral_transfers where sender_id = $1`,
      [from],
    );
    assert.equal(row.note, "valeu pela ajuda!");
  });
});

test(
  "five minerals or a ruby need a fresh proof of presence",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtconfirm", 10);
      await give(tx, from, "RUBY", 1);
      const to = await makeProfile(tx, { username: "mtconfirmto" });

      const big = await refused(tx, from, to, { COPPER: 5 });
      assert.equal(big.code, "42501");
      assert.equal(big.message, "confirmation_required");
      assert.equal(big.detail, "5");
      const ruby = await refused(tx, from, to, { RUBY: 1 });
      assert.equal(ruby.message, "confirmation_required");

      await send(tx, from, to, { COPPER: 4 });
      await send(tx, from, to, { COPPER: 5, RUBY: 1 }, { proven: true });
      const rows = await tx.query<{ confirmed: boolean; total: number }>(
        `select t.confirmed, sum(i.amount)::int as total
         from public.mineral_transfers t
         join public.mineral_transfer_items i on i.transfer_id = t.id
        where t.sender_id = $1 group by t.id order by total`,
        [from],
      );
      assert.deepEqual(rows, [
        { confirmed: false, total: 4 },
        { confirmed: true, total: 6 },
      ]);
    });
  },
);

test("thirty minerals a day, and fifteen to one person", { skip }, async () => {
  await withRollback(async (tx) => {
    const from = await sender(tx, "mtdaily", 40);
    const people = [];
    for (const name of ["mtdailya", "mtdailyb", "mtdailyc", "mtdailyd"])
      people.push(await makeProfile(tx, { username: name }));

    await send(tx, from, people[0], { COPPER: 10 }, { proven: true });
    const pair = await refused(
      tx,
      from,
      people[0],
      { COPPER: 6 },
      { proven: true },
    );
    assert.equal(pair.code, "53400");
    assert.equal(pair.message, "pair_limit");
    assert.ok(Number(pair.hint) > 86_000, `waits ${pair.hint}s`);
    await send(tx, from, people[0], { COPPER: 5 }, { proven: true });

    await send(tx, from, people[1], { COPPER: 10 }, { proven: true });
    await send(tx, from, people[2], { COPPER: 5 }, { proven: true });
    const day = await refused(tx, from, people[3], { COPPER: 1 });
    assert.equal(day.code, "53400");
    assert.equal(day.message, "daily_limit");
    assert.ok(Number(day.hint) > 0);

    // Yesterday's sends no longer count.
    await tx.query(
      `update public.mineral_transfers set created_at = now() - interval '25 hours'
        where sender_id = $1`,
      [from],
    );
    await send(tx, from, people[3], { COPPER: 1 });
    assert.equal(await balanceOf(tx, from), 40 - 31);
  });
});

test("ten sends a day, whatever their size", { skip }, async () => {
  await withRollback(async (tx) => {
    const from = await sender(tx, "mtcount", 20);
    const people = [];
    for (let index = 0; index < 11; index += 1)
      people.push(await makeProfile(tx, { username: `mtcount${index}` }));
    for (const person of people.slice(0, 10))
      await send(tx, from, person, { COPPER: 1 });
    const eleventh = await refused(tx, from, people[10], { COPPER: 1 });
    assert.equal(eleventh.code, "53400");
    assert.equal(eleventh.message, "transfer_limit");
    assert.ok(Number(eleventh.hint) > 86_000);
  });
});

test("the allowance says what the send would", { skip }, async () => {
  await withRollback(async (tx) => {
    const from = await sender(tx, "mtallow", 20);
    const to = await makeProfile(tx, { username: "mtallowto" });
    await send(tx, from, to, { COPPER: 10 }, { proven: true });

    await tx.become("authenticated", from);
    const [open] = await tx.query(
      `select * from public.mineral_transfer_allowance($1)`,
      [to],
    );
    const [self] = await tx.query(
      `select reason from public.mineral_transfer_allowance($1)`,
      [from],
    );
    await tx.query("reset role");

    assert.deepEqual(
      { ...open, available_at: null },
      {
        reason: null,
        available_at: null,
        per_transfer: 10,
        confirm_from: 5,
        day_minerals_left: 20,
        day_transfers_left: 9,
        pair_minerals_left: 5,
        note_max: 140,
      },
    );
    assert.equal(self.reason, "cannot_send_to_self");

    const fresh = await makeProfile(tx, { username: "mtallowfresh" });
    await tx.become("authenticated", fresh);
    const [young] = await tx.query<{ reason: string; available_at: Date }>(
      `select reason, available_at from public.mineral_transfer_allowance($1)`,
      [to],
    );
    await tx.query("reset role");
    assert.equal(young.reason, "account_too_new");
    assert.ok(young.available_at.getTime() > Date.now());
  });
});

test("the refusal helper is nobody's to call", { skip }, async () => {
  await withRollback(async (tx) => {
    // It takes any two accounts, so it would say whether two strangers
    // blocked each other.
    const someone = await makeProfile(tx, { username: "mtprobe" });
    await tx.become("authenticated", someone);
    const probe = await tx.attempt(
      `select * from private.mineral_transfer_refusal($1, $1)`,
      [someone],
    );
    await tx.query("reset role");
    assert.equal(probe, "42501");
  });
});

test("a gift is opened once, and only by its recipient", { skip }, async () => {
  await withRollback(async (tx) => {
    const from = await sender(tx, "mtgiftfrom", 4);
    const to = await makeProfile(tx, { username: "mtgiftto" });
    const first = await send(tx, from, to, { COPPER: 1 });
    await send(tx, from, to, { COPPER: 2 });

    await tx.become("authenticated", from);
    const [byOther] = await tx.query<{ opened: number }>(
      `select public.open_mineral_gifts() as opened`,
    );
    await tx.query("reset role");
    assert.equal(byOther.opened, 0, "the sender opened somebody else's gift");

    await tx.become("authenticated", to);
    const [one] = await tx.query<{ opened: number }>(
      `select public.open_mineral_gifts(array[$1]::uuid[]) as opened`,
      [first.transfer_id],
    );
    const [rest] = await tx.query<{ opened: number }>(
      `select public.open_mineral_gifts() as opened`,
    );
    const [again] = await tx.query<{ opened: number }>(
      `select public.open_mineral_gifts() as opened`,
    );
    const direct = await tx.attempt(
      `update public.mineral_transfers set opened_at = null where recipient_id = $1`,
      [to],
    );
    await tx.query("reset role");

    assert.equal(one.opened, 1);
    assert.equal(rest.opened, 1);
    assert.equal(again.opened, 0);
    assert.equal(direct, "42501");
  });
});

test(
  "a deleted account takes nothing back and refunds nothing",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      // Deleting an account used to delete its transfers both ways: what it had
      // given left the recipients' wallets, and what it had received went back
      // to the senders.
      const giver = await sender(tx, "mtgiver", 3);
      const keeper = await makeProfile(tx, { username: "mtkeeper" });
      const taker = await makeProfile(tx, { username: "mttaker" });
      await send(tx, giver, keeper, { COPPER: 2 }, { note: "presente" });
      const forwarder = await sender(tx, "mtforward", 1);
      await send(tx, forwarder, taker, { COPPER: 1 });

      await tx.query(`delete from uloggd_auth."user" where id = $1`, [giver]);
      assert.equal(
        await balanceOf(tx, keeper),
        2,
        "the gift left with its giver",
      );
      const [kept] = await tx.query<{
        sender_id: string | null;
        note: string | null;
      }>(
        `select sender_id, note from public.mineral_transfers where recipient_id = $1`,
        [keeper],
      );
      assert.equal(kept.sender_id, null);
      assert.equal(
        kept.note,
        null,
        "the departed sender's words stayed behind",
      );

      await tx.query(`delete from uloggd_auth."user" where id = $1`, [taker]);
      assert.equal(
        await balanceOf(tx, forwarder),
        0,
        "the sender was refunded",
      );

      // With neither account left, nobody reads the row.
      await tx.query(`delete from uloggd_auth."user" where id = $1`, [keeper]);
      const orphans = await tx.query(
        `select 1 from public.mineral_transfers where sender_id is null and recipient_id is null`,
      );
      assert.equal(orphans.length, 0);
    });
  },
);

test(
  "moderation reads every transfer; strangers read none",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtmodfrom", 2);
      const to = await makeProfile(tx, { username: "mtmodto" });
      const moderator = await makeProfile(tx, {
        username: "mtmoderator",
        role: "MODERATOR",
      });
      const stranger = await makeProfile(tx, { username: "mtmodstranger" });
      const { transfer_id } = await send(
        tx,
        from,
        to,
        { COPPER: 1 },
        { note: "oi" },
      );

      await tx.become("authenticated", moderator);
      const seen = await tx.query(
        `select t.note, i.amount from public.mineral_transfers t
         join public.mineral_transfer_items i on i.transfer_id = t.id
        where t.id = $1`,
        [transfer_id],
      );
      await tx.query("reset role");
      await tx.become("authenticated", stranger);
      const hidden = await tx.query(
        `select 1 from public.mineral_transfer_items where transfer_id = $1`,
        [transfer_id],
      );
      await tx.query("reset role");

      assert.deepEqual(seen, [{ note: "oi", amount: 1 }]);
      assert.equal(hidden.length, 0);
    });
  },
);

test(
  "the previous build's call still sends, under the new rules",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const from = await sender(tx, "mtwrapper", 6);
      const to = await makeProfile(tx, { username: "mtwrapperto" });
      await tx.become("authenticated", from);
      const [row] = await tx.query<{ id: string }>(
        `select public.send_minerals(recipient => $1, items => $2::jsonb, note => $3) as id`,
        [to, JSON.stringify({ COPPER: 1 }), "oi"],
      );
      const big = await refusal(
        tx,
        `select public.send_minerals(recipient => $1, items => $2::jsonb, note => $3)`,
        [to, JSON.stringify({ COPPER: 5 }), null],
      );
      await tx.query("reset role");
      assert.match(row.id, /^[0-9a-f-]{36}$/);
      assert.equal(big.message, "confirmation_required");
      assert.equal(await balanceOf(tx, to), 1);
    });
  },
);

/**
 * The races. These commit, because a race needs two real transactions; every
 * account made is deleted in the `finally`, and the transfers with them.
 */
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
    `select set_config('uloggd.profile_id', $1, true),
            set_config('uloggd.mfa_verified', 'false', true)`,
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

async function committedAccount(setup: Client, name: string, copper: number) {
  const id = randomUUID();
  await setup.query(
    `insert into uloggd_auth."user" (id, name, email, email_verified)
     values ($1, '', $2, true)`,
    [id, `test-${id}@uloggd.invalid`],
  );
  await setup.query(
    `update public.profiles set username = $2, created_at = now() - interval '30 days' where id = $1`,
    [id, `${name}${id.slice(0, 6)}`],
  );
  if (copper)
    await setup.query(
      `insert into public.mineral_grants (profile_id, level, mineral)
       select $1, i + 1, 'COPPER' from generate_series(1, $2) as i`,
      [id, copper],
    );
  return id;
}

function outcome(work: Promise<unknown>) {
  return work.then(
    () => ({ ok: true as const, message: null }),
    (error: { message: string }) => ({
      ok: false as const,
      message: error.message,
    }),
  );
}

test("two sends at once cannot spend the same minerals", { skip }, async () => {
  const setup = new Client({ connectionString: DATABASE_URL });
  await setup.connect();
  const made: string[] = [];
  const open: Client[] = [];
  try {
    const from = await committedAccount(setup, "mtrace", 3);
    const first = await committedAccount(setup, "mtracea", 0);
    const second = await committedAccount(setup, "mtraceb", 0);
    made.push(from, first, second);

    const one = await connect(from);
    const two = await connect(from);
    open.push(one.client, two.client);

    // Each alone is affordable (2 of 3); together they are not.
    await one.client.query(SEND, [first, '{"COPPER":2}', null, null]);
    const racing = outcome(
      two.client.query(SEND, [second, '{"COPPER":2}', null, null]),
    );
    await blockedBy(setup, two.pid, one.pid);
    await one.client.query("commit");
    const lost = await racing;
    await two.client.query("rollback");

    assert.equal(lost.ok, false, "both sends went through");
    assert.equal(lost.message, "insufficient_balance");
    const {
      rows: [left],
    } = await setup.query<{ amount: string }>(
      `select amount::text from public.profile_minerals($1) where mineral = 'COPPER'`,
      [from],
    );
    assert.equal(Number(left.amount), 1);
  } finally {
    for (const client of open) await client.end().catch(() => {});
    if (made.length)
      await setup.query(
        `delete from uloggd_auth."user" where id = any($1::uuid[])`,
        [made],
      );
    await setup.end();
  }
});

test("a double submit with one key makes one transfer", { skip }, async () => {
  const setup = new Client({ connectionString: DATABASE_URL });
  await setup.connect();
  const made: string[] = [];
  const open: Client[] = [];
  try {
    const from = await committedAccount(setup, "mtdouble", 3);
    const to = await committedAccount(setup, "mtdoubleto", 0);
    made.push(from, to);
    const key = randomUUID();

    const one = await connect(from);
    const two = await connect(from);
    open.push(one.client, two.client);
    const {
      rows: [made1],
    } = await one.client.query(SEND, [to, '{"COPPER":1}', null, key]);
    const racing = two.client.query(SEND, [to, '{"COPPER":1}', null, key]);
    await blockedBy(setup, two.pid, one.pid);
    await one.client.query("commit");
    const {
      rows: [made2],
    } = await racing;
    await two.client.query("commit");

    assert.equal(made2.replayed, true);
    assert.equal(made2.transfer_id, made1.transfer_id);
    const { rows } = await setup.query(
      `select 1 from public.mineral_transfers where sender_id = $1`,
      [from],
    );
    assert.equal(rows.length, 1, "the second tap paid again");
  } finally {
    for (const client of open) await client.end().catch(() => {});
    if (made.length)
      await setup.query(
        `delete from uloggd_auth."user" where id = any($1::uuid[])`,
        [made],
      );
    await setup.end();
  }
});

test(
  "two people sending to each other at once do not deadlock",
  { skip },
  async () => {
    const setup = new Client({ connectionString: DATABASE_URL });
    await setup.connect();
    const made: string[] = [];
    const open: Client[] = [];
    try {
      const a = await committedAccount(setup, "mtcrossa", 2);
      const b = await committedAccount(setup, "mtcrossb", 2);
      made.push(a, b);

      const fromA = await connect(a);
      const fromB = await connect(b);
      open.push(fromA.client, fromB.client);
      await fromA.client.query(SEND, [b, '{"COPPER":1}', null, null]);
      const crossing = outcome(
        fromB.client.query(SEND, [a, '{"COPPER":1}', null, null]),
      );
      await blockedBy(setup, fromB.pid, fromA.pid);
      await fromA.client.query("commit");
      const result = await crossing;
      await fromB.client.query("commit");
      assert.deepEqual(result, { ok: true, message: null });
    } finally {
      for (const client of open) await client.end().catch(() => {});
      if (made.length)
        await setup.query(
          `delete from uloggd_auth."user" where id = any($1::uuid[])`,
          [made],
        );
      await setup.end();
    }
  },
);
