import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Profile Studio layouts, as the real roles would meet them.
 *
 * The row holds two documents: a draft the owner autosaves while editing and a
 * published copy visitors see. The draft is the thing that must never leak,
 * since people experiment there, so every visitor path below asks for the
 * layout and checks that what comes back is the published copy or nothing.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const layout = (title: string, sections = 1, schema = 2) => ({
  schema,
  title,
  sections: Array.from({ length: sections }, (_, index) => ({
    id: `s${index}`,
    columns: [],
  })),
});

/** Back to the superuser with no identity, for fixtures. */
async function asSystem(tx: Tx) {
  await tx.query("reset role");
  await tx.query(
    "select set_config('uloggd.profile_id', '', true), set_config('uloggd.mfa_verified', 'false', true)",
  );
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

async function save(tx: Tx, document: unknown, expected: number) {
  const [row] = await tx.query<{ version: number; updated_at: Date }>(
    "select * from public.save_profile_layout($1::jsonb, $2)",
    [JSON.stringify(document), expected],
  );
  return row;
}

/** What `viewer` (null for anonymous) gets from the public read. */
async function seen(tx: Tx, target: string, viewer: string | null) {
  if (viewer) await tx.become("authenticated", viewer);
  else await tx.become("anon");
  const [row] = await tx.query<{ layout: { title?: string } | null }>(
    "select public.profile_layout($1) as layout",
    [target],
  );
  await asSystem(tx);
  return row.layout?.title ?? null;
}

test(
  "the owner saves with optimistic versions and conflicts are refused",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);

      const first = await save(tx, layout("one"), 0);
      assert.equal(first.version, 1);
      const second = await save(tx, layout("two"), 1);
      assert.equal(second.version, 2);

      // An autosave of an unchanged draft does not move the version, so it
      // cannot invalidate another editor for nothing.
      assert.equal((await save(tx, layout("two"), 2)).version, 2);

      // A stale editor is told the current version instead of overwriting.
      assert.deepEqual(
        await refusal(
          tx,
          "select * from public.save_profile_layout($1::jsonb, 1)",
          [JSON.stringify(layout("stale"))],
        ),
        { code: "55006", hint: "2" },
      );
    }),
);

test(
  "conflicts: a second first save, a save with no row, bad versions",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);

      assert.equal(
        await tx.attempt(
          "select * from public.save_profile_layout($1::jsonb, 3)",
          [JSON.stringify(layout("nothing yet"))],
        ),
        "55006",
        "saving over a layout that does not exist must conflict",
      );
      await save(tx, layout("one"), 0);
      assert.equal(
        await tx.attempt(
          "select * from public.save_profile_layout($1::jsonb, 0)",
          [JSON.stringify(layout("again"))],
        ),
        "55006",
        "expected 0 with a row present must conflict",
      );
      for (const bad of ["-1", "null"])
        assert.equal(
          await tx.attempt(
            `select * from public.save_profile_layout($1::jsonb, ${bad})`,
            [JSON.stringify(layout("bad"))],
          ),
          "22023",
        );
      assert.equal(
        await tx.attempt("select * from public.save_profile_layout(null, 1)"),
        "22023",
      );
    }),
);

test(
  "only the owner reaches the row, and nobody writes it directly",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      await save(tx, layout("secret draft"), 0);
      const own = await tx.query<{ draft: { title: string } }>(
        "select draft from public.profile_layouts where profile_id = $1",
        [owner],
      );
      assert.equal(own[0]?.draft.title, "secret draft");

      // Every direct write is refused, the owner's included: the version and
      // the rate limits live in the functions.
      for (const statement of [
        'insert into public.profile_layouts (profile_id, draft) values ($1, \'{"schema":2,"sections":[]}\')',
        'update public.profile_layouts set draft = \'{"schema":2,"sections":[]}\' where profile_id = $1',
        "delete from public.profile_layouts where profile_id = $1",
      ])
        assert.equal(await tx.attempt(statement, [owner]), "42501", statement);

      await tx.become("authenticated", stranger);
      assert.equal(
        (
          await tx.query(
            "select draft from public.profile_layouts where profile_id = $1",
            [owner],
          )
        ).length,
        0,
      );
      assert.equal(
        (await tx.query("select 1 from public.profile_layouts")).length,
        0,
        "a stranger sees some row of the table",
      );
      for (const statement of [
        'update public.profile_layouts set draft = \'{"schema":2,"sections":[]}\' where profile_id = $1',
        "delete from public.profile_layouts where profile_id = $1",
      ])
        assert.equal(await tx.attempt(statement, [owner]), "42501", statement);
      // Nothing published yet: the public read is the default for everyone,
      // and the stranger's own reset touches only the stranger.
      await tx.query("select public.reset_profile_layout()");
      await asSystem(tx);
      assert.equal(await seen(tx, owner, stranger), null);
      assert.equal(await seen(tx, owner, null), null);
      assert.equal(
        await seen(tx, owner, owner),
        null,
        "the public read handed back an unpublished draft",
      );

      await tx.become("anon");
      assert.equal(
        await tx.attempt("select draft from public.profile_layouts"),
        "42501",
      );
      for (const call of [
        'select * from public.save_profile_layout(\'{"schema":2,"sections":[]}\'::jsonb, 0)',
        "select * from public.publish_profile_layout(1)",
        "select public.reset_profile_layout()",
      ])
        assert.equal(await tx.attempt(call), "42501", call);

      // A signed-in role with no identity is refused by the functions too.
      await tx.become("authenticated");
      assert.equal(
        await tx.attempt(
          'select * from public.save_profile_layout(\'{"schema":2,"sections":[]}\'::jsonb, 0)',
        ),
        "42501",
      );
    }),
);

test(
  "publishing copies the draft, and visitors only ever see the published copy",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);

      assert.equal(
        await tx.attempt("select * from public.publish_profile_layout(1)"),
        "P0002",
      );
      await save(tx, layout("live"), 0);
      await save(tx, layout("live v2"), 1);
      assert.equal(
        await tx.attempt("select * from public.publish_profile_layout(1)"),
        "55006",
        "publishing a version the editor no longer shows",
      );
      const [published] = await tx.query<{
        version: number;
        published_at: Date;
      }>("select * from public.publish_profile_layout(2)");
      assert.equal(published.version, 2);
      assert.ok(published.published_at);

      // Keep editing after publishing: the draft moves, the public copy not.
      await save(tx, layout("work in progress"), 2);
      const [row] = await tx.query<{
        version: number;
        published_version: number;
        draft: { title: string };
        published: { title: string };
      }>(
        "select version, published_version, draft, published from public.profile_layouts",
      );
      assert.equal(row.version, 3);
      assert.equal(row.published_version, 2);
      assert.equal(row.draft.title, "work in progress");
      assert.equal(row.published.title, "live v2");
      await asSystem(tx);

      assert.equal(await seen(tx, owner, null), "live v2");
      assert.equal(await seen(tx, owner, stranger), "live v2");
      assert.equal(
        await seen(tx, owner, owner),
        "live v2",
        "the public read must give the owner the published copy too",
      );
    }),
);

test(
  "blocks either way, followers-only profiles and suspension hide the layout",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const blocker = await makeProfile(tx, { role: "USER" });
      const blocked = await makeProfile(tx, { role: "USER" });
      const follower = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      const moderator = await makeProfile(tx, { role: "ADMIN" });
      await tx.become("authenticated", owner);
      await save(tx, layout("public"), 0);
      await tx.query("select * from public.publish_profile_layout(1)");
      await asSystem(tx);

      await tx.query(
        `insert into public.blocks (blocker_id, blocked_id) values ($1, $2), ($3, $1)`,
        [owner, blocked, blocker],
      );
      await tx.query(
        `insert into public.follows (follower_id, following_id) values ($1, $2)`,
        [follower, owner],
      );
      assert.equal(await seen(tx, owner, blocked), null, "owner blocked them");
      assert.equal(await seen(tx, owner, blocker), null, "they blocked owner");
      assert.equal(await seen(tx, owner, stranger), "public");

      await tx.query(
        `update public.profiles set profile_visibility = 'FOLLOWERS' where id = $1`,
        [owner],
      );
      assert.equal(await seen(tx, owner, stranger), null);
      assert.equal(await seen(tx, owner, null), null);
      assert.equal(await seen(tx, owner, follower), "public");
      await tx.query(
        `update public.profiles set profile_visibility = 'EVERYONE' where id = $1`,
        [owner],
      );

      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, null, 'fixture', $2)`,
        [owner, moderator],
      );
      assert.equal(await seen(tx, owner, null), null);
      assert.equal(await seen(tx, owner, follower), null);
      assert.equal(await seen(tx, owner, stranger), null);

      // A suspended account changes nothing, through any of the functions.
      await tx.become("authenticated", owner);
      for (const call of [
        'select * from public.save_profile_layout(\'{"schema":2,"sections":[]}\'::jsonb, 1)',
        "select * from public.publish_profile_layout(1)",
        "select public.reset_profile_layout()",
      ])
        assert.equal(await tx.attempt(call), "42501", call);
    }),
);

test(
  "a session missing its required second factor cannot change the layout",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
        [owner],
      );
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          "select * from public.save_profile_layout($1::jsonb, 0)",
          [JSON.stringify(layout("no mfa"))],
        ),
        "42501",
      );
    }),
);

test(
  "the structural backstop refuses documents of the wrong shape or size",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      const refused: [string, unknown][] = [
        ["an array", [layout("x")]],
        ["a string", "layout"],
        ["no schema", { sections: [] }],
        ["a string schema", { schema: "2", sections: [] }],
        ["schema 0", { schema: 0, sections: [] }],
        ["schema 101", { schema: 101, sections: [] }],
        ["a fractional schema", { schema: 1.5, sections: [] }],
        ["no sections", { schema: 2 }],
        ["sections as an object", { schema: 2, sections: {} }],
        ["13 sections", layout("many", 13)],
        ["over 64 KB", { ...layout("big"), padding: "x".repeat(70_000) }],
      ];
      for (const [label, document] of refused)
        assert.equal(
          await tx.attempt(
            "select * from public.save_profile_layout($1::jsonb, 0)",
            [JSON.stringify(document)],
          ),
          "23514",
          label,
        );
      assert.equal((await save(tx, layout("twelve", 12), 0)).version, 1);
      assert.equal(
        (await save(tx, { ...layout("big"), padding: "x".repeat(60_000) }, 1))
          .version,
        2,
        "a document just under the ceiling must be accepted",
      );
      // A replica still on the previous build validates and writes schema 1
      // during a rolling deploy; the backstop takes it and every reader
      // upgrades it (`readStoredLayout`), so the deploy loses no save.
      assert.equal(
        (await save(tx, layout("previous build", 1, 1), 2)).version,
        3,
        "a schema 1 document must still be stored",
      );
    }),
);

test(
  "reset returns everyone to the default layout and is idempotent",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      await save(tx, layout("gone soon"), 0);
      await tx.query("select * from public.publish_profile_layout(1)");
      await tx.query("select public.reset_profile_layout()");
      await tx.query("select public.reset_profile_layout()");
      assert.equal(
        (await tx.query("select 1 from public.profile_layouts")).length,
        0,
      );
      await asSystem(tx);
      assert.equal(await seen(tx, owner, null), null);
      // After a reset the editor names version 0 again, and the new row
      // starts above the one that was dropped.
      await tx.become("authenticated", owner);
      assert.equal((await save(tx, layout("fresh"), 0)).version, 2);
    }),
);

test(
  "versions never repeat after a reset, so a tab open from before it conflicts",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      // Tab A loads the layout at version 3 and stays open.
      await save(tx, layout("a1"), 0);
      await save(tx, layout("a2"), 1);
      await save(tx, layout("a3"), 2);
      await tx.query("select * from public.publish_profile_layout(3)");

      // Tab B resets and saves three times. Before versions were remembered
      // these were 1, 2 and 3 again, and tab A's version 3 matched.
      await tx.query("select public.reset_profile_layout()");
      assert.equal((await save(tx, layout("b1"), 0)).version, 4);
      assert.equal((await save(tx, layout("b2"), 4)).version, 5);
      assert.equal((await save(tx, layout("b3"), 5)).version, 6);

      for (const [call, values] of [
        [
          "select * from public.save_profile_layout($1::jsonb, 3)",
          [JSON.stringify(layout("stale tab A"))],
        ],
        ["select * from public.publish_profile_layout(3)", undefined],
      ] as const)
        assert.deepEqual(
          await refusal(tx, call, values ? [...values] : undefined),
          { code: "55006", hint: "6" },
          call,
        );
      const [row] = await tx.query<{
        draft: { title: string };
        published: unknown;
        version: number;
      }>("select draft, published, version from public.profile_layouts");
      assert.equal(row.draft.title, "b3", "the stale save overwrote tab B");
      assert.equal(row.published, null, "the stale publish went live");
      assert.equal(row.version, 6);

      // A second reset keeps climbing, from wherever the last row stopped.
      await tx.query("select public.reset_profile_layout()");
      await tx.query("select public.reset_profile_layout()");
      assert.equal((await save(tx, layout("c1"), 0)).version, 7);
      assert.equal(
        await tx.attempt(
          "select * from public.save_profile_layout($1::jsonb, 6)",
          [JSON.stringify(layout("stale tab B"))],
        ),
        "55006",
      );

      // The remembered versions are nobody's to read or change.
      for (const statement of [
        "select * from private.profile_layout_retired_versions",
        "delete from private.profile_layout_retired_versions",
      ])
        assert.equal(await tx.attempt(statement), "42501", statement);
      await tx.become("anon");
      assert.equal(
        await tx.attempt(
          "select * from private.profile_layout_retired_versions",
        ),
        "42501",
      );
      await tx.query("reset role");
      await tx.query("set local role uloggd_backend");
      assert.equal(
        await tx.attempt(
          "select * from private.profile_layout_retired_versions",
        ),
        "42501",
      );
      await asSystem(tx);

      // Versions are per profile: a stranger's first layout is still 1.
      const stranger = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", stranger);
      assert.equal((await save(tx, layout("theirs"), 0)).version, 1);
    }),
);

test("deleting the account deletes its layout", { skip }, async () =>
  withRollback(async (tx) => {
    const owner = await makeProfile(tx, { role: "USER" });
    await tx.become("authenticated", owner);
    // A reset first, so there is a remembered version to delete as well.
    await save(tx, layout("before"), 0);
    await tx.query("select public.reset_profile_layout()");
    await save(tx, layout("mine"), 0);
    await asSystem(tx);
    await tx.query(`delete from uloggd_auth."user" where id = $1`, [owner]);
    for (const table of [
      "public.profile_layouts",
      "private.profile_layout_retired_versions",
    ])
      assert.equal(
        (
          await tx.query(`select 1 from ${table} where profile_id = $1`, [
            owner,
          ])
        ).length,
        0,
        table,
      );
  }),
);

test(
  "saves and publishes are rate limited with the retry in the hint",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      await save(tx, layout("v0"), 0);
      for (let index = 1; index < 240; index += 1)
        await save(tx, layout(`v${index}`), index);
      assert.equal(
        await tx.attempt(
          "select * from public.save_profile_layout($1::jsonb, 240)",
          [JSON.stringify(layout("one too many"))],
        ),
        "53400",
      );
      for (let index = 0; index < 60; index += 1)
        await tx.query("select * from public.publish_profile_layout(240)");
      const over = await refusal(
        tx,
        "select * from public.publish_profile_layout(240)",
      );
      assert.equal(over?.code, "53400");
      assert.ok(Number(over?.hint) > 0, "the retry seconds are in the hint");
    }),
);

test(
  "resets are rate limited too, and an empty reset still counts",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      await save(tx, layout("to reset"), 0);
      for (let index = 0; index < 30; index += 1)
        await tx.query("select public.reset_profile_layout()");
      const over = await refusal(tx, "select public.reset_profile_layout()");
      assert.equal(over?.code, "53400");
      assert.ok(Number(over?.hint) > 0, "the retry seconds are in the hint");
    }),
);
