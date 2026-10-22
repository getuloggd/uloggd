import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Contact messages (db/migrations/0137_contact_messages.sql).
 *
 * The first table a visitor with no account writes to. What has to hold:
 * the only way in is `submit_contact_message`, for a signed-out visitor and a
 * signed-in reader alike; it refuses bad input by field before counting
 * anything; it limits each sender (3 in 10 minutes, 10 in 24 hours) and all
 * signed-out senders together (30 an hour); and no client role reads or
 * writes the table or its ledger directly. The numbers are the shipped ones,
 * on purpose: a limit nobody checks drifts.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const SUBMIT = `select public.submit_contact_message($1, $2, $3, $4, $5) as id`;

type Refusal = {
  code?: string;
  message?: string;
  detail?: string;
  hint?: string;
};

type Message = {
  subject: string | null;
  name: string | null;
  email: string | null;
  message: string | null;
};

const valid = (fields: Partial<Message> = {}): Message => ({
  subject: "support",
  name: "Ana",
  email: "ana@example.com",
  message: "Hello there, a question about my library.",
  ...fields,
});

/** A key of the shape the route derives from a client address. */
const clientKey = () => randomUUID().replaceAll("-", "");

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

/** Runs a statement expected to fail, in a savepoint, and says how. */
async function refused(
  tx: Tx,
  sql: string,
  values: unknown[] = [],
): Promise<Refusal | null> {
  await tx.query("savepoint refusal");
  try {
    await tx.query(sql, values);
    await tx.query("release savepoint refusal");
    return null;
  } catch (error) {
    await tx.query("rollback to savepoint refusal");
    const { code, message, detail, hint } = error as Refusal;
    return { code, message, detail, hint };
  }
}

const args = (fields: Message, key: string | null) => [
  fields.subject,
  fields.name,
  fields.email,
  fields.message,
  key,
];

async function submit(tx: Tx, fields: Message, key: string | null = null) {
  const [row] = await tx.query<{ id: string }>(SUBMIT, args(fields, key));
  return row.id;
}

function submitRefused(tx: Tx, fields: Message, key: string | null = null) {
  return refused(tx, SUBMIT, args(fields, key));
}

async function stored(tx: Tx, id: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{
    subject: string;
    sender_name: string | null;
    sender_email: string;
    body: string;
    profile_id: string | null;
    handled_at: Date | null;
  }>(
    `select subject, sender_name, sender_email, body, profile_id, handled_at
       from public.contact_messages where id = $1`,
    [id],
  );
  return row;
}

test(
  "a signed-out visitor's message is stored, trimmed, with no account",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      await tx.become("anon");
      const id = await submit(
        tx,
        valid({
          subject: "bug",
          name: "   ",
          email: "  visitor@example.org \n",
          message: "\n  The calendar skips a day.\nSecond line.  \n",
        }),
        clientKey(),
      );
      assert.match(id, /^[0-9a-f-]{36}$/);
      const row = await stored(tx, id);
      assert.deepEqual(row, {
        subject: "bug",
        sender_name: null,
        sender_email: "visitor@example.org",
        body: "The calendar skips a day.\nSecond line.",
        profile_id: null,
        handled_at: null,
      });
    });
  },
);

test(
  "a signed-in reader's message names the account, whatever key is passed",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const reader = await makeProfile(tx, { username: "contactreader" });
      await tx.become("authenticated", reader);
      const id = await submit(tx, valid({ subject: "account" }), clientKey());
      const row = await stored(tx, id);
      assert.equal(row.profile_id, reader);
      assert.equal(row.sender_name, "Ana");

      // The account is the bucket: a different client key on every message
      // does not buy a fourth one.
      await tx.become("authenticated", reader);
      await submit(tx, valid(), clientKey());
      await submit(tx, valid(), clientKey());
      const fourth = await submitRefused(tx, valid(), clientKey());
      assert.equal(fourth?.code, "53400");
    });
  },
);

test("the boundaries of each field are accepted", { skip }, async () => {
  await withRollback(async (tx) => {
    await tx.become("anon");
    const local = "a".repeat(64);
    const domain = `${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.com`;
    const longest = `${local}@${domain}`;
    assert.equal(longest.length, 254);
    for (const fields of [
      valid({ name: "n".repeat(80), message: "m".repeat(4000) }),
      valid({ name: null, email: longest, message: "0123456789" }),
      valid({
        subject: "press",
        email: "first.last+tag@sub.example.co.uk",
        message: "Tabs\tand\r\nline breaks stay.",
      }),
    ]) {
      const id = await submit(tx, fields, clientKey());
      assert.match(id, /^[0-9a-f-]{36}$/);
      await tx.become("anon");
    }
  });
});

test(
  "bad input is refused by field, before anything is counted",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const key = clientKey();
      await tx.become("anon");
      const cases: [string, Partial<Message>][] = [
        ["subject", { subject: "spam" }],
        ["subject", { subject: null }],
        ["subject", { subject: "Support" }],
        ["name", { name: "n".repeat(81) }],
        ["name", { name: "Ana\nBcc: someone@example.com" }],
        ["email", { email: null }],
        ["email", { email: "" }],
        ["email", { email: "not-an-address" }],
        ["email", { email: "ana@localhost" }],
        ["email", { email: "ana smith@example.com" }],
        ["email", { email: "ana@example.com, eve@example.com" }],
        ["email", { email: '"Ana"<ana@example.com>' }],
        ["email", { email: "ana@example.com\r\nBcc: eve@example.com" }],
        ["email", { email: `${"a".repeat(65)}@example.com` }],
        [
          "email",
          {
            email: `ana@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.${"e".repeat(60)}.com`,
          },
        ],
        ["message", { message: null }],
        ["message", { message: "   too short   " }],
        ["message", { message: "m".repeat(4001) }],
        ["message", { message: "A bell \u0007 in the middle." }],
      ];
      for (const [field, fields] of cases) {
        const refusal = await submitRefused(tx, valid(fields), key);
        assert.deepEqual(
          refusal && {
            code: refusal.code,
            message: refusal.message,
            detail: refusal.detail,
          },
          { code: "22023", message: "fields_invalid", detail: field },
          `${JSON.stringify(fields)} was not refused as ${field}`,
        );
      }
      // None of those counted: the same key still has all three.
      for (let index = 0; index < 3; index++) await submit(tx, valid(), key);
    });
  },
);

test(
  "the fourth message in ten minutes is refused, with the wait",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const key = clientKey();
      await tx.become("anon");
      for (let index = 0; index < 3; index++) await submit(tx, valid(), key);
      const fourth = await submitRefused(tx, valid(), key);
      assert.equal(fourth?.code, "53400");
      assert.equal(fourth?.message, "rate_limited");
      assert.equal(fourth?.detail, "At most 3 messages in 10 minutes.");
      const wait = Number(fourth?.hint);
      assert.ok(wait >= 590 && wait <= 600, `waits ${fourth?.hint} seconds`);

      // The limit is the sender's: another visitor is not held by it.
      await submit(tx, valid(), clientKey());

      // And so is the account's: a signed-in reader is not either.
      await asSuperuser(tx);
      const reader = await makeProfile(tx, { username: "contactother" });
      await tx.become("authenticated", reader);
      await submit(tx, valid());
    });
  },
);

test(
  "visitors whose address the route could not see share one bucket",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      await tx.become("anon");
      for (let index = 0; index < 3; index++) await submit(tx, valid(), null);
      const fourth = await submitRefused(tx, valid(), null);
      assert.equal(fourth?.code, "53400");
    });
  },
);

test(
  "a malformed client key is the route's bug, not the visitor's input",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      await tx.become("anon");
      for (const key of [
        "short",
        "has spaces in it, sixteen+",
        "x".repeat(129),
      ]) {
        const refusal = await submitRefused(tx, valid(), key);
        // P0001 is not a code the API speaks: it answers `internal`.
        assert.equal(refusal?.code, "P0001", `${key} was accepted`);
      }
    });
  },
);

test(
  "ten messages in 24 hours per sender, counting only the last 24 hours",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const full = clientKey();
      const old = clientKey();
      await asSuperuser(tx);
      await tx.query(
        `insert into private.contact_rate_events (sender_key, anonymous, created_at)
         select $1, true, clock_timestamp() - interval '2 hours' - n * interval '1 minute'
           from generate_series(1, 10) n`,
        [`client:${full}`],
      );
      await tx.query(
        `insert into private.contact_rate_events (sender_key, anonymous, created_at)
         select $1, true, clock_timestamp() - interval '25 hours'
           from generate_series(1, 10)`,
        [`client:${old}`],
      );

      await tx.become("anon");
      const refusal = await submitRefused(tx, valid(), full);
      assert.equal(refusal?.code, "53400");
      assert.equal(refusal?.detail, "At most 10 messages in 24 hours.");
      // The oldest of the ten was 2 hours and 10 minutes ago.
      const wait = Number(refusal?.hint);
      assert.ok(
        Math.abs(wait - (21 * 3600 + 50 * 60)) <= 5,
        `waits ${refusal?.hint} seconds`,
      );

      // Ten from yesterday count for nothing, and the submission drops them.
      await submit(tx, valid(), old);
      await asSuperuser(tx);
      const [left] = await tx.query<{ n: number }>(
        `select count(*)::int as n from private.contact_rate_events
          where sender_key = $1 and created_at < clock_timestamp() - interval '24 hours'`,
        [`client:${old}`],
      );
      assert.equal(left.n, 0);
    });
  },
);

test(
  "thirty an hour from all signed-out senders together, not from accounts",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      await asSuperuser(tx);
      const [{ n: already }] = await tx.query<{ n: number }>(
        `select count(*)::int as n from private.contact_rate_events
          where anonymous and created_at > clock_timestamp() - interval '1 hour'`,
      );
      await tx.query(
        `insert into private.contact_rate_events (sender_key, anonymous, created_at)
         select 'client:' || md5(n::text || clock_timestamp()::text), true,
                clock_timestamp() - interval '30 minutes'
           from generate_series(1, greatest(0, 30 - $1::int)) n`,
        [already],
      );

      await tx.become("anon");
      const refusal = await submitRefused(tx, valid(), clientKey());
      assert.equal(refusal?.code, "53400");
      assert.equal(
        refusal?.detail,
        "At most 30 messages an hour from senders who are not signed in.",
      );
      assert.ok(Number(refusal?.hint) > 0);

      await asSuperuser(tx);
      const reader = await makeProfile(tx, { username: "contactcrowd" });
      await tx.become("authenticated", reader);
      await submit(tx, valid());
    });
  },
);

test("a suspended account can still write to the team", { skip }, async () => {
  await withRollback(async (tx) => {
    const suspended = await makeProfile(tx, { username: "contactbanned" });
    await tx.query(
      "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
      [suspended],
    );
    await tx.become("authenticated", suspended);
    const id = await submit(tx, valid({ subject: "account" }));
    assert.equal((await stored(tx, id)).profile_id, suspended);
  });
});

test(
  "no client role reads or writes the messages or the ledger directly",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const reader = await makeProfile(tx, { username: "contactsnoop" });
      const moderator = await makeProfile(tx, {
        username: "contactstaff",
        role: "MODERATOR",
      });
      await tx.become("authenticated", reader);
      const id = await submit(tx, valid());

      const statements = [
        "select * from public.contact_messages",
        "select count(*) from public.contact_messages",
        `insert into public.contact_messages (subject, sender_email, body)
         values ('other', 'eve@example.com', 'Written around the function.')`,
        `update public.contact_messages set handled_at = now()`,
        "delete from public.contact_messages",
        "select * from private.contact_rate_events",
        "delete from private.contact_rate_events",
      ];
      const roles: [string, () => Promise<void>][] = [
        ["anon", () => tx.become("anon")],
        ["the sender", () => tx.become("authenticated", reader)],
        ["a moderator", () => tx.become("authenticated", moderator)],
        [
          "the backend",
          async () => {
            await tx.query("reset role");
            await tx.query("set local role uloggd_backend");
          },
        ],
      ];
      for (const [who, become] of roles) {
        for (const sql of statements) {
          await become();
          assert.equal(await tx.attempt(sql), "42501", `${who}: ${sql}`);
        }
      }

      // The backend has no business calling the writer without a request's
      // identity either.
      await tx.query("reset role");
      await tx.query("set local role uloggd_backend");
      assert.equal(
        await tx.attempt(SUBMIT, args(valid(), clientKey())),
        "42501",
      );

      // The row is still there for the team.
      assert.equal((await stored(tx, id)).sender_email, "ana@example.com");
    });
  },
);

test(
  "deleting an account keeps its messages, without the account",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const leaving = await makeProfile(tx, { username: "contactleaving" });
      await tx.become("authenticated", leaving);
      const id = await submit(tx, valid());
      await asSuperuser(tx);
      await tx.query(`delete from uloggd_auth."user" where id = $1`, [leaving]);
      const row = await stored(tx, id);
      assert.equal(row.profile_id, null);
      assert.equal(row.sender_email, "ana@example.com");
    });
  },
);
