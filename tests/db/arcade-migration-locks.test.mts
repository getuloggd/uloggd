import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Client } from "pg";
import { DATABASE_URL, hasDatabase, type Tx } from "./harness.mts";
import {
  CONSENT,
  SHA,
  consent,
  freshSlug,
  launch,
  liveGame,
  person,
} from "./arcade-fixtures.mts";

/**
 * 0129 against the requests that run while it is applied
 * (db/migrations/0129_arcade_phase_1_5.sql, "Locks" in its header).
 *
 * Its section 5 takes ACCESS EXCLUSIVE on tables players' requests read and
 * write: the settings, the plays and the data events. A first version
 * altered the host denylist before the plays, while a heartbeat locks its
 * play and then reads the denylist, so a heartbeat caught between the two
 * deadlocked with the file. Here each busy request is caught halfway, as it
 * can be in production: its first statements have run when the file
 * arrives and waits for it, and only then does the rest of the request run.
 * Both must finish: the request first, then the file once the request has
 * ended.
 *
 * The file is replayed whole, as the runner applies it (same lock_timeout),
 * in a transaction this test rolls back. On a database that already has it
 * every statement is idempotent; the ALTERs and the index take the locks
 * they took the first time, and the new table, which exists, no longer
 * locks what its foreign keys reference. The game, its player and the play
 * are committed, because a request in another transaction has to see them,
 * and deleted in a `finally`.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const MIGRATION = new URL(
  "../../db/migrations/0129_arcade_phase_1_5.sql",
  import.meta.url,
);

type Play = {
  owner: string;
  app: string;
  slug: string;
  player: string;
  instance: string;
  frame: string;
};

type Outcome = { ok: true } | { ok: false; code?: string; message: string };

function settle(work: Promise<unknown>): Promise<Outcome> {
  return work.then(
    () => ({ ok: true }) as const,
    (error: { code?: string; message: string }) => ({
      ok: false,
      code: error.code,
      message: error.message,
    }),
  );
}

/** Runs `body` in a transaction that commits, as the fixtures expect a Tx. */
async function committed<T>(body: (tx: Tx) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  let savepoint = 0;
  const tx: Tx = {
    query: async <R,>(sql: string, values?: unknown[]) =>
      (await client.query(sql, values as never)).rows as R[],
    attempt: async (sql, values) => {
      const name = `locks${savepoint++}`;
      await client.query(`savepoint ${name}`);
      try {
        await client.query(sql, values as never);
        await client.query(`release savepoint ${name}`);
        return null;
      } catch (error) {
        await client.query(`rollback to savepoint ${name}`);
        return (error as { code?: string }).code ?? "unknown";
      }
    },
    become: async () => {
      throw new Error("not used here");
    },
  };
  try {
    await client.query("begin");
    const result = await body(tx);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

/** A connection inside an open transaction; answers it and its backend. */
async function open(lockTimeout: string) {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query("begin");
  await client.query(
    `select set_config('lock_timeout', $1, true),
            set_config('statement_timeout', '120s', true)`,
    [lockTimeout],
  );
  return { client, pid };
}

/** Waits until `pid` is waiting on a lock that `holder` holds. */
async function waitsOn(watch: Client, pid: number, holder: number) {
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
  assert.fail(`the file (backend ${pid}) never waited on the request`);
}

/** The request's identity, as src/server/db/transaction-context.ts sets it. */
async function asPlayer(client: Client, player: string) {
  await client.query("set local role uloggd_authenticated");
  await client.query(
    `select set_config('uloggd.profile_id', $1, true),
            set_config('uloggd.mfa_verified', 'true', true),
            set_config('uloggd.passkey_verified', 'false', true)`,
    [player],
  );
}

type Request = {
  name: string;
  /**
   * What the request has already run when the file arrives: the reads or
   * row locks its function takes first, in its order. Run as the superuser;
   * a lock is the transaction's, whoever takes it.
   */
  first: (client: Client, play: Play) => Promise<void>;
  /** The request itself, as the route sends it for the player. */
  rest: (client: Client, play: Play) => Promise<void>;
};

const SETTINGS = "select 1 from private.arcade_settings s where s.id";
const READ_PLAY = "select 1 from public.arcade_plays p where p.id = $1";

const REQUESTS: Request[] = [
  {
    // touch_arcade_play: arcade_own_play locks the play row, then
    // arcade_play_state_json reads the game, the flags and the denylist.
    name: "a heartbeat",
    first: async (client, play) => {
      await client.query(`${READ_PLAY} for update`, [play.instance]);
    },
    rest: async (client, play) => {
      const { rows } = await client.query<{ state: { state: string } }>(
        "select public.touch_arcade_play($1, $2, 0) as state",
        [play.instance, play.frame],
      );
      assert.equal(rows[0].state.state, "ok");
    },
  },
  {
    // arcade_identity_claims: arcade_live_play reads the play, then the
    // game and the denylist; the request then writes the play.
    name: "an identity request",
    first: async (client, play) => {
      await client.query(READ_PLAY, [play.instance]);
    },
    rest: async (client, play) => {
      const { rows } = await client.query<{ claims: { iid: string } }>(
        "select public.arcade_identity_claims($1, 'nonce_0123456789abcdef') as claims",
        [play.instance],
      );
      assert.equal(rows[0].claims.iid, play.instance);
    },
  },
  {
    // grant_arcade_scopes: the settings, then the play (arcade_live_play),
    // then the grant, whose rename writes a data event.
    name: "a consent that renames",
    first: async (client, play) => {
      await client.query(SETTINGS);
      await client.query(READ_PLAY, [play.instance]);
    },
    rest: async (client, play) => {
      const { rows } = await client.query<{ answer: { nickname: string } }>(
        "select public.grant_arcade_scopes($1, array['identify'], 'Outro Nome', $2, $3) as answer",
        [play.instance, CONSENT, SHA],
      );
      assert.equal(rows[0].answer.nickname, "Outro Nome");
    },
  },
  {
    // launch_arcade_app: the settings first, then the game, the denylist
    // and a new play.
    name: "a launch",
    first: async (client) => {
      await client.query(SETTINGS);
    },
    rest: async (client, play) => {
      const { rows } = await client.query<{
        record: { instance_id: string };
      }>(
        "select public.launch_arcade_app('live', $1, 'desktop', 'pt-BR') as record",
        [play.slug],
      );
      assert.ok(rows[0].record.instance_id);
    },
  },
];

test(
  "0129 waits for a request caught halfway, and the request finishes: no circle",
  { skip },
  async (t) => {
    const sql = await readFile(MIGRATION, "utf8");
    const play = await committed(async (tx) => {
      const game = await liveGame(tx, {
        url: `https://${freshSlug("locks")}.example.com/play/`,
      });
      const player = await person(tx, 30);
      const record = await launch(tx, player, "live", game.slug);
      await consent(tx, record.instance_id);
      return {
        owner: game.owner,
        app: game.app,
        slug: game.slug,
        player,
        instance: record.instance_id,
        frame: record.frame_id,
      };
    });
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    try {
      for (const request of REQUESTS)
        await t.test(request.name, async () => {
          const req = await open("20s");
          const file = await open("8s");
          try {
            await request.first(req.client, play);
            const applying = settle(file.client.query(sql));
            await waitsOn(watch, file.pid, req.pid);
            await asPlayer(req.client, play.player);
            const answered = await settle(request.rest(req.client, play));
            await req.client.query("rollback");
            const applied = await applying;
            assert.deepEqual(answered, { ok: true }, `${request.name} failed`);
            assert.deepEqual(applied, { ok: true }, "the file failed");
          } finally {
            await req.client.query("rollback").catch(() => {});
            await file.client.query("rollback").catch(() => {});
            await req.client.end();
            await file.client.end();
          }
        });
    } finally {
      // Deleting the accounts takes the game with them; what outlives an
      // app on purpose (its data events, its origin claim, its retired
      // slug) is the test's own, and goes too.
      await watch.query(
        `delete from uloggd_auth."user" where id = any($1::uuid[])`,
        [[play.player, play.owner]],
      );
      for (const table of [
        "private.arcade_data_events",
        "private.arcade_origins",
        "private.arcade_retired_slugs",
      ])
        await watch.query(`delete from ${table} where app_id = $1`, [play.app]);
      await watch.end();
    }
  },
);
