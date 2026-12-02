import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getTableColumns } from "drizzle-orm";
import { Client } from "pg";
import { screenshots } from "../../src/server/db/schema/domain";
import {
  DATABASE_URL,
  hasDatabase,
  makeProfile,
  withRollback,
  type Tx,
} from "./harness.mts";

/**
 * Clips (db/migrations/0136_gallery_clips.sql).
 *
 * A clip is a screenshot row of media_kind 'video': its video under the
 * owner's clips/ prefix, its poster in image_url and the poster's thumbnail.
 * What has to hold: a shot is exactly what it was; a clip row is whole and
 * in one of the two formats, with every key its owner's and only the video
 * key a video; only the media pipeline writes one, within the quotas, which
 * the database counts for every writer; deleting one queues all three files;
 * the image backfill never takes one; and readers, staff, the export and
 * erasure see clips as they see shots.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const MIGRATION = new URL(
  "../../db/migrations/0136_gallery_clips.sql",
  import.meta.url,
);

const clipKey = (owner: string, extension: string) =>
  `clips/${owner}/${randomUUID()}.${extension}`;
const shotKey = (owner: string, extension = "avif") =>
  `screenshots/${owner}/${randomUUID()}.${extension}`;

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

type Refusal = {
  code?: string;
  message?: string;
  detail?: string;
  hint?: string;
  constraint?: string;
};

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
    const { code, message, detail, hint, constraint } = error as Refusal;
    return { code, message, detail, hint, constraint };
  }
}

type Fields = {
  media_kind: string;
  visibility: string;
  image_url: string | null;
  thumbnail_url: string | null;
  video_url: string | null;
  video_container: string | null;
  video_codec: string | null;
  audio_codec: string | null;
  duration_ms: number | null;
  video_bytes: number | null;
  frame_rate: number | null;
};

/** A valid clip of `owner`'s, WebM unless the container says MP4. */
function clip(owner: string, fields: Partial<Fields> = {}): Fields {
  const mp4 = fields.video_container === "mp4";
  return {
    media_kind: "video",
    visibility: "PUBLIC",
    image_url: clipKey(owner, "avif"),
    thumbnail_url: clipKey(owner, "webp"),
    video_url: clipKey(owner, mp4 ? "mp4" : "webm"),
    video_container: mp4 ? "mp4" : "webm",
    video_codec: mp4 ? "h264" : "vp9",
    audio_codec: mp4 ? "aac" : "opus",
    duration_ms: 12_000,
    video_bytes: 4_000_000,
    frame_rate: 30,
    ...fields,
  };
}

const INSERT = `insert into public.screenshots
    (profile_id, igdb_id, game_slug, width, height, visibility, media_kind,
     image_url, thumbnail_url, thumbnail_width, thumbnail_height, video_url,
     video_container, video_codec, audio_codec, duration_ms, video_bytes,
     frame_rate)
  values ($1, 7401, 'clip-game', 1920, 1080, $2::"Visibility", $3, $4, $5,
          case when $5::text is null then null else 640 end,
          case when $5::text is null then null else 360 end,
          $6, $7, $8, $9, $10, $11, $12)
  returning id`;

const values = (owner: string, fields: Fields) => [
  owner,
  fields.visibility,
  fields.media_kind,
  fields.image_url,
  fields.thumbnail_url,
  fields.video_url,
  fields.video_container,
  fields.video_codec,
  fields.audio_codec,
  fields.duration_ms,
  fields.video_bytes,
  fields.frame_rate,
];

async function publish(tx: Tx, owner: string, fields = clip(owner)) {
  const [row] = await tx.query<{ id: string }>(INSERT, values(owner, fields));
  return row.id;
}

const attemptClip = (tx: Tx, owner: string, fields: Fields) =>
  refused(tx, INSERT, values(owner, fields));

/** A shot as every build before this one inserts it: no new column named. */
async function shot(tx: Tx, owner: string, image = shotKey(owner)) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, image_url)
     values ($1, 7402, 'shot-game', 1920, 1080, $2)
     returning id`,
    [owner, image],
  );
  return row.id;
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

type Quota = {
  today: number;
  today_limit: number;
  retry_after: number | null;
  clips: number;
  clips_limit: number;
  bytes: string;
  bytes_limit: string;
};

async function quotaOf(tx: Tx, owner: string) {
  await tx.query("reset role");
  await tx.query("set local role uloggd_authenticated");
  await tx.query(
    "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
    [owner],
  );
  const [row] = await tx.query<Quota>("select * from public.clip_quota()");
  return row;
}

/** $2 clips of $1, of $3 bytes each; run in replica mode (below). */
const SEED_CLIPS = `insert into public.screenshots
    (profile_id, igdb_id, game_slug, width, height, media_kind, image_url,
     thumbnail_url, thumbnail_width, thumbnail_height, video_url,
     video_container, video_codec, audio_codec, duration_ms, video_bytes,
     frame_rate)
  select $1::uuid, 7403, 'seed-game', 1280, 720, 'video',
         'clips/' || $1::uuid || '/' || gen_random_uuid() || '.avif',
         'clips/' || $1::uuid || '/' || gen_random_uuid() || '.webp', 640, 360,
         'clips/' || $1::uuid || '/' || gen_random_uuid() || '.webm',
         'webm', 'vp9', null, 5000, $3, 30
    from generate_series(1, $2)`;

/**
 * Stores clips the way the database held them before a quota could see
 * them: in replica mode no trigger runs, so neither the ledger nor the
 * totals are consulted. The checks still apply.
 */
async function seedClips(tx: Tx, owner: string, count: number, bytes: number) {
  await asSuperuser(tx);
  await tx.query("set local session_replication_role = replica");
  await tx.query(SEED_CLIPS, [owner, count, bytes]);
  await tx.query("set local session_replication_role = origin");
}

test(
  "a clip is a screenshot row with its video, and a shot is what it was",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipowner" });
      await asPipeline(tx, owner);

      const webm = clip(owner);
      const silent = clip(owner, { video_container: "mp4", audio_codec: null });
      const ids = [
        await publish(tx, owner, webm),
        await publish(tx, owner, clip(owner, { video_container: "mp4" })),
        await publish(tx, owner, silent),
      ];
      const [first] = await tx.query<Record<string, unknown>>(
        `select media_kind, image_url, thumbnail_url, video_url,
                video_container, video_codec, audio_codec, duration_ms,
                video_bytes, frame_rate
           from public.screenshots where id = $1`,
        [ids[0]],
      );
      assert.deepEqual(first, {
        media_kind: "video",
        image_url: webm.image_url,
        thumbnail_url: webm.thumbnail_url,
        video_url: webm.video_url,
        video_container: "webm",
        video_codec: "vp9",
        audio_codec: "opus",
        duration_ms: 12_000,
        video_bytes: 4_000_000,
        frame_rate: "30.00",
      });

      // The limits themselves are allowed.
      await publish(
        tx,
        owner,
        clip(owner, {
          duration_ms: 60_000,
          video_bytes: 7_340_032,
          frame_rate: 60,
        }),
      );
      await publish(
        tx,
        owner,
        clip(owner, { duration_ms: 1, video_bytes: 1, frame_rate: 23.976 }),
      );

      // A shot, inserted as the previous build does, is an image with no
      // video columns, and its rules are the ones it had.
      const image = await shot(tx, owner);
      const [stored] = await tx.query<Record<string, unknown>>(
        `select media_kind, video_url, video_container, video_codec,
                audio_codec, duration_ms, video_bytes, frame_rate
           from public.screenshots where id = $1`,
        [image],
      );
      assert.deepEqual(stored, {
        media_kind: "image",
        video_url: null,
        video_container: null,
        video_codec: null,
        audio_codec: null,
        duration_ms: null,
        video_bytes: null,
        frame_rate: null,
      });
      await shot(tx, owner, shotKey(owner, "webp"));
      await shot(tx, owner, "https://cdn.imgchest.com/files/legacy-shot.webp");
      const shotRefusal = (image: string) =>
        refused(
          tx,
          `insert into public.screenshots
             (profile_id, igdb_id, game_slug, width, height, image_url)
           values ($1, 7402, 'shot-game', 1920, 1080, $2)`,
          [owner, image],
        );
      for (const image of [
        clipKey(owner, "avif"),
        shotKey(owner, "webm"),
        shotKey(owner, "mp4"),
      ])
        assert.equal(
          (await shotRefusal(image))?.constraint,
          "screenshots_image_url_check",
          image,
        );
      // A shot's thumbnail stays under screenshots/.
      assert.equal(
        (
          await refused(
            tx,
            `insert into public.screenshots
               (profile_id, igdb_id, game_slug, width, height, image_url,
                thumbnail_url, thumbnail_width, thumbnail_height)
             values ($1, 7402, 'shot-game', 1920, 1080, $2, $3, 640, 360)`,
            [owner, shotKey(owner), clipKey(owner, "webp")],
          )
        )?.constraint,
        "screenshots_thumbnail_url_check",
      );
      // The extensions a clip pins are not a shot's: either one still goes
      // for its picture and its thumbnail.
      await tx.query(
        `insert into public.screenshots
           (profile_id, igdb_id, game_slug, width, height, image_url,
            thumbnail_url, thumbnail_width, thumbnail_height)
         values ($1, 7402, 'shot-game', 1920, 1080, $2, $3, 640, 360)`,
        [owner, shotKey(owner, "webp"), shotKey(owner, "avif")],
      );
    });
  },
);

test("every rule of a clip row is refused", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "cliprules" });
    const stranger = await makeProfile(tx, { username: "cliprulesother" });
    await asPipeline(tx, owner);
    const expect = async (
      label: string,
      fields: Fields,
      constraint: string,
    ) => {
      const refusal = await attemptClip(tx, owner, fields);
      assert.equal(refusal?.code, "23514", label);
      assert.equal(refusal?.constraint, constraint, label);
    };

    // PostgreSQL tests a row's checks in the order of their names and
    // reports the first that fails, so each case below breaks one rule.

    // Kind and columns. (An unknown kind is held to a shot's keys.)
    await expect(
      "an unknown kind",
      clip(owner, {
        media_kind: "gif",
        image_url: shotKey(owner),
        thumbnail_url: shotKey(owner, "webp"),
      }),
      "screenshots_media_kind_check",
    );
    for (const column of [
      "video_url",
      "video_container",
      "video_codec",
      "duration_ms",
      "video_bytes",
      "frame_rate",
      "thumbnail_url",
    ] as const)
      await expect(
        `a clip without ${column}`,
        clip(owner, { [column]: null }),
        "screenshots_media_kind_columns_check",
      );
    // A shot carrying a video column, with its picture under screenshots/.
    await expect(
      "a shot with a duration",
      {
        ...clip(owner),
        media_kind: "image",
        image_url: shotKey(owner),
        thumbnail_url: shotKey(owner, "webp"),
        video_url: null,
        video_container: null,
        video_codec: null,
        audio_codec: null,
        video_bytes: null,
        frame_rate: null,
      },
      "screenshots_media_kind_columns_check",
    );

    // Codec and container go together.
    await expect(
      "H.264 in WebM",
      clip(owner, { video_codec: "h264" }),
      "screenshots_video_format_check",
    );
    await expect(
      "VP9 in MP4",
      clip(owner, { video_container: "mp4", video_codec: "vp9" }),
      "screenshots_video_format_check",
    );
    // Audio goes with the container.
    await expect(
      "AAC in WebM",
      clip(owner, { audio_codec: "aac" }),
      "screenshots_video_format_check",
    );
    await expect(
      "Opus in MP4",
      clip(owner, { video_container: "mp4", audio_codec: "opus" }),
      "screenshots_video_format_check",
    );
    // The extension is the container.
    await expect(
      "a WebM named .mp4",
      clip(owner, { video_url: clipKey(owner, "mp4") }),
      "screenshots_video_format_check",
    );
    await expect(
      "an MP4 named .webm",
      clip(owner, {
        video_container: "mp4",
        video_url: clipKey(owner, "webm"),
      }),
      "screenshots_video_format_check",
    );

    // Formats and limits outside the lists.
    for (const [label, fields, constraint] of [
      ["AV1", { video_codec: "av1" }, "screenshots_video_codec_check"],
      [
        "Matroska",
        { video_container: "mkv" },
        "screenshots_video_container_check",
      ],
      ["MP3 audio", { audio_codec: "mp3" }, "screenshots_audio_codec_check"],
      ["no duration", { duration_ms: 0 }, "screenshots_duration_ms_check"],
      [
        "over a minute",
        { duration_ms: 60_001 },
        "screenshots_duration_ms_check",
      ],
      ["no bytes", { video_bytes: 0 }, "screenshots_video_bytes_check"],
      [
        "over 7 MiB",
        { video_bytes: 7_340_033 },
        "screenshots_video_bytes_check",
      ],
      ["no frames", { frame_rate: 0 }, "screenshots_frame_rate_check"],
      ["over 60 fps", { frame_rate: 60.01 }, "screenshots_frame_rate_check"],
    ] as const)
      await expect(label, clip(owner, fields), constraint);

    // The video key is the owner's, under clips/, and nowhere else.
    const misplaced = [
      ["under screenshots/", shotKey(owner, "webm")],
      ["under avatars/", `avatars/${owner}/${randomUUID()}.webm`],
      ["under layout/", `layout/${owner}/${randomUUID()}.webm`],
      ["under another owner's clips/", clipKey(stranger, "webm")],
      ["a remote address", `https://cdn.example.com/${randomUUID()}.webm`],
      ["not a UUID", `clips/${owner}/../${randomUUID()}.webm`],
    ] as const;
    for (const [label, key] of misplaced)
      await expect(
        `a video key ${label}`,
        clip(owner, { video_url: key }),
        "screenshots_video_url_check",
      );
    // The key check alone, for keys the format check (named earlier) would
    // refuse first in a row.
    const [keys] = await tx.query<Record<string, boolean>>(
      `select public.valid_clip_video_key($2, $1) as webm,
              public.valid_clip_video_key($3, $1) as mp4,
              public.valid_clip_video_key($4, $1) as avif,
              public.valid_clip_video_key($5, $1) as mkv,
              public.valid_clip_video_key($6, $1) as upper_case,
              public.valid_clip_video_key($7, $1) as misplaced`,
      [
        owner,
        clipKey(owner, "webm"),
        clipKey(owner, "mp4"),
        clipKey(owner, "avif"),
        clipKey(owner, "mkv"),
        clipKey(owner, "WEBM"),
        misplaced[0][1],
      ],
    );
    assert.deepEqual(keys, {
      webm: true,
      mp4: true,
      avif: false,
      mkv: false,
      upper_case: false,
      misplaced: false,
    });

    // A clip's poster and thumbnail are pictures under its clips/ prefix,
    // the poster an AVIF and the thumbnail a WebP.
    for (const [label, key] of [
      ["an MP4 poster", clipKey(owner, "mp4")],
      ["a WebM poster", clipKey(owner, "webm")],
      ["a WebP poster", clipKey(owner, "webp")],
      ["a poster under screenshots/", shotKey(owner)],
      ["another owner's poster", clipKey(stranger, "avif")],
      ["a remote poster", "https://cdn.imgchest.com/files/poster.avif"],
    ] as const)
      await expect(
        label,
        clip(owner, { image_url: key }),
        "screenshots_image_url_check",
      );
    for (const [label, key] of [
      ["a video thumbnail", clipKey(owner, "webm")],
      ["an AVIF thumbnail", clipKey(owner, "avif")],
      ["a thumbnail under screenshots/", shotKey(owner, "webp")],
    ] as const)
      await expect(
        label,
        clip(owner, { thumbnail_url: key }),
        "screenshots_thumbnail_url_check",
      );
  });
});

test(
  "a clip keeps its kind and video; its poster changes with its thumbnail",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipfixed" });
      await asPipeline(tx, owner);
      const fields = clip(owner);
      const id = await publish(tx, owner, fields);
      const image = await shot(tx, owner);

      for (const [label, assignment, target] of [
        ["the video", `video_url = '${clipKey(owner, "webm")}'`, id],
        ["the bytes", "video_bytes = 5", id],
        ["the duration", "duration_ms = 100", id],
        ["the frame rate", "frame_rate = 24", id],
        ["the audio", "audio_codec = null", id],
        ["a clip's kind", "media_kind = 'image'", id],
        ["a shot's kind", "media_kind = 'video'", image],
      ] as const) {
        const refusal = await refused(
          tx,
          `update public.screenshots set ${assignment} where id = $1`,
          [target],
        );
        assert.equal(refusal?.code, "22023", label);
        assert.equal(refusal?.message, "clip_video_fixed", label);
      }

      // A new poster with its thumbnail: both old files are queued, the
      // video is not.
      const poster = clipKey(owner, "avif");
      const thumbnail = clipKey(owner, "webp");
      await tx.query(
        `update public.screenshots
            set image_url = $2, thumbnail_url = $3
          where id = $1`,
        [id, poster, thumbnail],
      );
      await asSuperuser(tx);
      assert.deepEqual(
        await queued(tx, [
          fields.image_url!,
          fields.thumbnail_url!,
          fields.video_url!,
        ]),
        [fields.image_url!, fields.thumbnail_url!].sort(),
      );
      // A poster alone would leave the clip without a thumbnail (0133 drops
      // a thumbnail its picture no longer matches), which a clip cannot be.
      await asPipeline(tx, owner);
      assert.equal(
        (
          await refused(
            tx,
            "update public.screenshots set image_url = $2 where id = $1",
            [id, clipKey(owner, "avif")],
          )
        )?.constraint,
        "screenshots_media_kind_columns_check",
      );

      // Restating the same values is not a change, and queues nothing.
      await tx.query(
        `update public.screenshots
            set video_url = video_url, media_kind = media_kind,
                video_bytes = video_bytes
          where id = $1`,
        [id],
      );
      await asSuperuser(tx);
      assert.deepEqual(await queued(tx, [fields.video_url!]), []);
    });
  },
);

test(
  "only the media pipeline writes a clip; the author edits the text and marks",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipwriter" });
      const stranger = await makeProfile(tx, { username: "clipintruder" });
      const [privileges] = await tx.query<Record<string, boolean>>(
        `select
           has_table_privilege('uloggd_authenticated', 'public.screenshots', 'INSERT') as author_insert,
           has_table_privilege('uloggd_anon', 'public.screenshots', 'INSERT') as anon_insert,
           has_table_privilege('uloggd_anon', 'public.screenshots', 'UPDATE') as anon_update,
           bool_or(has_column_privilege('uloggd_authenticated', 'public.screenshots', c, 'UPDATE')) as author_update_video,
           bool_or(has_column_privilege('uloggd_authenticated', 'public.screenshots', c, 'INSERT')) as author_insert_video
         from unnest(array['media_kind', 'video_url', 'video_container',
           'video_codec', 'audio_codec', 'duration_ms', 'video_bytes',
           'frame_rate']) c`,
      );
      assert.deepEqual(privileges, {
        author_insert: false,
        anon_insert: false,
        anon_update: false,
        author_update_video: false,
        author_insert_video: false,
      });

      // The author, through the database: no insert, and no video column.
      await tx.become("authenticated", owner);
      assert.equal(
        (await attemptClip(tx, owner, clip(owner)))?.code,
        "42501",
        "the author inserts nothing directly",
      );
      await tx.become("anon");
      assert.equal(
        (await attemptClip(tx, owner, clip(owner)))?.code,
        "42501",
        "anon inserts nothing",
      );

      // The pipeline writes only as the uploader.
      await asPipeline(tx, stranger);
      assert.equal(
        (await attemptClip(tx, owner, clip(owner)))?.code,
        "42501",
        "the pipeline under somebody else's identity",
      );
      await asPipeline(tx, owner);
      const id = await publish(tx, owner);

      await tx.become("authenticated", owner);
      for (const assignment of [
        `video_url = '${clipKey(owner, "webm")}'`,
        "media_kind = 'image'",
        "video_bytes = 1",
        "duration_ms = 1",
        "frame_rate = 1",
        "video_codec = 'h264'",
        "video_container = 'mp4'",
        "audio_codec = null",
      ])
        assert.equal(
          (
            await refused(
              tx,
              `update public.screenshots set ${assignment} where id = $1`,
              [id],
            )
          )?.code,
          "42501",
          assignment,
        );
      await tx.query(
        `update public.screenshots
            set description = 'A clip', contains_spoilers = true,
                visibility = 'FOLLOWERS', updated_at = now()
          where id = $1`,
        [id],
      );
      await tx.become("authenticated", stranger);
      const [{ count }] = await tx.query<{ count: string }>(
        `with changed as (
           update public.screenshots set description = 'Mine now'
            where id = $1 returning 1)
         select count(*) from changed`,
        [id],
      );
      assert.equal(count, "0", "a stranger's update reaches no row");
    });
  },
);

test(
  "ten clips a day, counted by publication, for each account",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipdaily" });
      const other = await makeProfile(tx, { username: "clipdailyother" });

      // A refused clip spends nothing.
      await asPipeline(tx, owner);
      assert.equal(
        (await attemptClip(tx, owner, clip(owner, { video_codec: "h264" })))
          ?.code,
        "23514",
      );
      assert.equal((await quotaOf(tx, owner)).today, 0);

      await asPipeline(tx, owner);
      const ids: string[] = [];
      for (let index = 0; index < 10; index += 1)
        ids.push(await publish(tx, owner));
      const full = await attemptClip(tx, owner, clip(owner));
      assert.equal(full?.code, "53400");
      assert.equal(full?.message, "clip_quota_daily");
      const retry = Number(full?.hint);
      assert.ok(
        retry > 86_000 && retry <= 86_400,
        `the retry is the first clip's day (${full?.hint})`,
      );

      // Shots are not clips.
      await shot(tx, owner);

      // Deleting a clip does not give its day back.
      await tx.become("authenticated", owner);
      await tx.query("delete from public.screenshots where id = $1", [ids[0]]);
      await asPipeline(tx, owner);
      assert.equal(
        (await attemptClip(tx, owner, clip(owner)))?.message,
        "clip_quota_daily",
      );
      const quota = await quotaOf(tx, owner);
      assert.equal(quota.today, 10);
      assert.equal(quota.today_limit, 10);
      assert.ok(quota.retry_after! > 86_000);
      assert.equal(quota.clips, 9);

      // Another account has its own ten.
      await asPipeline(tx, other);
      await publish(tx, other);
      assert.equal((await quotaOf(tx, other)).today, 1);

      // Once the first publication is a day old, one more fits.
      await asSuperuser(tx);
      await tx.query(
        `update private.rate_events set created_at = created_at - interval '24 hours'
          where id = (select min(id) from private.rate_events
                       where profile_id = $1 and action = 'clip_publish')`,
        [owner],
      );
      await asPipeline(tx, owner);
      await publish(tx, owner);
      const after = await quotaOf(tx, owner);
      assert.equal(after.today, 10);
      assert.equal(after.clips, 10);
      // The day-old entry was dropped by the publication that followed it.
      await asSuperuser(tx);
      const [{ entries }] = await tx.query<{ entries: string }>(
        `select count(*) as entries from private.rate_events
          where profile_id = $1 and action = 'clip_publish'`,
        [owner],
      );
      assert.equal(entries, "10");
    });
  },
);

test(
  "300 clips and 1 GiB held per account; a clip staff removed stops counting",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const many = await makeProfile(tx, { username: "clipmany" });
      const heavy = await makeProfile(tx, { username: "clipheavy" });

      // 299 small clips, then the 300th, then no more.
      await seedClips(tx, many, 299, 1000);
      await asPipeline(tx, many);
      await publish(tx, many, clip(many, { video_bytes: 1000 }));
      const full = await attemptClip(
        tx,
        many,
        clip(many, { video_bytes: 1000 }),
      );
      assert.deepEqual(
        [full?.code, full?.message, full?.detail, full?.hint],
        ["22023", "clip_quota_total", "clips", "clip_quota_total"],
      );
      const counted = await quotaOf(tx, many);
      assert.deepEqual(
        [counted.clips, counted.clips_limit, counted.today],
        [300, 300, 1],
      );

      // A clip removed by staff no longer counts against its author.
      await asSuperuser(tx);
      await tx.query(
        `update public.screenshots set deleted_at = now()
          where id = (select id from public.screenshots
                       where profile_id = $1 and media_kind = 'video' limit 1)`,
        [many],
      );
      await asPipeline(tx, many);
      await publish(tx, many, clip(many, { video_bytes: 1000 }));

      // 146 clips of 7 MiB leave 2 MiB of the GiB: exactly that fits, one
      // byte more does not.
      await seedClips(tx, heavy, 146, 7_340_032);
      await asPipeline(tx, heavy);
      await publish(tx, heavy, clip(heavy, { video_bytes: 2_097_152 }));
      const heavyQuota = await quotaOf(tx, heavy);
      assert.deepEqual(
        [heavyQuota.bytes, heavyQuota.bytes_limit, heavyQuota.clips],
        ["1073741824", "1073741824", 147],
      );
      await asPipeline(tx, heavy);
      const over = await attemptClip(
        tx,
        heavy,
        clip(heavy, { video_bytes: 1 }),
      );
      assert.deepEqual(
        [over?.code, over?.message, over?.detail],
        ["22023", "clip_quota_total", "bytes"],
      );
      // A shot is never held to it.
      await shot(tx, heavy);
    });
  },
);

/** Waits until backend `pid` is blocked by backend `holder`. */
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

/**
 * Two uploads of one account finishing together at the last place of a
 * limit (the 10th clip of the day, the 300th clip held): the second waits
 * for the first at the account's row and, once the first commits, counts
 * it and is refused, rather than both taking the last place. Another
 * account's upload does not wait meanwhile. Both sessions must see the
 * accounts and the first upload must commit, so the accounts are committed
 * throwaways, removed at the end with everything they left.
 */
test(
  "two clips of one account at the last place: the second waits, then is refused; other accounts do not wait",
  { skip },
  async () => {
    const setup = new Client({ connectionString: DATABASE_URL });
    await setup.connect();
    const daily = randomUUID();
    const total = randomUUID();
    const other = randomUUID();
    const accounts = [daily, total, other];
    const sessions: Client[] = [];

    /** One upload's transaction, as the media pipeline opens it. */
    const uploader = async (profile: string, lockTimeout = "20s") => {
      const client = new Client({ connectionString: DATABASE_URL });
      sessions.push(client);
      await client.connect();
      const {
        rows: [{ pid }],
      } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
      await client.query("begin");
      await client.query(
        "select set_config('statement_timeout', '30s', true), set_config('lock_timeout', $1, true)",
        [lockTimeout],
      );
      await client.query("set local role uloggd_backend");
      await client.query(
        "select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)",
        [profile],
      );
      return { client, pid };
    };
    /** Null when the clip went in; otherwise how it was refused. */
    const upload = (client: Client, owner: string) =>
      client
        .query(INSERT, values(owner, clip(owner, { video_bytes: 1000 })))
        .then(
          (): Refusal | null => null,
          ({ code, message, detail, hint }: Refusal): Refusal | null => ({
            code,
            message,
            detail,
            hint,
          }),
        );
    /** The race for `owner`'s last place; answers how the second lost. */
    const race = async (owner: string) => {
      const first = await uploader(owner);
      const second = await uploader(owner);
      assert.equal(
        await upload(first.client, owner),
        null,
        "the first takes the last place",
      );
      const late = upload(second.client, owner);
      await blockedBy(setup, second.pid, first.pid);
      // Another account's upload goes through meanwhile; a wait would fail
      // it on the short lock timeout.
      const elsewhere = await uploader(other, "300ms");
      assert.equal(
        await upload(elsewhere.client, other),
        null,
        "another account does not wait",
      );
      await elsewhere.client.query("rollback");
      await first.client.query("commit");
      const refusal = await late;
      await second.client.query("rollback");
      return refusal;
    };
    const counts = async (owner: string) =>
      (
        await setup.query<{ clips: number; today: number }>(
          `select (select count(*)::int from public.screenshots s
                    where s.profile_id = $1 and s.media_kind = 'video') as clips,
                  (select count(*)::int from private.rate_events e
                    where e.profile_id = $1 and e.action = 'clip_publish') as today`,
          [owner],
        )
      ).rows[0];

    try {
      for (const id of accounts)
        await setup.query(
          `insert into uloggd_auth."user" (id, name, email, email_verified)
           values ($1, '', $2, true)`,
          [id, `gallery-clips-${id}@uloggd.invalid`],
        );
      // Nine of the day's ten published already: the ledger is what counts.
      await setup.query(
        `insert into private.rate_events (profile_id, action)
         select $1, 'clip_publish' from generate_series(1, 9)`,
        [daily],
      );
      // 299 of the 300 held, stored past the quota trigger.
      await setup.query("begin");
      await setup.query("set local session_replication_role = replica");
      await setup.query(SEED_CLIPS, [total, 299, 1000]);
      await setup.query("commit");

      const today = await race(daily);
      assert.deepEqual(
        [today?.code, today?.message],
        ["53400", "clip_quota_daily"],
      );
      const retry = Number(today?.hint);
      assert.ok(
        retry > 86_000 && retry <= 86_400,
        `the retry is the first publication's day (${today?.hint})`,
      );

      const held = await race(total);
      assert.deepEqual(
        [held?.code, held?.message, held?.detail],
        ["22023", "clip_quota_total", "clips"],
      );

      // The winner of each race committed, and nothing else did.
      assert.deepEqual(await counts(daily), { clips: 1, today: 10 });
      assert.deepEqual(await counts(total), { clips: 300, today: 1 });
      assert.deepEqual(await counts(other), { clips: 0, today: 0 });
    } finally {
      for (const client of sessions) {
        await client.query("rollback").catch(() => {});
        await client.end().catch(() => {});
      }
      // The accounts take their clips with them. The queue rows those
      // deletions write and the ledger have no foreign key to remove them.
      await setup.query("rollback").catch(() => {});
      await setup.query(
        `delete from uloggd_auth."user" where id = any($1::uuid[])`,
        [accounts],
      );
      await setup.query(
        "delete from public.media_delete_queue where profile_id = any($1::uuid[])",
        [accounts],
      );
      await setup.query(
        "delete from private.rate_events where profile_id = any($1::uuid[])",
        [accounts],
      );
      await setup.end();
    }
  },
);

test("only accounts read their own quota", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "clipquotareader" });
    await tx.become("anon");
    assert.equal(
      (await refused(tx, "select * from public.clip_quota()"))?.code,
      "42501",
    );
    await tx.become("authenticated", owner);
    assert.equal(
      (await refused(tx, "select * from private.clip_quota_of($1)", [owner]))
        ?.code,
      "42501",
      "the counting helper is closed",
    );
    assert.deepEqual(await quotaOf(tx, owner), {
      today: 0,
      today_limit: 10,
      retry_after: null,
      clips: 0,
      clips_limit: 300,
      bytes: "0",
      bytes_limit: "1073741824",
    });
  });
});

test(
  "deleting a clip queues its three files, and a named video is kept",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipcleanup" });
      const leaving = await makeProfile(tx, { username: "clipleaving" });
      await asPipeline(tx, owner);
      const fields = clip(owner);
      const id = await publish(tx, owner, fields);
      const files = [
        fields.image_url!,
        fields.thumbnail_url!,
        fields.video_url!,
      ].sort();

      // The cleanup worker's question, as the worker asks it.
      const referenced = async (key: string) => {
        await asPipeline(tx);
        const [row] = await tx.query<{ referenced: boolean }>(
          "select public.media_is_referenced($1) as referenced",
          [key],
        );
        return row.referenced;
      };
      assert.equal(await referenced(fields.video_url!), true);
      assert.equal(await referenced(fields.image_url!), true);

      await tx.become("authenticated", owner);
      await tx.query("delete from public.screenshots where id = $1", [id]);
      await asSuperuser(tx);
      assert.deepEqual(await queued(tx, files), files);
      assert.equal(await referenced(fields.video_url!), false);

      // An account's deletion queues its clips' files too.
      await asPipeline(tx, leaving);
      const gone = clip(leaving, { video_container: "mp4" });
      await publish(tx, leaving, gone);
      await asSuperuser(tx);
      await tx.query("delete from public.profiles where id = $1", [leaving]);
      const goneFiles = [
        gone.image_url!,
        gone.thumbnail_url!,
        gone.video_url!,
      ].sort();
      assert.deepEqual(await queued(tx, goneFiles), goneFiles);

      // The queue takes a video key only where a clip can have one, as the
      // upload's rollback writes it.
      const queue = (key: string) =>
        refused(
          tx,
          "insert into public.media_delete_queue (storage_key, profile_id) values ($1, $2)",
          [key, owner],
        );
      assert.equal(await queue(clipKey(owner, "mp4")), null);
      assert.equal(await queue(clipKey(owner, "avif")), null);
      for (const key of [
        shotKey(owner, "webm"),
        `avatars/${owner}/${randomUUID()}.mp4`,
        `https://cdn.imgchest.com/files/${randomUUID()}.webm`,
      ])
        assert.equal((await queue(key))?.code, "23514", key);
      // The migration ledger knows the prefix and no video.
      const ledger = (key: string) =>
        refused(
          tx,
          `insert into public.media_migrations (profile_id, kind, legacy_url, storage_key)
           values ($1, 'screenshot', 'https://cdn.imgchest.com/files/x.webp', $2)`,
          [owner, key],
        );
      assert.equal(await ledger(clipKey(owner, "avif")), null);
      assert.equal((await ledger(clipKey(owner, "webm")))?.code, "23514");
    });
  },
);

test("the thumbnail backfill never takes a clip", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "clipbackfill" });
    await asSuperuser(tx);
    const backlog = async () =>
      (
        await tx.query<{ missing: string }>(
          "select missing from private.screenshot_thumbnail_backlog()",
        )
      )[0].missing;
    const before = await backlog();

    await asPipeline(tx, owner);
    const video = await publish(tx, owner);
    const image = await shot(tx, owner);
    await asSuperuser(tx);
    assert.equal(
      Number(await backlog()),
      Number(before) + 1,
      "the shot without a thumbnail counts, the clip does not",
    );
    const claimed = (
      await tx.query<{ screenshot_id: string }>(
        "select screenshot_id from private.claim_screenshot_thumbnails(batch_size => 100)",
      )
    ).map((row) => row.screenshot_id);
    assert.ok(claimed.includes(image), "the shot is claimed");
    assert.ok(!claimed.includes(video), "the clip is not");

    // Even a lease written by hand for a clip stores nothing on it.
    const token = randomUUID();
    await tx.query(
      `insert into private.screenshot_thumbnail_jobs
         (screenshot_id, lease_token, locked_until, attempts)
       values ($1, $2, now() + interval '5 minutes', 1)`,
      [video, token],
    );
    const [{ stored }] = await tx.query<{ stored: boolean }>(
      `select private.complete_screenshot_thumbnail($1, $2,
         (select image_url from public.screenshots where id = $1),
         $3, 640, 360) as stored`,
      [video, token, clipKey(owner, "webp")],
    );
    assert.equal(stored, false);
  });
});

test(
  "the export carries clips and erasure removes them",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipexport" });
      await asPipeline(tx, owner);
      const fields = clip(owner, { video_container: "mp4", audio_codec: null });
      const id = await publish(tx, owner, fields);
      const image = await shot(tx, owner);

      await tx.become("authenticated", owner);
      const [{ data }] = await tx.query<{
        data: { screenshots: Record<string, unknown>[] };
      }>("select public.export_account_data() as data");
      const exported = data.screenshots.find((row) => row.id === id);
      assert.ok(exported, "the clip is in the export");
      assert.deepEqual(
        Object.fromEntries(
          [
            "media_kind",
            "image_url",
            "thumbnail_url",
            "video_url",
            "video_container",
            "video_codec",
            "audio_codec",
            "duration_ms",
            "video_bytes",
            "frame_rate",
          ].map((column) => [column, exported[column]]),
        ),
        {
          media_kind: "video",
          image_url: fields.image_url,
          thumbnail_url: fields.thumbnail_url,
          video_url: fields.video_url,
          video_container: "mp4",
          video_codec: "h264",
          audio_codec: null,
          duration_ms: 12_000,
          video_bytes: 4_000_000,
          frame_rate: 30,
        },
      );
      assert.equal(
        data.screenshots.find((row) => row.id === image)?.media_kind,
        "image",
      );

      await tx.query("select public.erase_account_data('screenshots')");
      await asSuperuser(tx);
      const [{ left }] = await tx.query<{ left: string }>(
        "select count(*) as left from public.screenshots where profile_id = $1",
        [owner],
      );
      assert.equal(left, "0");
      const files = [
        fields.image_url!,
        fields.thumbnail_url!,
        fields.video_url!,
      ].sort();
      assert.deepEqual(await queued(tx, files), files);
    });
  },
);

test(
  "a clip is read by whoever may read a shot, and no one else",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipreader" });
      const follower = await makeProfile(tx, { username: "clipfollower" });
      const stranger = await makeProfile(tx, { username: "clipstranger" });
      const blocked = await makeProfile(tx, { username: "clipblocked" });
      const moderator = await makeProfile(tx, {
        username: "clipmoderator",
        role: "MODERATOR",
      });
      await asPipeline(tx, owner);
      const open = await publish(tx, owner);
      const hidden = await publish(
        tx,
        owner,
        clip(owner, { visibility: "PRIVATE" }),
      );
      const followers = await publish(
        tx,
        owner,
        clip(owner, { visibility: "FOLLOWERS" }),
      );
      await asSuperuser(tx);
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [follower, owner],
      );
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [owner, blocked],
      );

      const sees = async () =>
        (
          await tx.query<{ id: string; video_url: string }>(
            `select id, video_url from public.screenshots
              where id = any($1::uuid[])`,
            [[open, hidden, followers]],
          )
        )
          .map((row) => {
            assert.ok(row.video_url.startsWith(`clips/${owner}/`));
            return row.id;
          })
          .sort();

      await tx.become("anon");
      assert.deepEqual(await sees(), [open], "a visitor");
      await tx.become("authenticated", stranger);
      assert.deepEqual(await sees(), [open], "a stranger");
      await tx.become("authenticated", follower);
      assert.deepEqual(await sees(), [open, followers].sort(), "a follower");
      await tx.become("authenticated", blocked);
      assert.deepEqual(await sees(), [], "somebody the owner blocked");
      await tx.become("authenticated", owner);
      assert.deepEqual(
        await sees(),
        [open, hidden, followers].sort(),
        "the owner",
      );

      // Removed by staff: gone for the owner, still there for staff.
      await tx.become("authenticated", moderator);
      const [{ removed }] = await tx.query<{ removed: boolean }>(
        "select public.moderate_screenshot($1, 'Clip removed') as removed",
        [open],
      );
      assert.equal(removed, true);
      await tx.become("anon");
      assert.deepEqual(await sees(), []);
      await tx.become("authenticated", moderator);
      assert.ok((await sees()).includes(open));
    });
  },
);

test(
  "a moderator sees what kind of capture was reported and can play a clip",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "clipreported" });
      const reporter = await makeProfile(tx, { username: "clipreporter" });
      const moderator = await makeProfile(tx, {
        username: "clipcasemod",
        role: "MODERATOR",
      });
      await asPipeline(tx, owner);
      const fields = clip(owner, { duration_ms: 42_000 });
      const video = await publish(tx, owner, fields);
      const image = await shot(tx, owner);
      await asSuperuser(tx);
      for (const target of [video, image])
        await tx.query(
          `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, 'SCREENSHOT', $3, 'SPAM')`,
          [reporter, owner, target],
        );

      await tx.become("authenticated", moderator);
      const target = async (id: string) => {
        const [{ detail }] = await tx.query<{
          detail: { case: { target: Record<string, unknown> } };
        }>("select public.moderation_case($1) as detail", [`SCREENSHOT:${id}`]);
        const read = detail.case.target;
        return {
          media_kind: read.media_kind,
          image_url: read.image_url,
          video_url: read.video_url,
          duration_ms: read.duration_ms,
        };
      };
      assert.deepEqual(await target(video), {
        media_kind: "video",
        image_url: fields.image_url,
        video_url: fields.video_url,
        duration_ms: 42_000,
      });
      assert.deepEqual((await target(image)).media_kind, "image");
      assert.equal((await target(image)).video_url, null);

      // The queue's rows carry the same target.
      const rows = await tx.query<{
        case_key: string;
        target: { media_kind?: string; video_url?: string };
      }>(
        `select case_key, target from public.moderation_cases(
           case_keys => array[$1, $2])`,
        [`SCREENSHOT:${video}`, `SCREENSHOT:${image}`],
      );
      const byKey = Object.fromEntries(rows.map((row) => [row.case_key, row]));
      assert.equal(byKey[`SCREENSHOT:${video}`]?.target.media_kind, "video");
      assert.equal(
        byKey[`SCREENSHOT:${video}`]?.target.video_url,
        fields.video_url,
      );
      assert.equal(byKey[`SCREENSHOT:${image}`]?.target.media_kind, "image");

      // Removing a clip is removing a screenshot.
      const [{ removed }] = await tx.query<{ removed: boolean }>(
        "select public.moderate_screenshot($1, 'Not allowed') as removed",
        [video],
      );
      assert.equal(removed, true);
      assert.equal((await quotaOf(tx, owner)).clips, 0);
    });
  },
);

test("the Drizzle twin names every column of the table", { skip }, async () =>
  withRollback(async (tx) => {
    const stored = (
      await tx.query<{ column_name: string }>(
        `select column_name from information_schema.columns
          where table_schema = 'public' and table_name = 'screenshots'
          order by column_name`,
      )
    )
      .map((row) => row.column_name)
      .sort();
    const twin = Object.values(getTableColumns(screenshots))
      .map((column) => column.name)
      .sort();
    assert.deepEqual(twin, stored);
  }),
);

test("0136 is safe to run twice", { skip }, async () =>
  withRollback(async (tx) => {
    const shape = () =>
      tx.query<{ name: string; definition: string; validated: boolean }>(
        `select conname as name, pg_get_constraintdef(oid) as definition,
                convalidated as validated
           from pg_constraint
          where conrelid = any(array['public.screenshots'::regclass,
                  'public.media_delete_queue'::regclass,
                  'public.media_migrations'::regclass])
          union all
         select tgname, pg_get_triggerdef(oid), true
           from pg_trigger
          where tgrelid = 'public.screenshots'::regclass and not tgisinternal
          order by 1`,
      );
    const before = await shape();
    // Two of the functions 0136 replaced read tables that 0145 dropped; the
    // bodies were checked when 0136 was applied, and here they are created
    // again without being checked.
    await tx.query("set local check_function_bodies = off");
    const sql = await readFile(MIGRATION, "utf8");
    await tx.query(sql);
    await tx.query(sql);
    assert.deepEqual(await shape(), before);
    const names = before.map((row) => row.name);
    for (const name of [
      "screenshots_media_kind_check",
      "screenshots_media_kind_columns_check",
      "screenshots_video_format_check",
      "screenshots_video_url_check",
      "screenshot_clip_quota",
      "screenshot_media_fixed",
      "screenshot_video_cleanup",
    ])
      assert.ok(names.includes(name), name);
  }),
);

/** The table locks `pid` holds in `public`, other than ACCESS SHARE. */
async function strongLocks(watch: Client, pid: number) {
  const { rows } = await watch.query<{ relname: string; mode: string }>(
    `select distinct c.relname, l.mode
       from pg_locks l
       join pg_class c on c.oid = l.relation
       join pg_namespace n on n.oid = c.relnamespace
      where l.pid = $1 and l.locktype = 'relation' and l.granted
        and n.nspname = 'public' and c.relkind in ('r', 'p')
        and l.mode = 'AccessExclusiveLock'
      order by c.relname`,
    [pid],
  );
  return rows.map((row) => `${row.relname} ${row.mode}`);
}

test(
  "0136 takes the capture table and the two queues, and reads the rest",
  { skip },
  async () => {
    const watch = new Client({ connectionString: DATABASE_URL });
    await watch.connect();
    const step = new Client({ connectionString: DATABASE_URL });
    await step.connect();
    try {
      const {
        rows: [{ pid }],
      } = await step.query<{ pid: number }>("select pg_backend_pid() as pid");
      await step.query("begin");
      await step.query(
        "select set_config('lock_timeout', '8s', true), set_config('statement_timeout', '60s', true), set_config('check_function_bodies', 'off', true)",
      );
      await step.query(await readFile(MIGRATION, "utf8"));
      assert.deepEqual(await strongLocks(watch, pid), [
        "media_delete_queue AccessExclusiveLock",
        "media_migrations AccessExclusiveLock",
        "screenshots AccessExclusiveLock",
      ]);
      // Elsewhere nothing but ACCESS SHARE, so profiles and the rest stay
      // writable. Applied, 0136 also took ROW EXCLUSIVE on the backfill's
      // job table, from checking the claim's body (which writes it); the
      // bodies are not checked here (see the test above), so that one is
      // not taken.
      const { rows } = await watch.query<{ lock: string }>(
        `select distinct n.nspname || '.' || c.relname || ' ' || l.mode as lock
           from pg_locks l
           join pg_class c on c.oid = l.relation
           join pg_namespace n on n.oid = c.relnamespace
          where l.pid = $1 and l.locktype = 'relation' and l.granted
            and n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
            and l.mode <> 'AccessShareLock'
            and c.relname not in ('screenshots', 'media_delete_queue', 'media_migrations')`,
        [pid],
      );
      assert.deepEqual(
        rows.map((row) => row.lock),
        [],
      );
    } finally {
      await step.query("rollback").catch(() => {});
      await step.end().catch(() => {});
      await watch.end();
    }
  },
);
