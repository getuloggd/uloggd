import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Deleting a shot or a clip that a play session claimed
 * (db/migrations/0138_claimed_moments.sql).
 *
 * A SHOT event must name its capture (`diary_entry_events_payload_check`),
 * while the foreign key used to set that name to null when the capture was
 * deleted. Together they refused every delete of a claimed capture: the
 * owner's DELETE /api/v1/screenshots/{id}, clearing the captures from the
 * account settings, and an account deletion whose cascade reached the
 * captures before the sessions. A moment whose capture is gone now goes with
 * it, as the journey's and the session's moments already read it (they join
 * the capture and leave it out); the rest of the session stays.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

/** The upload route's role: uloggd_backend with the uploader's identity. */
async function asPipeline(tx: Tx, profile: string) {
  await tx.query("reset role");
  await tx.query("set local role uloggd_backend");
  await tx.query(
    "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
    [profile],
  );
}

/** A shot as the upload route stores it. */
async function shot(tx: Tx, owner: string) {
  await asPipeline(tx, owner);
  const [row] = await tx.query<{ id: string }>(
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, image_url)
     values ($1, 7410, 'moment-game', 1920, 1080, $2)
     returning id`,
    [owner, `screenshots/${owner}/${randomUUID()}.avif`],
  );
  await tx.become("authenticated", owner);
  return row.id;
}

/** A clip as the upload route stores it. */
async function clip(tx: Tx, owner: string) {
  await asPipeline(tx, owner);
  const [row] = await tx.query<{ id: string }>(
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, media_kind, image_url,
        thumbnail_url, thumbnail_width, thumbnail_height, video_url,
        video_container, video_codec, audio_codec, duration_ms, video_bytes,
        frame_rate)
     values ($1, 7410, 'moment-game', 1280, 720, 'video', $2, $3, 640, 360,
             $4, 'webm', 'vp9', 'opus', 8000, 2000000, 30)
     returning id`,
    [
      owner,
      `clips/${owner}/${randomUUID()}.avif`,
      `clips/${owner}/${randomUUID()}.webp`,
      `clips/${owner}/${randomUUID()}.webm`,
    ],
  );
  await tx.become("authenticated", owner);
  return row.id;
}

async function openSession(tx: Tx) {
  const [row] = await tx.query<{ id: string }>(
    `select id from public.open_play_session(
       game_id => 7410, game_slug => 'moment-game')`,
  );
  return row.id;
}

async function note(tx: Tx, session: string, body: string) {
  await tx.query(
    `select public.add_play_event(session => $1, event_kind => 'NOTE',
       event_body => $2)`,
    [session, body],
  );
}

async function claim(tx: Tx, session: string, capture: string) {
  await tx.query(
    `select public.add_play_event(session => $1, event_kind => 'SHOT',
       shot => $2)`,
    [session, capture],
  );
}

async function close(tx: Tx, session: string) {
  await tx.query(
    "select public.close_play_session(session => $1, session_minutes => 30)",
    [session],
  );
}

/** A closed session's events as its owner reads them, in order. */
async function events(tx: Tx, session: string) {
  return tx.query<{
    kind: string;
    body: string | null;
    screenshot_id: string | null;
  }>(
    `select kind, body, screenshot_id from public.diary_entry_events
      where entry_id = $1 order by at, created_at`,
    [session],
  );
}

/** The owner's DELETE /api/v1/screenshots/{id}, statement for statement. */
async function deleteCapture(tx: Tx, id: string) {
  return tx.query<{ id: string }>(
    "delete from public.screenshots where id = $1 returning id",
    [id],
  );
}

test(
  "deleting a claimed shot or clip takes its moments and keeps the session",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const stranger = await makeProfile(tx, { role: "USER" });
      const picture = await shot(tx, owner);
      const video = await clip(tx, owner);
      const session = await openSession(tx);
      await note(tx, session, "comecei");
      await claim(tx, session, picture);
      await claim(tx, session, video);
      // The same picture claimed twice is two events and one capture.
      await claim(tx, session, picture);
      await close(tx, session);
      assert.equal((await events(tx, session)).length, 4);

      // Somebody else cannot delete the capture, so its moments stay.
      await tx.become("authenticated", stranger);
      assert.equal((await deleteCapture(tx, picture)).length, 0);
      await tx.become("authenticated", owner);
      assert.equal((await events(tx, session)).length, 4);

      // The owner deletes the shot: both of its moments go, nothing else.
      assert.deepEqual(await deleteCapture(tx, picture), [{ id: picture }]);
      assert.deepEqual(
        (await events(tx, session)).map((event) => [
          event.kind,
          event.screenshot_id,
        ]),
        [
          ["NOTE", null],
          ["SHOT", video],
        ],
      );

      // And the clip, the same way.
      assert.deepEqual(await deleteCapture(tx, video), [{ id: video }]);
      assert.deepEqual(
        (await events(tx, session)).map((event) => [event.kind, event.body]),
        [["NOTE", "comecei"]],
      );
      const [entry] = await tx.query<{ minutes: number }>(
        "select minutes from public.diary_entries where id = $1",
        [session],
      );
      assert.equal(entry.minutes, 30, "the session itself is untouched");
    });
  },
);

test(
  "a capture claimed by a session still running can be deleted",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const picture = await shot(tx, owner);
      const session = await openSession(tx);
      await claim(tx, session, picture);
      assert.deepEqual(await deleteCapture(tx, picture), [{ id: picture }]);
      assert.equal(
        (await tx.query("select id from public.own_play_events()")).length,
        0,
      );
      // Nothing is left on it, so it can be abandoned like any empty one.
      const [{ abandon_play_session: gone }] = await tx.query<{
        abandon_play_session: boolean;
      }>("select public.abandon_play_session($1)", [session]);
      assert.equal(gone, true);
    });
  },
);

test(
  "clearing the captures clears their moments and keeps the sessions",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const other = await makeProfile(tx, { role: "USER" });
      // Somebody else's claimed capture, which the clear must not reach.
      const theirs = await shot(tx, other);
      const theirSession = await openSession(tx);
      await claim(tx, theirSession, theirs);
      await close(tx, theirSession);

      const picture = await shot(tx, owner);
      const video = await clip(tx, owner);
      const unclaimed = await shot(tx, owner);
      const closed = await openSession(tx);
      await note(tx, closed, "antes do chefe");
      await claim(tx, closed, picture);
      await claim(tx, closed, video);
      await close(tx, closed);
      const running = await openSession(tx);
      await claim(tx, running, picture);

      const [{ erase_account_data: removed }] = await tx.query<{
        erase_account_data: string;
      }>("select public.erase_account_data('screenshots')");
      assert.equal(Number(removed), 3, "the three captures, nothing more");
      assert.equal(
        (
          await tx.query(
            "select id from public.screenshots where id = any($1)",
            [[picture, video, unclaimed]],
          )
        ).length,
        0,
      );
      assert.deepEqual(
        (await events(tx, closed)).map((event) => event.kind),
        ["NOTE"],
      );
      assert.equal(
        (await tx.query("select id from public.own_play_session()")).length,
        1,
        "the running session stays open",
      );
      assert.equal(
        (await tx.query("select id from public.own_play_events()")).length,
        0,
      );

      await tx.become("authenticated", other);
      assert.deepEqual(
        (await events(tx, theirSession)).map((event) => [
          event.kind,
          event.screenshot_id,
        ]),
        [["SHOT", theirs]],
      );
    });
  },
);

test(
  "an account whose sessions claimed its captures can be deleted",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const picture = await shot(tx, owner);
      const video = await clip(tx, owner);
      const closed = await openSession(tx);
      await claim(tx, closed, picture);
      await claim(tx, closed, video);
      await close(tx, closed);
      const running = await openSession(tx);
      await claim(tx, running, video);

      // As the account deletion runs it: the auth user, cascading.
      await tx.query("reset role");
      assert.equal(
        await tx.attempt('delete from uloggd_auth."user" where id = $1', [
          owner,
        ]),
        null,
      );
      assert.equal(
        (
          await tx.query(
            "select id from public.diary_entry_events where profile_id = $1",
            [owner],
          )
        ).length,
        0,
      );
    });
  },
);
