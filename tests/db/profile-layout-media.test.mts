import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
 * Layout media, as the real roles would meet it.
 *
 * An image a person uploads for their Profile Studio layout is a row holding
 * a storage key; the layout names it by id. The owner lists and resolves
 * their own rows; a visitor resolves only the ids the published document
 * names, under the same rule as the layout itself. What must never happen is
 * an image placed in a draft becoming resolvable by anyone else before it is
 * published, so every visitor path below checks exactly which ids come back.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const key = (owner: string, prefix = "layout") =>
  `${prefix}/${owner}/${randomUUID()}.avif`;

/** A layout document naming `ids`; the database checks only its shape. */
const layout = (ids: string[], title = "layout") => ({
  schema: 2,
  title,
  sections: [{ id: "s0", columns: [], images: ids }],
});

/** Back to the superuser with no identity, for fixtures. */
async function asSystem(tx: Tx) {
  await tx.query("reset role");
  await tx.query(
    "select set_config('uloggd.profile_id', '', true), set_config('uloggd.mfa_verified', 'false', true)",
  );
}

async function asBackend(tx: Tx) {
  await asSystem(tx);
  await tx.query("set local role uloggd_backend");
}

/** The SQLSTATE and HINT of a refused call, inside a savepoint. */
async function refusal(tx: Tx, sql: string, values?: unknown[]) {
  await tx.query("savepoint refusal");
  try {
    await tx.query(sql, values);
    await tx.query("release savepoint refusal");
    return null;
  } catch (error) {
    await tx.query("rollback to savepoint refusal");
    const { code, hint } = error as { code?: string; hint?: string };
    return { code, hint };
  }
}

type MediaRow = {
  id: string;
  profile_id: string;
  storage_key: string;
  width: number;
  height: number;
  bytes: number;
  animated: boolean;
  created_at: Date;
};

/** Records an image for the current caller and returns its row. */
async function record(tx: Tx, owner: string, animated = false) {
  const [row] = await tx.query<MediaRow>(
    "select * from public.record_layout_media(key => $1, width => 800, height => 600, bytes => 12345, animated => $2)",
    [key(owner), animated],
  );
  return row;
}

async function save(tx: Tx, document: unknown, expected: number) {
  const [row] = await tx.query<{ version: number }>(
    "select * from public.save_profile_layout($1::jsonb, $2)",
    [JSON.stringify(document), expected],
  );
  return row.version;
}

async function inUse(tx: Tx, ids: string[]) {
  const rows = await tx.query<{ id: string; in_use: boolean }>(
    "select * from public.layout_media_in_use($1::text[]) order by id",
    [ids],
  );
  return Object.fromEntries(rows.map((row) => [row.id, row.in_use]));
}

/** The ids `viewer` (null for anonymous) resolves for `target`'s page. */
async function resolved(tx: Tx, target: string, viewer: string | null) {
  if (viewer) await tx.become("authenticated", viewer);
  else await tx.become("anon");
  const rows = await tx.query<{ id: string }>(
    "select id from public.profile_layout_media_for(target => $1::uuid) order by id",
    [target],
  );
  await asSystem(tx);
  return rows.map((row) => row.id).sort();
}

async function queued(tx: Tx, owner: string) {
  const rows = await tx.query<{ storage_key: string }>(
    "select storage_key from public.media_delete_queue where profile_id = $1 order by storage_key",
    [owner],
  );
  return rows.map((row) => row.storage_key);
}

test(
  "the owner records images up to the quota, and the sixteenth is refused",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const other = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);

      const first = await record(tx, owner, true);
      assert.match(first.id, /^[0-9A-Za-z]{8,24}$/);
      assert.equal(first.profile_id, owner);
      assert.equal(first.animated, true);
      assert.equal(first.width, 800);
      assert.equal(first.bytes, 12345);

      // The key must be the caller's own, under the layout prefix, and the
      // measurements must make sense.
      const bad: [string, string, unknown[]][] = [
        [
          "somebody else's key",
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(other)],
        ],
        [
          "an avatar key",
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(owner, "avatars")],
        ],
        [
          "a URL",
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [`https://cdn.imgchest.com/${randomUUID()}.avif`],
        ],
        [
          "no key",
          "select * from public.record_layout_media(null, 1, 1, 1)",
          [],
        ],
        [
          "no width",
          "select * from public.record_layout_media($1, 0, 1, 1)",
          [key(owner)],
        ],
        [
          "no bytes",
          "select * from public.record_layout_media($1, 1, 1, 0)",
          [key(owner)],
        ],
      ];
      for (const [label, sql, values] of bad)
        assert.equal(await tx.attempt(sql, values), "22023", label);
      assert.equal(
        await tx.attempt(
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [first.storage_key],
        ),
        "23505",
        "the same key twice",
      );

      for (let index = 1; index < 15; index += 1) await record(tx, owner);
      assert.deepEqual(
        await refusal(tx, "select public.claim_layout_media_slot()"),
        { code: "22023", hint: "quota_exceeded" },
      );
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(owner)],
        ),
        { code: "22023", hint: "quota_exceeded" },
      );
      const mine = await tx.query<{ id: string }>(
        "select id from public.profile_layout_media order by created_at desc",
      );
      assert.equal(mine.length, 15);

      // The quota is per profile: the other account starts at zero.
      await tx.become("authenticated", other);
      await tx.query("select public.claim_layout_media_slot()");
      await record(tx, other);
    }),
);

const MB = 1024 * 1024;

test(
  "the images together may hold 10 MB, and the one that would pass it is refused",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const other = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      const sized = (bytes: number) =>
        refusal(
          tx,
          "select * from public.record_layout_media($1, 800, 600, $2)",
          [key(owner), bytes],
        );

      assert.equal(await sized(6 * MB), null);
      // 6 + 5 is past the limit; the count (two images) is nowhere near
      // its own.
      assert.deepEqual(await sized(5 * MB), {
        code: "22023",
        hint: "quota_exceeded",
      });
      // Exactly 10 MB is allowed, one byte more is not.
      assert.equal(await sized(4 * MB), null);
      assert.deepEqual(await sized(1), {
        code: "22023",
        hint: "quota_exceeded",
      });
      const [held] = await tx.query<{ count: number; bytes: string }>(
        "select count(*)::int as count, sum(bytes)::text as bytes from public.profile_layout_media",
      );
      assert.deepEqual(held, { count: 2, bytes: String(10 * MB) });

      // Removing an image frees its bytes.
      const [smallest] = await tx.query<{ id: string }>(
        "select id from public.profile_layout_media order by bytes limit 1",
      );
      await tx.query("select public.remove_layout_media($1)", [smallest.id]);
      assert.equal(await sized(3 * MB), null);

      // The quota is per profile: the other account starts at zero.
      await tx.become("authenticated", other);
      await tx.query(
        "select * from public.record_layout_media($1, 800, 600, $2)",
        [key(other), 9 * MB],
      );
    }),
);

/**
 * The limits came down from 40 images and 100 MB to 15 and 10 MB. An account
 * that uploaded more under the old limits keeps every image (nothing is
 * deleted, and its layout keeps showing them), but it is full: a new slot and
 * a new record are both refused until removals bring it under, and then it
 * can add again up to the new limit and no further.
 */
test(
  "an account already over the new limits keeps its images and adds none until it is under",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const many = await makeProfile(tx, { role: "USER" });
      const heavy = await makeProfile(tx, { role: "USER" });
      // Rows written before the limit came down, as the old limits allowed.
      await asSystem(tx);
      await tx.query(
        `insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes)
         select $1::uuid, 'layout/' || $2::text || '/' || gen_random_uuid() || '.avif', 1, 1, 1000
           from generate_series(1, 20)`,
        [many, many],
      );
      await tx.query(
        `insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes)
         values ($1, $2, 1, 1, $4), ($1, $3, 1, 1, $4)`,
        [heavy, key(heavy), key(heavy), 15 * MB],
      );
      const full = { code: "22023", hint: "quota_exceeded" };

      // Twenty images: no slot, no record, and all twenty are still there.
      await tx.become("authenticated", many);
      assert.deepEqual(
        await refusal(tx, "select public.claim_layout_media_slot()"),
        full,
      );
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(many)],
        ),
        full,
      );
      const held = await tx.query<{ id: string }>(
        "select id from public.profile_layout_media order by created_at, id",
      );
      assert.equal(held.length, 20, "an image over the limit was deleted");

      // Down to fifteen is still full; down to fourteen takes exactly one.
      for (const row of held.slice(0, 5))
        await tx.query("select public.remove_layout_media($1)", [row.id]);
      assert.deepEqual(
        await refusal(tx, "select public.claim_layout_media_slot()"),
        full,
      );
      await tx.query("select public.remove_layout_media($1)", [held[5].id]);
      await tx.query("select public.claim_layout_media_slot()");
      await record(tx, many);
      assert.deepEqual(
        await refusal(tx, "select public.claim_layout_media_slot()"),
        full,
      );

      // Two images of 15 MB each: the count is fine, the bytes are not, so
      // even one byte more is refused and both images stay.
      await tx.become("authenticated", heavy);
      await tx.query("select public.claim_layout_media_slot()");
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(heavy)],
        ),
        full,
      );
      const big = await tx.query<{ id: string }>(
        "select id from public.profile_layout_media order by id",
      );
      assert.equal(big.length, 2);
      // Removing both brings it under; one more of 15 MB would still not fit.
      for (const row of big)
        await tx.query("select public.remove_layout_media($1)", [row.id]);
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.record_layout_media($1, 1, 1, $2)",
          [key(heavy), 15 * MB],
        ),
        full,
      );
      assert.equal(
        (
          await tx.query(
            "select * from public.record_layout_media($1, 1, 1, $2)",
            [key(heavy), 10 * MB],
          )
        ).length,
        1,
      );
    }),
);

test(
  "upload attempts are rate limited with the retry in the hint",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      for (let index = 0; index < 30; index += 1)
        await tx.query("select public.claim_layout_media_slot()");
      const over = await refusal(tx, "select public.claim_layout_media_slot()");
      assert.equal(over?.code, "53400");
      assert.ok(Number(over?.hint) > 0, "the retry seconds are in the hint");
      // A slot claimed without an upload behind it is still a slot spent;
      // recording itself is not limited, since the upload already was.
      await record(tx, owner);
    }),
);

test(
  "only the owner reads the rows, and nobody writes them directly",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      const mine = await record(tx, owner);
      assert.equal(
        (await tx.query("select 1 from public.profile_layout_media")).length,
        1,
      );
      for (const statement of [
        `insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes) values ($1, $2, 1, 1, 1)`,
        "update public.profile_layout_media set width = 2 where profile_id = $1 and storage_key <> $2",
        "delete from public.profile_layout_media where profile_id = $1 and storage_key <> $2",
      ])
        assert.equal(
          await tx.attempt(statement, [owner, key(owner)]),
          "42501",
          statement,
        );
      assert.equal(
        await tx.attempt(
          "select public.release_stale_layout_media()",
          undefined,
        ),
        "42501",
        "the sweep is the backend's alone",
      );

      await tx.become("authenticated", stranger);
      assert.equal(
        (await tx.query("select 1 from public.profile_layout_media")).length,
        0,
        "a stranger sees some row of the table",
      );
      assert.deepEqual(await inUse(tx, [mine.id]), {});
      assert.equal(
        (
          await tx.query("select public.remove_layout_media($1) as gone", [
            mine.id,
          ])
        )[0].gone,
        false,
      );
      for (const statement of [
        "update public.profile_layout_media set width = 2 where id = $1",
        "delete from public.profile_layout_media where id = $1",
      ])
        assert.equal(await tx.attempt(statement, [mine.id]), "42501");

      await tx.become("anon");
      assert.equal(
        await tx.attempt("select 1 from public.profile_layout_media"),
        "42501",
      );
      for (const call of [
        "select public.claim_layout_media_slot()",
        "select * from public.record_layout_media('x', 1, 1, 1)",
        "select public.remove_layout_media('x')",
        "select * from public.layout_media_in_use('{x}')",
        "select public.release_stale_layout_media()",
        "select public.media_is_referenced('x')",
      ])
        assert.equal(await tx.attempt(call), "42501", call);

      // A signed-in role with no identity is refused by the functions too.
      await tx.become("authenticated");
      for (const call of [
        "select public.claim_layout_media_slot()",
        "select * from public.record_layout_media('x', 1, 1, 1)",
        "select public.remove_layout_media('x')",
      ])
        assert.equal(await tx.attempt(call), "42501", call);
      assert.deepEqual(await inUse(tx, [mine.id]), {});
    }),
);

test(
  "an image the layout shows is refused unless forced, and a removal queues the key",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      const a = await record(tx, owner);
      const b = await record(tx, owner);
      const c = await record(tx, owner);
      // A is in the published copy only, B in the draft only, C nowhere.
      await save(tx, layout([a.id]), 0);
      await tx.query("select * from public.publish_profile_layout(1)");
      await save(tx, layout([b.id]), 1);
      assert.deepEqual(await inUse(tx, [a.id, b.id, c.id, "nope"]), {
        [a.id]: true,
        [b.id]: true,
        [c.id]: false,
      });

      for (const used of [a, b])
        assert.deepEqual(
          await refusal(tx, "select public.remove_layout_media(id => $1)", [
            used.id,
          ]),
          { code: "55006", hint: "in_use" },
        );
      const remove = async (id: string, force = false) =>
        (
          await tx.query<{ gone: boolean }>(
            "select public.remove_layout_media(id => $1, force => $2) as gone",
            [id, force],
          )
        )[0].gone;
      assert.equal(await remove(c.id), true);
      assert.equal(await remove(c.id), false, "removing it twice");
      assert.equal(await remove("nope"), false);
      assert.equal(await remove(a.id, true), true);
      assert.equal(await remove(b.id, true), true);

      // An id that is somebody else's answers false and changes nothing.
      await tx.become("authenticated", stranger);
      const theirs = await record(tx, stranger);
      await tx.become("authenticated", owner);
      assert.equal(await remove(theirs.id, true), false);
      await asSystem(tx);
      assert.deepEqual(
        await queued(tx, owner),
        [a, b, c].map((row) => row.storage_key).sort(),
      );
      assert.deepEqual(await queued(tx, stranger), []);
      // The cleanup worker asks before removing an object.
      await asBackend(tx);
      for (const [row, referenced] of [
        [a, false],
        [theirs, true],
      ] as const)
        assert.equal(
          (
            await tx.query<{ referenced: boolean }>(
              "select public.media_is_referenced($1) as referenced",
              [row.storage_key],
            )
          )[0].referenced,
          referenced,
        );
    }),
);

test(
  "visitors resolve only what the published layout names, under the profile's rules",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      const blocker = await makeProfile(tx, { role: "USER" });
      const blocked = await makeProfile(tx, { role: "USER" });
      const follower = await makeProfile(tx, { role: "USER" });
      const moderator = await makeProfile(tx, { role: "ADMIN" });

      await tx.become("authenticated", stranger);
      const theirs = await record(tx, stranger);
      await tx.become("authenticated", owner);
      const live = await record(tx, owner);
      const draftOnly = await record(tx, owner);
      const unplaced = await record(tx, owner);
      assert.equal(
        (await tx.query("select 1 from public.profile_layout_media")).length,
        3,
        "the owner resolves the draft from their own rows",
      );
      // Nothing published yet: nothing resolves, for anyone.
      await save(tx, layout([live.id, theirs.id]), 0);
      await asSystem(tx);
      assert.deepEqual(await resolved(tx, owner, null), []);
      assert.deepEqual(await resolved(tx, owner, owner), []);

      // Published: the live image, and not the stranger's image the document
      // also names, nor the one only the draft names since then.
      await tx.become("authenticated", owner);
      await tx.query("select * from public.publish_profile_layout(1)");
      await save(tx, layout([live.id, draftOnly.id, theirs.id]), 1);
      await asSystem(tx);
      assert.deepEqual(await resolved(tx, owner, null), [live.id]);
      assert.deepEqual(await resolved(tx, owner, stranger), [live.id]);
      assert.deepEqual(await resolved(tx, owner, owner), [live.id]);
      assert.deepEqual(await resolved(tx, randomUUID(), null), []);
      // The page and the API resolve the name (aliases included) before they
      // read the layout; there is no second lookup by name to keep in step
      // with that one.
      assert.equal(
        (
          await tx.query<{ present: boolean }>(
            "select to_regprocedure('public.profile_layout_media_for(text)') is not null as present",
          )
        )[0].present,
        false,
      );
      await tx.become("anon");
      const byId = await tx.query<{
        id: string;
        storage_key: string;
        width: number;
        animated: boolean;
      }>("select * from public.profile_layout_media_for(target => $1::uuid)", [
        owner,
      ]);
      assert.deepEqual(byId, [
        {
          id: live.id,
          storage_key: live.storage_key,
          width: 800,
          height: 600,
          animated: false,
        },
      ]);
      await asSystem(tx);
      void unplaced;

      await tx.query(
        `insert into public.blocks (blocker_id, blocked_id) values ($1, $2), ($3, $1)`,
        [owner, blocked, blocker],
      );
      await tx.query(
        `insert into public.follows (follower_id, following_id) values ($1, $2)`,
        [follower, owner],
      );
      assert.deepEqual(await resolved(tx, owner, blocked), []);
      assert.deepEqual(await resolved(tx, owner, blocker), []);
      assert.deepEqual(await resolved(tx, owner, stranger), [live.id]);

      await tx.query(
        `update public.profiles set profile_visibility = 'FOLLOWERS' where id = $1`,
        [owner],
      );
      assert.deepEqual(await resolved(tx, owner, stranger), []);
      assert.deepEqual(await resolved(tx, owner, null), []);
      assert.deepEqual(await resolved(tx, owner, follower), [live.id]);
      assert.deepEqual(await resolved(tx, owner, owner), [live.id]);
      await tx.query(
        `update public.profiles set profile_visibility = 'EVERYONE' where id = $1`,
        [owner],
      );

      // Suspended: the page is gone for everyone but its owner, as the
      // layout itself is.
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, null, 'fixture', $2)`,
        [owner, moderator],
      );
      assert.deepEqual(await resolved(tx, owner, null), []);
      assert.deepEqual(await resolved(tx, owner, follower), []);
      assert.deepEqual(await resolved(tx, owner, stranger), []);
      assert.deepEqual(await resolved(tx, owner, owner), [live.id]);
    }),
);

test(
  "the stale sweep removes only unplaced images older than seven days",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      const inPublished = await record(tx, owner);
      const inDraft = await record(tx, owner);
      const oldUnplaced = await record(tx, owner);
      const newUnplaced = await record(tx, owner);
      await save(tx, layout([inPublished.id]), 0);
      await tx.query("select * from public.publish_profile_layout(1)");
      await save(tx, layout([inDraft.id]), 1);
      await asSystem(tx);
      await tx.query(
        "update public.profile_layout_media set created_at = now() - interval '8 days' where id = any($1::text[])",
        [[inPublished.id, inDraft.id, oldUnplaced.id]],
      );

      await asBackend(tx);
      const sweep = async () =>
        (
          await tx.query<{ removed: number }>(
            "select public.release_stale_layout_media() as removed",
          )
        )[0].removed;
      assert.equal(await sweep(), 1);
      assert.equal(await sweep(), 0, "a second sweep finds nothing");
      await asSystem(tx);
      const left = await tx.query<{ id: string }>(
        "select id from public.profile_layout_media where profile_id = $1 order by id",
        [owner],
      );
      assert.deepEqual(
        left.map((row) => row.id).sort(),
        [inPublished.id, inDraft.id, newUnplaced.id].sort(),
      );
      assert.deepEqual(await queued(tx, owner), [oldUnplaced.storage_key]);
    }),
);

test(
  "deleting the account deletes its images and queues their keys",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      const one = await record(tx, owner);
      const two = await record(tx, owner);
      await save(tx, layout([one.id]), 0);
      await asSystem(tx);
      await tx.query(`delete from uloggd_auth."user" where id = $1`, [owner]);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.profile_layout_media where profile_id = $1",
            [owner],
          )
        ).length,
        0,
      );
      assert.deepEqual(
        await queued(tx, owner),
        [one.storage_key, two.storage_key].sort(),
      );
    }),
);

test(
  "suspended accounts and sessions owing a second factor cannot change the gallery",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const suspended = await makeProfile(tx, { role: "USER" });
      const owing = await makeProfile(tx, { role: "USER" });
      const moderator = await makeProfile(tx, { role: "ADMIN" });
      await tx.become("authenticated", suspended);
      const before = await record(tx, suspended);
      await asSystem(tx);
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, null, 'fixture', $2)`,
        [suspended, moderator],
      );
      await tx.become("authenticated", suspended);
      for (const [call, values] of [
        ["select public.claim_layout_media_slot()", []],
        [
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(suspended)],
        ],
        ["select public.remove_layout_media($1, true)", [before.id]],
      ] as const)
        assert.equal(await tx.attempt(call, [...values]), "42501", call);

      await asSystem(tx);
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
        [owing],
      );
      await tx.become("authenticated", owing);
      assert.equal(
        await tx.attempt(
          "select * from public.record_layout_media($1, 1, 1, 1)",
          [key(owing)],
        ),
        "42501",
      );
    }),
);

test(
  "the layout prefix is accepted by the queue and the migration ledger",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.query(
        "insert into public.media_delete_queue (storage_key, profile_id) values ($1, $2)",
        [key(owner), owner],
      );
      assert.equal(
        await tx.attempt(
          "insert into public.media_delete_queue (storage_key, profile_id) values ($1, $2)",
          [key(owner, "other"), owner],
        ),
        "23514",
        "an unknown prefix is still refused",
      );
      await tx.query(
        "insert into public.media_migrations (profile_id, kind, legacy_url, storage_key) values ($1, 'layout', 'https://cdn.imgchest.com/x', $2)",
        [owner, key(owner)],
      );
    }),
);

/**
 * The stale sweep and an account deletion at the same moment. The deletion
 * holds the profile row from its first step and takes the images in its
 * cascade; the sweep takes the profile row, shared, before any image of
 * that profile. Both go through; the sweep finds the account gone.
 */
async function connect(role?: "backend") {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query(
    "begin; set local statement_timeout = '30s'; set local lock_timeout = '20s'",
  );
  if (role === "backend") await client.query("set local role uloggd_backend");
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

async function waitingAt(watch: Client, pid: number) {
  const { rows } = await watch.query<{ relname: string }>(
    `select c.relname
       from pg_locks l
       join pg_class c on c.oid = l.relation
      where l.pid = $1 and l.locktype = 'tuple' and l.granted`,
    [pid],
  );
  return rows.map((row) => row.relname);
}

test(
  "the stale sweep waits for an account deletion at the profile row, and both finish",
  { skip },
  async () => {
    const setup = new Client({ connectionString: DATABASE_URL });
    await setup.connect();
    const owner = randomUUID();
    const keys = [key(owner), key(owner)];
    const sessions: Client[] = [];
    try {
      await setup.query(
        `insert into uloggd_auth."user" (id, name, email, email_verified)
         values ($1, '', $2, true)`,
        [owner, `layout-media-${owner}@uloggd.invalid`],
      );
      for (const storageKey of keys)
        await setup.query(
          `insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes, created_at)
           values ($1, $2, 1, 1, 1, now() - interval '8 days')`,
          [owner, storageKey],
        );
      // A row the deletion's cascade reaches: held by a third connection, it
      // parks the deletion with the profile row taken.
      await setup.query(
        `insert into public.ignored_games (profile_id, igdb_id, game_slug)
         values ($1, 6903, 'layout-media-gate')`,
        [owner],
      );

      const gate = await connect();
      const deletion = await connect();
      const sweep = await connect("backend");
      sessions.push(gate.client, deletion.client, sweep.client);
      await gate.client.query(
        "select 1 from public.ignored_games where profile_id = $1 for update",
        [owner],
      );
      const deleted = deletion.client
        .query(`delete from uloggd_auth."user" where id = $1`, [owner])
        .then(
          () => ({ ok: true }) as const,
          (error: { code?: string; message: string }) => ({
            ok: false,
            code: error.code,
            message: error.message,
          }),
        );
      await blockedBy(setup, deletion.pid, gate.pid);

      const swept = sweep.client
        .query<{ removed: number }>(
          "select public.release_stale_layout_media() as removed",
        )
        .then(
          (result) => ({ ok: true, removed: result.rows[0].removed }) as const,
          (error: { code?: string; message: string }) => ({
            ok: false,
            code: error.code,
            message: error.message,
          }),
        );
      await blockedBy(setup, sweep.pid, deletion.pid);
      assert.deepEqual(
        await waitingAt(setup, sweep.pid),
        ["profiles"],
        "the sweep must wait at the profile row, not at an image",
      );

      await gate.client.query("rollback");
      const deletionOutcome = await deleted;
      await deletion.client.query(deletionOutcome.ok ? "commit" : "rollback");
      const sweepOutcome = await swept;
      await sweep.client.query(sweepOutcome.ok ? "commit" : "rollback");
      assert.deepEqual(deletionOutcome, { ok: true });
      assert.deepEqual(sweepOutcome, { ok: true, removed: 0 });

      const { rows } = await setup.query<{ rows: number; queued: number }>(
        `select (select count(*)::int from public.profile_layout_media where profile_id = $1) as rows,
                (select count(*)::int from public.media_delete_queue where storage_key = any($2::text[])) as queued`,
        [owner, keys],
      );
      assert.deepEqual(rows[0], { rows: 0, queued: 2 });
    } finally {
      for (const client of sessions) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      await setup.query(`delete from uloggd_auth."user" where id = $1`, [
        owner,
      ]);
      await setup.query(
        "delete from public.media_delete_queue where storage_key = any($1::text[])",
        [keys],
      );
      await setup.end();
    }
  },
);

/**
 * Two uploads of the same account finishing at the same moment, each of
 * which fits on its own and both of which do not. The server's own size check
 * sees neither, since neither has committed; the first takes the profile row,
 * the second waits for it, then counts the first and is refused.
 */
test(
  "two uploads racing near 10 MB: the second waits at the profile row and is refused",
  { skip },
  async () => {
    const setup = new Client({ connectionString: DATABASE_URL });
    await setup.connect();
    const owner = randomUUID();
    const seeded = key(owner);
    const racing = [key(owner), key(owner)];
    const sessions: Client[] = [];
    try {
      await setup.query(
        `insert into uloggd_auth."user" (id, name, email, email_verified)
         values ($1, '', $2, true)`,
        [owner, `layout-quota-${owner}@uloggd.invalid`],
      );
      await setup.query(
        `insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes)
         values ($1, $2, 1, 1, $3)`,
        [owner, seeded, 9 * MB],
      );

      const signedIn = async () => {
        const session = await connect();
        sessions.push(session.client);
        await session.client.query("set local role uloggd_authenticated");
        await session.client.query(
          "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
          [owner],
        );
        return session;
      };
      const upload = (client: Client, storageKey: string) =>
        client
          .query(
            "select id from public.record_layout_media($1, 800, 600, $2)",
            [storageKey, (3 * MB) / 4],
          )
          .then(
            () => ({ ok: true }) as const,
            (error: { code?: string; hint?: string }) => ({
              ok: false,
              code: error.code,
              hint: error.hint,
            }),
          );

      const first = await signedIn();
      const second = await signedIn();
      // 9 + 0.75 = 9.75 MB fits; 9 + 0.75 + 0.75 is past 10 MB.
      assert.deepEqual(await upload(first.client, racing[0]), { ok: true });
      const late = upload(second.client, racing[1]);
      await blockedBy(setup, second.pid, first.pid);
      await first.client.query("commit");
      assert.deepEqual(await late, {
        ok: false,
        code: "22023",
        hint: "quota_exceeded",
      });
      await second.client.query("rollback");

      const { rows } = await setup.query<{ count: number; bytes: string }>(
        `select count(*)::int as count, sum(bytes)::text as bytes
           from public.profile_layout_media where profile_id = $1`,
        [owner],
      );
      assert.deepEqual(rows[0], {
        count: 2,
        bytes: String(9 * MB + (3 * MB) / 4),
      });
    } finally {
      for (const client of sessions) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      await setup.query(`delete from uloggd_auth."user" where id = $1`, [
        owner,
      ]);
      await setup.query(
        "delete from public.media_delete_queue where storage_key = any($1::text[])",
        [[seeded, ...racing]],
      );
      await setup.end();
    }
  },
);
