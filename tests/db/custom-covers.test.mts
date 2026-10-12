import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
 * Custom covers and media addresses (db/migrations/0120_custom_cover_hardening.sql,
 * 0121_media_reference_printable.sql and 0122_custom_cover_cleanup.sql).
 *
 * A custom cover and a screenshot's address are drawn for other people, in
 * places that put them inside a CSS `url("...")`, where a form feed or a
 * line break after a trusted prefix ends the string and lets the rest become
 * style. These check, as the roles that would try it, that such a value
 * cannot be stored any more, and that what was stored before stays usable.
 * The last two check how the three files lock: each one commits on its own
 * and locks one side, so none of them can hold a library read up behind a
 * wait for another table, or close a cycle with an account deletion.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
const IGDB = "https://images.igdb.com/igdb/image/upload";
const LEGACY = "https://cdn.imgchest.com/files";
const MIGRATIONS = {
  "0120": "db/migrations/0120_custom_cover_hardening.sql",
  "0121": "db/migrations/0121_media_reference_printable.sql",
  "0122": "db/migrations/0122_custom_cover_cleanup.sql",
} as const;

/** Back to the superuser with no identity, for fixtures. */
async function asSystem(tx: Tx) {
  await tx.query("reset role");
  await tx.query(
    "select set_config('uloggd.profile_id', '', true), set_config('uloggd.mfa_verified', 'false', true)",
  );
}

const setCover = (tx: Tx, cover: string | null, game = 9101) =>
  tx.attempt(
    "select public.set_game_custom_cover(game_id => $1, game_slug => 'cover-game', cover_url => $2)",
    [game, cover],
  );

async function storedCover(tx: Tx, owner: string, game = 9101) {
  const [row] = await tx.query<{ custom_cover_url: string | null }>(
    "select custom_cover_url from public.user_games where profile_id = $1 and igdb_id = $2",
    [owner, game],
  );
  return row?.custom_cover_url;
}

test(
  "a custom cover is an IGDB image address in the shape the app builds",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);

      // What the game page offers (`imageUrl` in src/integrations/igdb),
      // the placeholder of a game without a cover, and the ids the browser
      // tests use.
      for (const cover of [
        `${IGDB}/t_cover_big/co1xlp.jpg`,
        `${IGDB}/t_cover_big/nocover.png`,
        `${IGDB}/t_original/sc6abc.jpg`,
        `${IGDB}/t_1080p/ar1x2y.jpg`,
        `${IGDB}/t_thumb/co2l7a.jpg`,
        `${IGDB}/t_logo_med/cl1abc.png`,
        `${IGDB}/t_cover_big/e2e-custom.jpg`,
      ]) {
        assert.equal(await setCover(tx, cover), null, cover);
        assert.equal(await storedCover(tx, owner), cover);
      }
      assert.equal(
        await setCover(tx, `${IGDB}/t_cover_big/co1xlp.jpg  `),
        null,
      );
      assert.equal(
        await storedCover(tx, owner),
        `${IGDB}/t_cover_big/co1xlp.jpg`,
        "trailing spaces are trimmed, as before",
      );

      for (const cover of [
        // The shape of the attack: a form feed right after the trusted prefix.
        "https://images.igdb.com/\f);position:fixed;inset:0;background:url(https://evil.test/x.png",
        `${IGDB}/t_cover_big/co1\f.jpg`,
        `${IGDB}/t_cover_big/co1.jpg\n`,
        `${IGDB}/t_cover_big/co1\r.jpg`,
        `${IGDB}/t_cover_big/co\t1.jpg`,
        `${IGDB}/t_cover_big/co1\u007f.jpg`,
        `${IGDB}/t_cover_big/co1\u0085.jpg`,
        `${IGDB}/t_cover_big/co1".jpg`,
        `${IGDB}/t_cover_big/co1\\.jpg`,
        `${IGDB}/t_cover_big/co 1.jpg`,
        `${IGDB}/t_cover_big/../co1.jpg`,
        `${IGDB}/t_cover_big/co1.jpg/x.jpg`,
        `${IGDB}/t_cover_big/co1.jpg?x=1`,
        `${IGDB}/t_cover_big/co1.jpg#x`,
        `${IGDB}/t_huge/co1.jpg`,
        `${IGDB}/t_cover_big/co1.svg`,
        `${IGDB}/t_cover_big/${"a".repeat(65)}.jpg`,
        "https://images.igdb.com.evil.test/igdb/image/upload/t_cover_big/co1.jpg",
        "http://images.igdb.com/igdb/image/upload/t_cover_big/co1.jpg",
        "https://images.igdb.com/",
        `${LEGACY}/cover.jpg`,
        "",
        null,
      ])
        assert.equal(await setCover(tx, cover), "22023", JSON.stringify(cover));
      assert.equal(
        await storedCover(tx, owner),
        `${IGDB}/t_cover_big/co1xlp.jpg`,
        "a refusal changed the stored cover",
      );

      // Nobody else may call it, and a signed-in role needs an identity.
      await tx.become("anon");
      assert.equal(await setCover(tx, `${IGDB}/t_cover_big/co1.jpg`), "42501");
      await tx.become("authenticated");
      assert.equal(await setCover(tx, `${IGDB}/t_cover_big/co1.jpg`), "42501");
    }),
);

test("a suspended account cannot set a custom cover", { skip }, async () =>
  withRollback(async (tx) => {
    const suspended = await makeProfile(tx, { role: "USER" });
    const moderator = await makeProfile(tx, { role: "ADMIN" });
    await tx.query(
      `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, null, 'fixture', $2)`,
      [suspended, moderator],
    );
    await tx.become("authenticated", suspended);
    assert.equal(await setCover(tx, `${IGDB}/t_cover_big/co1xlp.jpg`), "42501");
  }),
);

test(
  "no writer stores a control character in a custom cover, and older covers stay editable",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      await tx.become("authenticated", owner);
      assert.equal(await setCover(tx, `${IGDB}/t_cover_big/co1xlp.jpg`), null);

      // The owner may write the row directly under RLS; the table refuses.
      for (const cover of [
        "https://images.igdb.com/\fposition:fixed",
        "https://images.igdb.com/x\u0085y",
      ])
        assert.equal(
          await tx.attempt(
            "update public.user_games set custom_cover_url = $1 where profile_id = $2 and igdb_id = 9101",
            [cover, owner],
          ),
          "23514",
          JSON.stringify(cover),
        );
      // So does the superuser.
      await asSystem(tx);
      assert.equal(
        await tx.attempt(
          `insert into public.user_games (profile_id, igdb_id, game_slug, custom_cover_url)
           values ($1, 9102, 'cover-game', $2)`,
          [owner, "https://images.igdb.com/\nx"],
        ),
        "23514",
      );

      // A cover stored before the strict shape, printable but not in it,
      // stays, and the rest of the row can still change.
      const older =
        "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.webp";
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug, custom_cover_url)
         values ($1, 9103, 'older-game', $2)`,
        [owner, older],
      );
      await tx.become("authenticated", owner);
      await tx.query(
        "update public.user_games set quick_rating = 80 where profile_id = $1 and igdb_id = 9103",
        [owner],
      );
      assert.equal(await storedCover(tx, owner, 9103), older);
    }),
);

test(
  "0120 checks every new cover at once; 0122 clears the stored ones holding a control character, and nothing else",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const [added, cleanup] = await Promise.all([
        readFile(MIGRATIONS["0120"], "utf8"),
        readFile(MIGRATIONS["0122"], "utf8"),
      ]);
      // Back to the table as it was before 0120, holding what a client could
      // store then.
      await tx.query(
        "alter table public.user_games drop constraint user_games_custom_cover_printable",
      );
      const owner = await makeProfile(tx, { role: "USER" });
      const covers = {
        9201: "https://images.igdb.com/\f);position:fixed;inset:0",
        9202: "https://images.igdb.com/x\u0085y",
        9203: "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.webp",
        9204: `${IGDB}/t_cover_big/co1xlp.jpg`,
      };
      for (const [game, cover] of Object.entries(covers))
        await tx.query(
          `insert into public.user_games (profile_id, igdb_id, game_slug, custom_cover_url, updated_at)
           values ($1, $2, 'cleanup-game', $3, '2025-01-01T00:00:00Z')`,
          [owner, Number(game), cover],
        );
      const stored = async () =>
        (
          await tx.query<{
            igdb_id: number;
            custom_cover_url: string | null;
            updated_at: Date;
          }>(
            "select igdb_id, custom_cover_url, updated_at from public.user_games where profile_id = $1 order by igdb_id",
            [owner],
          )
        ).map((row) => [
          row.igdb_id,
          row.custom_cover_url,
          row.updated_at.toISOString(),
        ]);
      const validated = async () =>
        (
          await tx.query<{ convalidated: boolean }>(
            `select convalidated from pg_constraint
              where conrelid = 'public.user_games'::regclass
                and conname = 'user_games_custom_cover_printable'`,
          )
        )[0]?.convalidated;
      const before = await stored();

      // 0120 reads nothing that is stored, and from its commit on refuses a
      // new value with a control character, so none can appear between it
      // and the cleanup.
      await tx.query(added);
      assert.equal(await validated(), false);
      assert.deepEqual(await stored(), before);
      assert.equal(
        await tx.attempt(
          `insert into public.user_games (profile_id, igdb_id, game_slug, custom_cover_url)
           values ($1, 9205, 'cleanup-game', $2)`,
          [owner, "https://images.igdb.com/\nx"],
        ),
        "23514",
      );

      await tx.query(cleanup);
      const at = "2025-01-01T00:00:00.000Z";
      assert.deepEqual(
        await stored(),
        [
          [9201, null, at],
          [9202, null, at],
          [9203, covers[9203], at],
          [9204, covers[9204], at],
        ],
        "only the covers holding a control character go, and no game moves in the library's order",
      );
      assert.equal(await validated(), true);
    }),
);

/** A connection of its own, inside a transaction, and its backend pid. */
async function session() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  const {
    rows: [{ pid }],
  } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
  await client.query(
    "begin; set local statement_timeout = '30s'; set local lock_timeout = '20s'",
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
    await new Promise((resolve) => setTimeout(resolve, 25));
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

test(
  "0120, 0121 and 0122 each lock one side only, and 0121 and 0122 keep readers going",
  { skip },
  async () => {
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    const sessions: Client[] = [];
    try {
      const media = [
        "developer_apps",
        "diary_entry_images",
        "profiles",
        "screenshots",
      ];
      const expected = {
        // A catalogue change: the strongest lock, for no scan, alone.
        "0120": ["user_games AccessExclusiveLock"],
        // The triggers: writers of the four tables wait, readers do not.
        "0121": media.map((table) => `${table} ShareRowExclusiveLock`),
        // The cleanup and the validation: nobody waits but DDL and VACUUM.
        "0122": [
          "user_games RowExclusiveLock",
          "user_games ShareUpdateExclusiveLock",
        ],
      };
      for (const [version, locks] of Object.entries(expected)) {
        const step = await session();
        sessions.push(step.client);
        await step.client.query(
          await readFile(
            MIGRATIONS[version as keyof typeof MIGRATIONS],
            "utf8",
          ),
        );
        assert.deepEqual(
          await tableLocks(watch, step.pid),
          { held: locks, waiting: [] },
          version,
        );
        if (version === "0121")
          for (const table of media) {
            assert.equal(await grants(table, "access share"), true, table);
            // Every foreign key check, and SELECT ... FOR UPDATE.
            assert.equal(await grants(table, "row share"), true, table);
            assert.equal(await grants(table, "row exclusive"), false, table);
          }
        if (version === "0122")
          for (const mode of ["access share", "row share", "row exclusive"])
            assert.equal(await grants("user_games", mode), true, mode);
        await step.client.query("rollback");
      }
    } finally {
      for (const client of sessions) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      await watch.end();
    }
  },
);

/**
 * An account deletion holds `profiles` from its first step and then the
 * tables its cascade reaches, `user_games` and the media tables among them.
 * Held open here, it is every moment of a real one at once. 0121 must wait
 * for it at `profiles` holding nothing, so the deletion can never wait for
 * 0121 in turn; 0120 waits at `user_games` holding nothing; 0122 does not
 * wait at all.
 */
test(
  "an account deletion in progress cannot close a cycle with 0120, 0121 or 0122",
  { skip },
  async () => {
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    const owner = randomUUID();
    const sessions: Client[] = [];
    const open = async () => {
      const opened = await session();
      sessions.push(opened.client);
      return opened;
    };
    try {
      await watch.query(
        `insert into uloggd_auth."user" (id, name, email, email_verified)
         values ($1, '', $2, true)`,
        [owner, `custom-covers-${owner}@uloggd.invalid`],
      );
      const sql = {
        "0120": await readFile(MIGRATIONS["0120"], "utf8"),
        "0121": await readFile(MIGRATIONS["0121"], "utf8"),
        "0122": await readFile(MIGRATIONS["0122"], "utf8"),
      };
      const deleting = async () => {
        const deletion = await open();
        await deletion.client.query(
          `delete from uloggd_auth."user" where id = $1`,
          [owner],
        );
        const { held } = await tableLocks(watch, deletion.pid);
        for (const table of ["profiles", "user_games", "screenshots"])
          assert.ok(
            held.includes(`${table} RowExclusiveLock`),
            `the deletion holds ${table}`,
          );
        return deletion;
      };
      const settle = (pending: Promise<unknown>) =>
        pending.then(
          () => ({ ok: true }) as const,
          (error: { code?: string; message: string }) => ({
            ok: false,
            code: error.code,
            message: error.message,
          }),
        );

      for (const [version, at] of [
        ["0121", "profiles ShareRowExclusiveLock"],
        ["0120", "user_games AccessExclusiveLock"],
      ] as const) {
        const deletion = await deleting();
        const step = await open();
        const done = settle(step.client.query(sql[version]));
        assert.deepEqual(
          await queued(watch, step.pid),
          { held: [], waiting: [at] },
          `${version} must wait at ${at.split(" ")[0]} holding no table`,
        );
        await deletion.client.query("rollback");
        assert.deepEqual(await done, { ok: true }, version);
        await step.client.query("rollback");
      }

      const deletion = await deleting();
      const step = await open();
      await step.client.query("set local lock_timeout = '2s'");
      assert.deepEqual(
        await settle(step.client.query(sql["0122"])),
        { ok: true },
        "0122 runs beside the deletion's cascade without waiting",
      );
      await step.client.query("rollback");
      await deletion.client.query("rollback");
    } finally {
      for (const client of sessions) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      await watch.query(`delete from uloggd_auth."user" where id = $1`, [
        owner,
      ]);
      await watch.end();
    }
  },
);

test(
  "a new or changed media address never holds a control character; stored ones stay usable",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const dirty = (name: string) => `${LEGACY}/${name}\f.webp`;

      // Screenshots: a legacy address is still accepted, a control character
      // in a new or changed one is not, whoever writes it.
      const shot = (url: string) =>
        tx.attempt(
          `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
           values ($1, 9301, 'shot-game', 800, 600, $2)`,
          [owner, url],
        );
      assert.equal(await shot(dirty("shot")), "22023");
      assert.equal(await shot(`${LEGACY}/x\u0085y.webp`), "22023");
      assert.equal(await shot(`${LEGACY}/clean.webp`), null);
      assert.equal(
        await tx.attempt(
          "update public.screenshots set image_url = $1 where profile_id = $2",
          [dirty("changed"), owner],
        ),
        "22023",
      );

      // One stored before the rule: its owner can still edit it, and a
      // moderator can still remove it.
      const moderator = await makeProfile(tx, { role: "MODERATOR" });
      await tx.query(
        "alter table public.screenshots disable trigger media_reference_printable",
      );
      const [old] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 9302, 'shot-game', 800, 600, $2) returning id`,
        [owner, dirty("old")],
      );
      await tx.query(
        "alter table public.screenshots enable trigger media_reference_printable",
      );
      await tx.become("authenticated", owner);
      await tx.query(
        "update public.screenshots set description = 'still mine', updated_at = now() where id = $1",
        [old.id],
      );
      await tx.become("authenticated", moderator);
      const [{ removed }] = await tx.query<{ removed: boolean }>(
        "select public.moderate_screenshot($1, 'fixture') as removed",
        [old.id],
      );
      assert.equal(removed, true);
      await asSystem(tx);

      // Journal images.
      const [entry] = await tx.query<{ id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug)
         values ($1, 9303, 'journal-game') returning id`,
        [owner],
      );
      const journal = (url: string) =>
        tx.attempt(
          `insert into public.diary_entry_images (entry_id, profile_id, width, height, image_url)
           values ($1, $2, 800, 600, $3)`,
          [entry.id, owner, url],
        );
      assert.equal(await journal(dirty("journal")), "22023");
      assert.equal(await journal(`${LEGACY}/journal.webp`), null);

      // An app's icon, which its owner may write directly.
      await tx.become("authenticated", owner);
      const [app] = await tx.query<{ id: string }>(
        "select id from public.create_developer_app('Printable', '')",
      );
      const icon = (url: string) =>
        tx.attempt(
          "update public.developer_apps set icon_url = $1 where id = $2",
          [url, app.id],
        );
      assert.equal(await icon(dirty("icon")), "22023");
      assert.equal(await icon(`${LEGACY}/icon.webp`), null);
      await asSystem(tx);

      // Profile images: putting back an address from the history is refused
      // when it holds a control character, and so is a direct write.
      await tx.query(
        `insert into public.profile_image_history (profile_id, kind, image_url)
         values ($1, 'BANNER', $2), ($1, 'BANNER', $3)`,
        [owner, dirty("banner"), `${LEGACY}/banner.webp`],
      );
      assert.equal(
        await tx.attempt(
          "select public.replace_profile_media($1, 'banner', $2, true)",
          [owner, dirty("banner")],
        ),
        "22023",
      );
      await tx.query(
        "select public.replace_profile_media($1, 'banner', $2, true)",
        [owner, `${LEGACY}/banner.webp`],
      );
      assert.equal(
        await tx.attempt(
          "update public.profiles set avatar_url = $1 where id = $2",
          [`${LEGACY}/a\tb.webp`, owner],
        ),
        "22023",
      );

      // A profile whose stored banner holds one still changes everything
      // else.
      await tx.query(
        "alter table public.profiles disable trigger media_reference_printable",
      );
      await tx.query(
        "update public.profiles set banner_url = $1 where id = $2",
        [dirty("stored-banner"), owner],
      );
      await tx.query(
        "alter table public.profiles enable trigger media_reference_printable",
      );
      await tx.query(
        "update public.profiles set bio = 'still here' where id = $1",
        [owner],
      );
      const [profile] = await tx.query<{ banner_url: string }>(
        "select banner_url from public.profiles where id = $1",
        [owner],
      );
      assert.equal(profile.banner_url, dirty("stored-banner"));
    }),
);
