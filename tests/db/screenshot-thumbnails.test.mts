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
 * Capture thumbnails (db/migrations/0133_screenshot_thumbnails.sql).
 *
 * A capture's thumbnail is a second file the media pipeline stores next to
 * the picture. Three things have to hold: only the pipeline writes it, and
 * only under the capture owner's key; the cleanup queue knows the file, so
 * deleting a capture or replacing a picture never strands one; and the
 * backfill leases each capture to one run at a time, finishes or gives up,
 * and never stores a thumbnail of a picture the capture no longer has.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const key = (owner: string) => `screenshots/${owner}/${randomUUID()}.webp`;

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

/** The upload route's role: uloggd_backend with the uploader's identity. */
async function asPipeline(tx: Tx, profile = "") {
  await tx.query("reset role");
  await tx.query("set local role uloggd_backend");
  await tx.query(
    "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
    [profile],
  );
}

type Capture = {
  owner: string;
  image?: string;
  thumbnail?: string | null;
  createdAt?: string;
  deleted?: boolean;
  visibility?: "PUBLIC" | "PRIVATE";
};

async function capture(tx: Tx, fields: Capture) {
  const thumbnail = fields.thumbnail ?? null;
  const [row] = await tx.query<{ id: string }>(
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, image_url, visibility,
        thumbnail_url, thumbnail_width, thumbnail_height, created_at, deleted_at)
     values ($1, 7301, 'thumb-game', 1920, 1080, $2, $3::"Visibility",
             $4, $5, $6, coalesce($7::timestamptz, now()),
             case when $8 then now() end)
     returning id`,
    [
      fields.owner,
      fields.image ?? "https://cdn.imgchest.com/files/thumb-test.webp",
      fields.visibility ?? "PUBLIC",
      thumbnail,
      thumbnail ? 640 : null,
      thumbnail ? 360 : null,
      fields.createdAt ?? null,
      fields.deleted ?? false,
    ],
  );
  return row.id;
}

async function thumbnailOf(tx: Tx, id: string) {
  const [row] = await tx.query<{
    thumbnail_url: string | null;
    thumbnail_width: number | null;
    thumbnail_height: number | null;
  }>(
    `select thumbnail_url, thumbnail_width, thumbnail_height
       from public.screenshots where id = $1`,
    [id],
  );
  return row;
}

async function queued(tx: Tx, keys: string[]) {
  return (
    await tx.query<{ storage_key: string }>(
      `select storage_key from public.media_delete_queue
        where storage_key = any($1::text[])`,
      [keys],
    )
  )
    .map((row) => row.storage_key)
    .sort();
}

type Claimed = {
  screenshot_id: string;
  profile_id: string;
  image_url: string;
  width: number;
  height: number;
  lease_token: string;
  attempts: number;
};

async function claim(tx: Tx, batch: number) {
  return tx.query<Claimed>(
    `select * from private.claim_screenshot_thumbnails(batch_size => $1)`,
    [batch],
  );
}

test(
  "only the media pipeline writes a thumbnail, and only under the owner's key",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "thumbowner" });
      const stranger = await makeProfile(tx, { username: "thumbstranger" });

      // The upload: uloggd_backend as the uploader, picture and thumbnail in
      // one insert.
      await asPipeline(tx, owner);
      const insert = (
        thumbnail: string | null,
        width: number | null,
        height: number | null = 360,
      ) =>
        tx.attempt(
          `insert into public.screenshots
             (profile_id, igdb_id, game_slug, width, height, image_url,
              thumbnail_url, thumbnail_width, thumbnail_height)
           values ($1, 7302, 'thumb-game', 1920, 1080, $2, $3, $4, $5)`,
          [owner, key(owner), thumbnail, width, height],
        );
      assert.equal(await insert(key(owner), 640), null);
      assert.equal(
        await insert(null, null, null),
        null,
        "a capture without one",
      );
      // Somebody else's key, a remote address, half a thumbnail.
      assert.equal(await insert(key(stranger), 640), "23514");
      assert.equal(
        await insert("https://cdn.imgchest.com/files/x.webp", 640),
        "23514",
      );
      assert.equal(await insert(key(owner), null), "23514");
      assert.equal(await insert(key(owner), 4000), "23514");

      await asSuperuser(tx);
      const shot = await capture(tx, { owner });
      // The pipeline acting for somebody else reaches no row.
      await asPipeline(tx, stranger);
      assert.deepEqual(
        await tx.query(
          `update public.screenshots
              set thumbnail_url = $2, thumbnail_width = 640, thumbnail_height = 360
            where id = $1 returning id`,
          [shot, key(stranger)],
        ),
        [],
      );

      // The author edits what the edit dialog edits, and not the thumbnail.
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          `update public.screenshots set description = 'edited', sensitive = true where id = $1`,
          [shot],
        ),
        null,
      );
      assert.equal(
        await tx.attempt(
          `update public.screenshots
              set thumbnail_url = $2, thumbnail_width = 640, thumbnail_height = 360
            where id = $1`,
          [shot, key(owner)],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          `update public.screenshots set thumbnail_url = null where id = $1`,
          [shot],
        ),
        "42501",
      );

      // anon writes nothing at all.
      await tx.become("anon");
      for (const write of [
        `update public.screenshots set thumbnail_url = null where id = $1`,
        `delete from public.screenshots where id = $1`,
        `insert into public.screenshots (id, profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, '00000000-0000-0000-0000-000000000000', 1, 'x', 1, 1, 'x')`,
      ])
        assert.equal(await tx.attempt(write, [shot]), "42501");

      await asSuperuser(tx);
      assert.deepEqual(await thumbnailOf(tx, shot), {
        thumbnail_url: null,
        thumbnail_width: null,
        thumbnail_height: null,
      });
    });
  },
);

test(
  "the thumbnail is read with the capture, under the capture's policy",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "thumbreader" });
      const reader = await makeProfile(tx, { username: "thumbvisitor" });
      const open = key(owner);
      const hidden = key(owner);
      const publicShot = await capture(tx, { owner, thumbnail: open });
      const privateShot = await capture(tx, {
        owner,
        thumbnail: hidden,
        visibility: "PRIVATE",
      });
      const read = (id: string) =>
        tx.query<{ thumbnail_url: string }>(
          `select thumbnail_url from public.screenshots where id = $1`,
          [id],
        );

      await tx.become("anon");
      assert.deepEqual(await read(publicShot), [{ thumbnail_url: open }]);
      assert.deepEqual(await read(privateShot), []);
      await tx.become("authenticated", reader);
      assert.deepEqual(await read(publicShot), [{ thumbnail_url: open }]);
      assert.deepEqual(await read(privateShot), []);
      await tx.become("authenticated", owner);
      assert.deepEqual(await read(privateShot), [{ thumbnail_url: hidden }]);
    });
  },
);

test(
  "media cleanup queues the thumbnail with the capture and with a replaced picture",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "thumbcleanup" });
      const image = key(owner);
      const first = key(owner);
      const shot = await capture(tx, { owner, image, thumbnail: first });
      const referenced = async (storageKey: string) =>
        (
          await tx.query<{ referenced: boolean }>(
            `select public.media_is_referenced($1) as referenced`,
            [storageKey],
          )
        )[0].referenced;
      assert.equal(await referenced(first), true);

      // A thumbnail made again: the old file is queued and no longer kept.
      const second = key(owner);
      await tx.query(
        `update public.screenshots set thumbnail_url = $2 where id = $1`,
        [shot, second],
      );
      assert.deepEqual(await queued(tx, [first]), [first]);
      assert.equal(await referenced(first), false);
      assert.equal(await referenced(second), true);

      // A new picture without a new thumbnail: the thumbnail goes with the
      // old picture, and both files are queued.
      const newImage = key(owner);
      await tx.query(
        `update public.screenshots set image_url = $2 where id = $1`,
        [shot, newImage],
      );
      assert.deepEqual(await thumbnailOf(tx, shot), {
        thumbnail_url: null,
        thumbnail_width: null,
        thumbnail_height: null,
      });
      assert.deepEqual(
        await queued(tx, [image, second]),
        [image, second].sort(),
      );
      assert.equal(await referenced(second), false);

      // A new picture with its own thumbnail keeps the new one.
      const third = key(owner);
      const newestImage = key(owner);
      await tx.query(
        `update public.screenshots
            set image_url = $2, thumbnail_url = $3, thumbnail_width = 640, thumbnail_height = 360
          where id = $1`,
        [shot, newestImage, third],
      );
      assert.equal((await thumbnailOf(tx, shot)).thumbnail_url, third);

      // Deleting the capture queues both of its files.
      await tx.query(`delete from public.screenshots where id = $1`, [shot]);
      assert.deepEqual(
        await queued(tx, [newestImage, third]),
        [newestImage, third].sort(),
      );
      assert.equal(await referenced(third), false);
    });
  },
);

test(
  "the backfill leases each capture once, newest first, and finishes or gives up",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "thumbbackfill" });
      // Dated far ahead, so they are the newest captures in this database
      // and the first a claim takes.
      const newest = await capture(tx, {
        owner,
        createdAt: "2999-01-04T00:00:00Z",
      });
      const middle = await capture(tx, {
        owner,
        createdAt: "2999-01-03T00:00:00Z",
      });
      const oldest = await capture(tx, {
        owner,
        createdAt: "2999-01-02T00:00:00Z",
      });
      const removed = await capture(tx, {
        owner,
        createdAt: "2999-01-05T00:00:00Z",
        deleted: true,
      });
      const done = await capture(tx, {
        owner,
        createdAt: "2999-01-06T00:00:00Z",
        thumbnail: key(owner),
      });
      const ours = new Set([newest, middle, oldest, removed, done]);
      const mine = (rows: Claimed[]) =>
        rows.map((row) => row.screenshot_id).filter((id) => ours.has(id));

      // Nobody but the pipeline runs it, or reads its jobs.
      for (const who of ["anon", "authenticated"] as const) {
        await tx.become(who, who === "anon" ? undefined : owner);
        for (const call of [
          `select * from private.claim_screenshot_thumbnails()`,
          `select private.complete_screenshot_thumbnail(gen_random_uuid(), gen_random_uuid(), 'x', 'x', 1, 1)`,
          `select private.fail_screenshot_thumbnail(gen_random_uuid(), gen_random_uuid(), 'x')`,
          `select * from private.screenshot_thumbnail_backlog()`,
          `select * from private.screenshot_thumbnail_jobs`,
        ])
          assert.equal(await tx.attempt(call), "42501", `${who}: ${call}`);
      }

      await asPipeline(tx);
      const [before] = await tx.query<{ missing: string }>(
        `select missing from private.screenshot_thumbnail_backlog()`,
      );
      const first = await claim(tx, 2);
      assert.deepEqual(
        first.map((row) => row.screenshot_id),
        [newest, middle],
        "not the two newest live captures without a thumbnail",
      );
      assert.equal(first[0].profile_id, owner);
      assert.equal(first[0].attempts, 1);
      // A lease that is running is never handed out again.
      const second = await claim(tx, 2);
      assert.deepEqual(mine(second), [oldest]);
      const [lease] = first;

      // The wrong lease stores nothing, and the lease stays.
      assert.equal(
        (
          await tx.query<{ ok: boolean }>(
            `select private.complete_screenshot_thumbnail($1, gen_random_uuid(), $2, $3, 640, 360) as ok`,
            [lease.screenshot_id, lease.image_url, key(owner)],
          )
        )[0].ok,
        false,
      );
      // A key that is not the owner's is refused, and the lease stays.
      const stranger = await (async () => {
        await asSuperuser(tx);
        const id = await makeProfile(tx, { username: "thumbother" });
        await asPipeline(tx);
        return id;
      })();
      assert.equal(
        await tx.attempt(
          `select private.complete_screenshot_thumbnail($1, $2, $3, $4, 640, 360)`,
          [
            lease.screenshot_id,
            lease.lease_token,
            lease.image_url,
            key(stranger),
          ],
        ),
        "23514",
      );
      // The capture's picture changed since the claim: nothing is stored,
      // the lease ends, and the capture can be claimed afresh.
      assert.equal(
        (
          await tx.query<{ ok: boolean }>(
            `select private.complete_screenshot_thumbnail($1, $2, $3, $4, 640, 360) as ok`,
            [
              lease.screenshot_id,
              lease.lease_token,
              "https://cdn.imgchest.com/files/another.webp",
              key(owner),
            ],
          )
        )[0].ok,
        false,
      );
      const again = await claim(tx, 1);
      assert.deepEqual(mine(again), [newest]);
      assert.equal(again[0].attempts, 1);
      const stored = key(owner);
      assert.equal(
        (
          await tx.query<{ ok: boolean }>(
            `select private.complete_screenshot_thumbnail($1, $2, $3, $4, 640, 360) as ok`,
            [newest, again[0].lease_token, again[0].image_url, stored],
          )
        )[0].ok,
        true,
      );
      // Completing twice stores nothing more.
      assert.equal(
        (
          await tx.query<{ ok: boolean }>(
            `select private.complete_screenshot_thumbnail($1, $2, $3, $4, 640, 360) as ok`,
            [newest, again[0].lease_token, again[0].image_url, key(owner)],
          )
        )[0].ok,
        false,
      );

      // A failure gives the lease back with a short code, and the capture
      // waits before it is claimed again.
      const failing = first[1];
      assert.equal(
        (
          await tx.query<{ ok: boolean }>(
            `select private.fail_screenshot_thumbnail($1, $2, 'Error: https://example.com/secret') as ok`,
            [failing.screenshot_id, failing.lease_token],
          )
        )[0].ok,
        true,
      );
      assert.deepEqual(mine(await claim(tx, 100)), []);

      await asSuperuser(tx);
      assert.deepEqual(await thumbnailOf(tx, newest), {
        thumbnail_url: stored,
        thumbnail_width: 640,
        thumbnail_height: 360,
      });
      const [job] = await tx.query<{ last_error: string; attempts: number }>(
        `select last_error, attempts from private.screenshot_thumbnail_jobs where screenshot_id = $1`,
        [middle],
      );
      assert.deepEqual(job, { last_error: "failed", attempts: 1 });
      // Five minutes later it comes back, as its second attempt.
      await tx.query(
        `update private.screenshot_thumbnail_jobs
            set locked_until = now() - interval '1 second'
          where screenshot_id = $1`,
        [middle],
      );
      await asPipeline(tx);
      const retried = await claim(tx, 1);
      assert.deepEqual(mine(retried), [middle]);
      assert.equal(retried[0].attempts, 2);
      // A failure marked permanent leaves it alone for good.
      await tx.query(
        `select private.fail_screenshot_thumbnail($1, $2, 'undecodable', true)`,
        [middle, retried[0].lease_token],
      );

      // The fifth claim is the last.
      await asSuperuser(tx);
      await tx.query(
        `update private.screenshot_thumbnail_jobs
            set attempts = 4, locked_until = now() - interval '1 second'
          where screenshot_id = $1`,
        [oldest],
      );
      await asPipeline(tx);
      const last = await claim(tx, 2);
      assert.deepEqual(mine(last), [oldest], "a capture given up was claimed");
      assert.equal(last[0].attempts, 5);
      await asSuperuser(tx);
      await tx.query(
        `update private.screenshot_thumbnail_jobs
            set locked_until = now() - interval '1 second'
          where screenshot_id = $1`,
        [oldest],
      );
      await asPipeline(tx);
      assert.deepEqual(mine(await claim(tx, 100)), []);

      const [after] = await tx.query<{
        missing: string;
        given_up: string;
      }>(
        `select missing, given_up from private.screenshot_thumbnail_backlog()`,
      );
      // The newest got its thumbnail; middle and oldest are given up.
      assert.equal(Number(after.missing), Number(before.missing) - 1);
      assert.ok(Number(after.given_up) >= 2);
    });
  },
);

test(
  "two runs at once never lease the same capture",
  { skip, timeout: 30_000 },
  async () => {
    // Committed, because each run is a transaction of its own that has to
    // see the captures; removed in the finally with the account they belong
    // to. Private and dated far ahead, so no other reader meets them and
    // they are the first a claim takes.
    const setup = new Client({ connectionString: DATABASE_URL });
    const first = new Client({ connectionString: DATABASE_URL });
    const second = new Client({ connectionString: DATABASE_URL });
    await Promise.all([setup.connect(), first.connect(), second.connect()]);
    let owner: string | null = null;
    try {
      const {
        rows: [user],
      } = await setup.query<{ id: string }>(
        `insert into uloggd_auth."user" (id, name, email, email_verified)
         values (gen_random_uuid(), '', 'test-' || gen_random_uuid() || '@uloggd.invalid', true)
         returning id`,
      );
      owner = user.id;
      const shots: string[] = [];
      for (const day of ["2999-02-02", "2999-02-01"]) {
        const {
          rows: [row],
        } = await setup.query<{ id: string }>(
          `insert into public.screenshots
             (profile_id, igdb_id, game_slug, width, height, image_url, visibility, created_at)
           values ($1, 7303, 'thumb-race', 1920, 1080,
                   'https://cdn.imgchest.com/files/thumb-race.webp', 'PRIVATE', $2)
           returning id`,
          [owner, day],
        );
        shots.push(row.id);
      }
      const run = async (client: Client) => {
        await client.query("begin");
        await client.query("set local role uloggd_backend");
        return (
          await client.query<{ screenshot_id: string }>(
            `select screenshot_id from private.claim_screenshot_thumbnails(batch_size => 1)`,
          )
        ).rows.map((row) => row.screenshot_id);
      };

      // The first run holds its claim open; the second skips that capture
      // instead of waiting for it.
      assert.deepEqual(await run(first), [shots[0]]);
      assert.deepEqual(await run(second), [shots[1]]);
      await first.query("commit");
      await second.query("rollback");
      // Once the first run's lease is committed, it is not handed out again.
      const third = await run(second);
      assert.ok(!third.includes(shots[0]), "a running lease was taken over");
      assert.deepEqual(third, [shots[1]]);
      await second.query("rollback");
    } finally {
      await first.query("rollback").catch(() => {});
      await second.query("rollback").catch(() => {});
      if (owner)
        await setup.query(`delete from uloggd_auth."user" where id = $1`, [
          owner,
        ]);
      await Promise.all([setup.end(), first.end(), second.end()]);
    }
  },
);
