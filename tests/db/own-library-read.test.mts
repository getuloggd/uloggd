import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Client } from "pg";
import {
  DATABASE_URL,
  hasDatabase,
  makeProfile,
  withRollback,
  type Tx,
} from "./harness.mts";

/**
 * Who reads a library and its copies, after
 * db/migrations/0135_own_library_read_first.sql.
 *
 * 0135 moved the own-row test of `user_games_visible_read` and
 * `library_entries_visible_read` ahead of the block test, so an owner's read
 * of their own rows no longer calls `viewer_blocked_with` once a row. The
 * file claims nobody gains or loses a row by it; these read both tables as
 * each kind of reader, under each library visibility, with blocks in both
 * directions around the owner, and count the block test's calls. The last
 * three replay the file: it is safe to run twice, and it locks the two
 * tables without holding a request up behind a wait for the other.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
const MIGRATION = new URL(
  "../../db/migrations/0135_own_library_read_first.sql",
  import.meta.url,
);
const TABLES = ["user_games", "library_entries"] as const;
type Table = (typeof TABLES)[number];
const GAMES = 6;

/** Back to the superuser with no identity, for fixtures. */
async function asSystem(tx: Tx) {
  await tx.query("reset role");
  await tx.query(
    "select set_config('uloggd.profile_id', '', true), set_config('uloggd.mfa_verified', 'false', true)",
  );
}

/**
 * An owner with GAMES games and a copy of each, and the people around them:
 * a follower, a stranger, a moderator, a follower the owner blocked and a
 * follower who blocked the owner. The owner is on both sides of a block, the
 * case the file's argument rests on.
 */
async function cast(tx: Tx) {
  const owner = await makeProfile(tx, { role: "USER" });
  const follower = await makeProfile(tx, { role: "USER" });
  const stranger = await makeProfile(tx, { role: "USER" });
  const moderator = await makeProfile(tx, { role: "MODERATOR" });
  const blocked = await makeProfile(tx, { role: "USER" });
  const blocking = await makeProfile(tx, { role: "USER" });
  for (const reader of [follower, blocked, blocking])
    await tx.query(
      "insert into public.follows (follower_id, following_id) values ($1, $2)",
      [reader, owner],
    );
  await tx.query(
    `insert into public.blocks (blocker_id, blocked_id)
     values ($1, $2), ($3, $1)`,
    [owner, blocked, blocking],
  );
  await tx.query(
    `insert into public.user_games (profile_id, igdb_id, game_slug)
     select $1, 9350 + i, 'own-library-' || i from generate_series(1, $2) i`,
    [owner, GAMES],
  );
  await tx.query(
    `insert into public.library_entries (profile_id, igdb_id, game_slug, medium)
     select $1, 9350 + i, 'own-library-' || i, 'DIGITAL'
       from generate_series(1, $2) i`,
    [owner, GAMES],
  );
  return { owner, follower, stranger, moderator, blocked, blocking };
}

type Reader =
  | { role: "authenticated"; id: string }
  | { role: "anon" }
  | { role: "backend"; id?: string };

/** How many of the owner's rows `reader` reads in `table`, as a request would. */
async function readable(tx: Tx, reader: Reader, table: Table, owner: string) {
  if (reader.role === "backend") {
    // `user_games_visible_read` is TO PUBLIC, so the backend role reads
    // through it too, and it has no owner policy to fall back on.
    await asSystem(tx);
    await tx.query("set local role uloggd_backend");
    await tx.query("select set_config('uloggd.profile_id', $1, true)", [
      reader.id ?? "",
    ]);
  } else if (reader.role === "anon") await tx.become("anon");
  else await tx.become("authenticated", reader.id);
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from public.${table} where profile_id = $1`,
    [owner],
  );
  await asSystem(tx);
  return row.n;
}

async function setVisibility(tx: Tx, owner: string, visibility: string) {
  await asSystem(tx);
  await tx.query(
    "update public.profiles set library_visibility = $1 where id = $2",
    [visibility, owner],
  );
}

test(
  "the owner reads every game and copy of their own, whatever the visibility and the blocks around them",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const people = await cast(tx);
      const owner = { role: "authenticated", id: people.owner } as const;
      for (const visibility of ["PUBLIC", "FOLLOWERS", "PRIVATE"]) {
        await setVisibility(tx, people.owner, visibility);
        for (const table of TABLES)
          assert.equal(
            await readable(tx, owner, table, people.owner),
            GAMES,
            `${table}, ${visibility}`,
          );
      }

      // A suspended owner still has their own library (the suspension hides
      // what they write from others, not their rows from themselves).
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
        [people.owner],
      );
      for (const table of TABLES)
        assert.equal(
          await readable(tx, owner, table, people.owner),
          GAMES,
          `${table}, suspended`,
        );
    }),
);

test(
  "everyone else reads what the library's visibility allows, and nothing across a block",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const people = await cast(tx);
      const as = (id: string) => ({ role: "authenticated", id }) as const;
      const readers: [string, Reader][] = [
        ["follower", as(people.follower)],
        ["stranger", as(people.stranger)],
        ["moderator", as(people.moderator)],
        ["anon", { role: "anon" }],
        ["blocked by the owner", as(people.blocked)],
        ["blocking the owner", as(people.blocking)],
      ];
      const all = (only: string[]) =>
        Object.fromEntries(
          readers.map(([name]) => [name, only.includes(name) ? GAMES : 0]),
        );
      const expected: Record<string, Record<string, number>> = {
        PUBLIC: all(["follower", "stranger", "moderator", "anon"]),
        FOLLOWERS: all(["follower"]),
        PRIVATE: all([]),
      };
      for (const [visibility, counts] of Object.entries(expected)) {
        await setVisibility(tx, people.owner, visibility);
        for (const table of TABLES)
          for (const [name, reader] of readers)
            assert.equal(
              await readable(tx, reader, table, people.owner),
              counts[name],
              `${name}, ${table}, ${visibility}`,
            );
        // The backend role reads no profile through RLS, so the visibility
        // rule never holds for it: with no identity, as the workers run, it
        // reads nobody's library; with one, only that account's own rows,
        // with no owner policy behind the own-row test.
        assert.equal(
          await readable(tx, { role: "backend" }, "user_games", people.owner),
          0,
          `backend, user_games, ${visibility}`,
        );
        assert.equal(
          await readable(
            tx,
            { role: "backend", id: people.owner },
            "user_games",
            people.owner,
          ),
          GAMES,
          `backend as the owner, user_games, ${visibility}`,
        );
        assert.equal(
          await readable(
            tx,
            { role: "backend", id: people.follower },
            "user_games",
            people.owner,
          ),
          0,
          `backend as a follower, user_games, ${visibility}`,
        );
      }
    }),
);

test(
  "the owner's read asks about blocks for none of their rows; anybody else's still does",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const people = await cast(tx);
      await setVisibility(tx, people.owner, "PUBLIC");
      // Function calls of this transaction, counted for SQL functions too.
      // `viewer_blocked_with` is a security definer, so it is never inlined
      // and every evaluation is a call.
      await tx.query("set local track_functions = 'all'");
      const calls = async () => {
        await asSystem(tx);
        const [row] = await tx.query<{ n: string | null }>(
          "select pg_stat_get_xact_function_calls('public.viewer_blocked_with(uuid)'::regprocedure) as n",
        );
        return Number(row.n ?? 0);
      };

      for (const table of TABLES) {
        const before = await calls();
        assert.equal(
          await readable(
            tx,
            { role: "authenticated", id: people.owner },
            table,
            people.owner,
          ),
          GAMES,
        );
        assert.equal(await calls(), before, `the owner, ${table}`);

        const asked = await calls();
        assert.equal(
          await readable(
            tx,
            { role: "authenticated", id: people.stranger },
            table,
            people.owner,
          ),
          GAMES,
        );
        assert.ok(
          (await calls()) > asked,
          `a stranger reading ${table} is still checked for a block`,
        );
      }
    }),
);

test("0135 is safe to run twice", { skip }, async () =>
  withRollback(async (tx) => {
    const policies = () =>
      tx.query<{ policyname: string; roles: string; qual: string }>(
        `select policyname, roles::text, qual from pg_policies
          where schemaname = 'public'
            and tablename = any($1::text[])
          order by policyname`,
        [TABLES],
      );
    const stored = await policies();
    assert.equal(stored.length, 4, "an owner and a read policy on each");
    const sql = await readFile(MIGRATION, "utf8");
    await tx.query(sql);
    await tx.query(sql);
    assert.deepEqual(await policies(), stored);
    // The read policies' roles, which ALTER POLICY without TO keeps.
    assert.deepEqual(
      Object.fromEntries(stored.map((row) => [row.policyname, row.roles])),
      {
        library_entries_owner_all: "{uloggd_authenticated}",
        library_entries_visible_read: "{uloggd_anon,uloggd_authenticated}",
        user_games_owner_all: "{uloggd_authenticated}",
        user_games_visible_read: "{public}",
      },
    );
  }),
);

/** A connection of its own inside a transaction, and its backend pid. */
async function session(lockTimeout: string) {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query("begin");
  await client.query(
    `select set_config('lock_timeout', $1, true),
            set_config('statement_timeout', '60s', true)`,
    [lockTimeout],
  );
  return { client, pid };
}

/**
 * The table locks `pid` holds in `public`, as "table Mode", and the one it
 * is waiting for, if any. Indexes are left out: they follow their table.
 */
async function tableLocks(watch: Client, pid: number) {
  const { rows } = await watch.query<{
    relname: string;
    mode: string;
    granted: boolean;
  }>(
    `select c.relname, l.mode, l.granted
       from pg_locks l
       join pg_class c on c.oid = l.relation
       join pg_namespace n on n.oid = c.relnamespace
      where l.pid = $1 and l.locktype = 'relation'
        and n.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname, l.mode`,
    [pid],
  );
  return {
    held: rows
      .filter((row) => row.granted)
      .map((row) => `${row.relname} ${row.mode}`),
    waiting: rows
      .filter((row) => !row.granted)
      .map((row) => `${row.relname} ${row.mode}`),
  };
}

/** Waits until `pid` is queued for a lock, and returns what it holds then. */
async function queued(watch: Client, pid: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const locks = await tableLocks(watch, pid);
    if (locks.waiting.length) return locks;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`backend ${pid} never waited for a lock`);
}

/** Whether another connection gets `mode` on `table` right now. */
async function grants(table: string, mode: string) {
  const probe = new Client({ connectionString: DATABASE_URL });
  await probe.connect();
  try {
    await probe.query("begin");
    await probe.query(`lock table public.${table} in ${mode} mode nowait`);
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === "55P03") return false;
    throw error;
  } finally {
    await probe.query("rollback").catch(() => {});
    await probe.end().catch(() => {});
  }
}

function settle(work: Promise<unknown>) {
  return work.then(
    () => ({ ok: true }) as const,
    (error: { code?: string; message: string }) => ({
      ok: false,
      code: error.code,
      message: error.message,
    }),
  );
}

test(
  "0135 locks the two library tables and reads profiles and follows only",
  { skip },
  async () => {
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    // As the runner applies it.
    const step = await session("8s");
    try {
      await step.client.query(await readFile(MIGRATION, "utf8"));
      assert.deepEqual(await tableLocks(watch, step.pid), {
        held: [
          "follows AccessShareLock",
          "library_entries AccessExclusiveLock",
          "profiles AccessShareLock",
          "user_games AccessExclusiveLock",
        ],
        waiting: [],
      });
      // Until its commit, milliseconds later, the library waits; following
      // somebody and editing a profile do not.
      assert.equal(await grants("user_games", "access share"), false);
      assert.equal(await grants("library_entries", "access share"), false);
      for (const table of ["profiles", "follows"])
        assert.equal(await grants(table, "row exclusive"), true, table);
    } finally {
      await step.client.query("rollback").catch(() => {});
      await step.client.end().catch(() => {});
      await watch.end();
    }
  },
);

/**
 * A request that writes a copy and then reads the library holds
 * `library_entries` and then wants `user_games`, while the file takes
 * `user_games` first and then wants `library_entries`. Caught between the
 * two, the request must not wait behind the file for longer than one of its
 * attempts, and the file must finish once the request has ended.
 */
test(
  "a request caught between the two tables goes on, and 0135 finishes after it",
  { skip },
  async () => {
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    const request = await session("2s");
    const step = await session("8s");
    try {
      // What writing a copy holds until the request ends.
      await request.client.query(
        "lock table public.library_entries in row exclusive mode",
      );
      const done = settle(step.client.query(await readFile(MIGRATION, "utf8")));
      assert.deepEqual(
        await queued(watch, step.pid),
        {
          held: ["user_games AccessExclusiveLock"],
          waiting: ["library_entries AccessExclusiveLock"],
        },
        "the file waits for the copy holding the library",
      );
      const started = Date.now();
      assert.deepEqual(
        await settle(
          request.client.query("select count(*) from public.user_games"),
        ),
        { ok: true },
        "the request reads the library past the file",
      );
      assert.ok(
        Date.now() - started < 1_000,
        "the request waited for no more than an attempt",
      );
      await request.client.query("rollback");
      assert.deepEqual(await done, { ok: true });
    } finally {
      for (const { client } of [request, step]) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      await watch.end();
    }
  },
);
