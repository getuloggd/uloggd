import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What the Galeria's routes answer, and what they ask the clip pipeline, the
 * image host and the database: publishing a clip through the website's
 * `POST /api/screenshots` and the API's `POST /api/v1/screenshots`, and
 * every read that carries a screenshot saying whether it is a shot or a
 * clip.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the rate counter, the transactions, the media queue, the image
 * host, the pipelines and the catalogue replaced, so the refusals, the
 * envelopes and the rows written here are the ones a request meets. What the
 * quotas then do with real rows is tests/db/gallery-clips.test.mts.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/gallery-probe.mts",
);

type Answer = {
  status: number;
  retryAfter: string | null;
  cacheControl: string | null;
  body: {
    data?: Record<string, unknown> & { [key: string]: unknown };
    error?:
      string | ({ code: string; message: string } & Record<string, unknown>);
    [key: string]: unknown;
  } | null;
  calls: { sql: string; values: unknown[] }[];
  quotaReads: number;
  processed: { bytes: number; posterMs: number | undefined }[];
  uploaded: string[];
  inserted: Record<string, unknown>[];
  rolledBack: string[];
};

let probed: Promise<{
  viewer: string;
  owner: string;
  helpers: Record<string, unknown>;
  answers: Record<string, Answer>;
}>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
const answer = async (name: string) => {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
};

/** The website's `{ error }` refusal, and that nothing was decoded or stored. */
function siteRefused(found: Answer, status: number, error: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body?.error, error);
}
/** The API's `{ error: { code, reason } }` refusal. */
function apiRefused(
  found: Answer,
  status: number,
  code: string,
  reason?: string,
) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  const error = found.body?.error as Record<string, unknown>;
  assert.equal(error?.code, code);
  if (reason !== undefined) assert.equal(error?.reason, reason);
}
function nothingSpent(found: Answer, name: string) {
  assert.deepEqual(found.processed, [], `${name} decoded the clip`);
  assert.deepEqual(found.uploaded, [], `${name} stored a file`);
  assert.deepEqual(found.inserted, [], `${name} wrote a row`);
}

const clipKey = (viewer: string, extension: string) =>
  new RegExp(`^clips/${viewer}/[0-9a-f-]{36}\\.${extension}$`);

test("the website publishes a WebM clip with every video column, and answers its id and kind", async () => {
  const { viewer } = await probe();
  const found = await answer("siteWebm");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  assert.deepEqual(found.body, { id: "Gal1ery0K9", kind: "clip" });
  // The poster moment, rounded, reached the pipeline with the whole file.
  assert.deepEqual(found.processed, [{ bytes: 2048, posterMs: 1500 }]);
  assert.equal(found.quotaReads, 1);
  const [row] = found.inserted;
  assert.equal(row.profileId, viewer);
  assert.equal(row.mediaKind, "video");
  assert.match(String(row.videoUrl), clipKey(viewer, "webm"));
  assert.match(String(row.imageUrl), clipKey(viewer, "avif"));
  assert.match(String(row.thumbnailUrl), clipKey(viewer, "webp"));
  assert.deepEqual(
    {
      videoContainer: row.videoContainer,
      videoCodec: row.videoCodec,
      audioCodec: row.audioCodec,
      durationMs: row.durationMs,
      videoBytes: row.videoBytes,
      frameRate: row.frameRate,
      width: row.width,
      height: row.height,
      thumbnailWidth: row.thumbnailWidth,
      thumbnailHeight: row.thumbnailHeight,
      igdbId: row.igdbId,
      gameSlug: row.gameSlug,
      description: row.description,
      containsSpoilers: row.containsSpoilers,
      visibility: row.visibility,
      commentsScope: row.commentsScope,
      sensitive: row.sensitive,
      sensitiveDetected: row.sensitiveDetected,
    },
    {
      videoContainer: "webm",
      videoCodec: "vp9",
      audioCodec: "opus",
      durationMs: 12_480,
      videoBytes: 4_000_000,
      // 29.97002997 as the probe measured it, to the column's two decimals.
      frameRate: 29.97,
      width: 1920,
      height: 1080,
      thumbnailWidth: 640,
      thumbnailHeight: 360,
      igdbId: 900_001,
      gameSlug: "e2e-game-1",
      description: "The first boss",
      containsSpoilers: true,
      visibility: "FOLLOWERS",
      commentsScope: "FOLLOWERS",
      sensitive: false,
      sensitiveDetected: false,
    },
  );
  assert.deepEqual(found.rolledBack, []);
});

test("an MP4 clip is H.264 and AAC, and the browser's picture verdict is not a clip's", async () => {
  const { viewer } = await probe();
  const found = await answer("siteMp4");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  assert.equal(found.body?.kind, "clip");
  const [row] = found.inserted;
  assert.match(String(row.videoUrl), clipKey(viewer, "mp4"));
  assert.deepEqual(
    [row.videoContainer, row.videoCodec, row.audioCodec],
    ["mp4", "h264", "aac"],
  );
  // sensitiveAuto is the browser's screening of a picture; nothing in the
  // browser screens a clip, so it decides nothing here.
  assert.equal(row.sensitive, false);
  assert.equal(row.sensitiveDetected, false);
  // Without posterMs the poster is the first frame.
  assert.equal(found.processed[0].posterMs, 0);

  const flagged = await answer("siteServerSensitive");
  assert.equal(flagged.inserted[0].sensitive, true);
  assert.equal(flagged.inserted[0].sensitiveDetected, true);
  const marked = await answer("siteAuthorSensitive");
  assert.equal(marked.inserted[0].sensitive, true);
  assert.equal(marked.inserted[0].sensitiveDetected, false);
});

test("a clip the probe refuses is answered with its code, and nothing is stored", async () => {
  for (const code of [
    "clip_container",
    "clip_codec",
    "clip_tracks",
    "clip_duration",
    "clip_size",
    "clip_dimensions",
    "clip_keyframes",
    "clip_corrupt",
  ]) {
    const found = await answer(`siteRefused_${code}`);
    siteRefused(found, 400, code);
    assert.deepEqual(found.uploaded, [], code);
    assert.deepEqual(found.inserted, [], code);
  }
  // The poster frame staying too heavy is the poster's fault, not the
  // clip's: another moment is the way through.
  siteRefused(await answer("siteRefused_too_heavy"), 400, "clip_poster");
});

test("a full account is refused before its clip is decoded", async () => {
  const daily = await answer("siteQuotaDaily");
  siteRefused(daily, 429, "clip_quota_daily");
  assert.equal(daily.body?.retry_after, 3600);
  assert.equal(daily.retryAfter, "3600");
  nothingSpent(daily, "a full day");

  // A full account before a full day, as the database checks: waiting would
  // not help it.
  const clips = await answer("siteQuotaClips");
  siteRefused(clips, 409, "clip_quota_total");
  assert.equal(clips.body?.limit, "clips");
  nothingSpent(clips, "300 clips");

  const bytes = await answer("siteQuotaBytes");
  siteRefused(bytes, 409, "clip_quota_total");
  assert.equal(bytes.body?.limit, "bytes");
  nothingSpent(bytes, "1 GiB");

  const unreadable = await answer("siteQuotaUnreadable");
  siteRefused(unreadable, 503, "service_unavailable");
  nothingSpent(unreadable, "an unreadable quota");
});

test("a quota the insert hits takes the three files down again and says which", async () => {
  const daily = await answer("siteInsertDaily");
  siteRefused(daily, 429, "clip_quota_daily");
  // The seconds the database said, from its HINT, through Drizzle's wrapper.
  assert.equal(daily.body?.retry_after, 120);
  assert.equal(daily.uploaded.length, 3);
  assert.deepEqual(daily.rolledBack, daily.uploaded);

  const bytes = await answer("siteInsertBytes");
  siteRefused(bytes, 409, "clip_quota_total");
  assert.equal(bytes.body?.limit, "bytes");
  assert.deepEqual(bytes.rolledBack, bytes.uploaded);

  const failed = await answer("siteInsertFailed");
  siteRefused(failed, 500, "publish_failed");
  assert.equal(failed.rolledBack.length, 3);
  assert.deepEqual(failed.rolledBack, failed.uploaded);
});

test("a busy worker, a screening fault and a failed upload are the server's, and store nothing", async () => {
  const busy = await answer("siteBusy");
  siteRefused(busy, 503, "busy");
  assert.deepEqual(busy.uploaded, []);
  const screening = await answer("siteScreening");
  siteRefused(screening, 503, "screening_unavailable");
  assert.deepEqual(screening.uploaded, []);
  const upload = await answer("siteUploadFailed");
  siteRefused(upload, 502, "upload_failed");
  assert.deepEqual(upload.inserted, []);
  assert.deepEqual(upload.rolledBack, []);
});

test("a clip never comes from a draft or beside a picture, and is held to its own size", async () => {
  for (const name of [
    "siteDraft",
    "siteBoth",
    "siteBadPoster",
    "siteBadGame",
  ]) {
    const found = await answer(name);
    siteRefused(found, 400, "invalid_input");
    assert.equal(found.quotaReads, 0, name);
    nothingSpent(found, name);
  }
  const over = await answer("siteOversize");
  siteRefused(over, 400, "clip_size");
  assert.equal(over.quotaReads, 0);
  nothingSpent(over, "a clip over 7 MiB");
  // Exactly 7 MiB is a clip.
  const at = await answer("siteAtLimit");
  assert.equal(at.status, 201, JSON.stringify(at.body));
  assert.equal(at.processed[0].bytes, 7 * 1024 * 1024);

  // The 20 an hour count clips with shots, before the quota is read.
  const hourly = await answer("siteHourly");
  siteRefused(hourly, 429, "rate_limited");
  assert.equal(hourly.quotaReads, 0);
  nothingSpent(hourly, "the hourly limit");

  // A body over a picture's is refused before the form is read.
  siteRefused(await answer("siteBody"), 413, "transport_too_large");
  siteRefused(await answer("siteNobody"), 401, "unauthorized");
});

test("a picture is published as before, and answers its kind", async () => {
  const found = await answer("siteShot");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  assert.deepEqual(found.body, { id: "Gal1ery0K9", kind: "shot" });
  assert.equal(found.quotaReads, 0);
  assert.deepEqual(found.processed, []);
  assert.equal(found.inserted[0].mediaKind, undefined);
});

test("the API publishes a clip and answers it as every read does", async () => {
  const { viewer } = await probe();
  const found = await answer("apiWebm");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  const data = found.body!.data!;
  assert.equal(data.kind, "clip");
  assert.ok(!("media_kind" in data));
  assert.match(
    String(data.video_url),
    new RegExp(`^https?://.+/clips/${viewer}/[0-9a-f-]{36}\\.webm$`),
  );
  assert.match(
    String(data.image_url),
    new RegExp(`^https?://.+/clips/${viewer}/[0-9a-f-]{36}\\.avif$`),
  );
  assert.deepEqual(
    [
      data.video_container,
      data.video_codec,
      data.audio_codec,
      data.duration_ms,
      data.frame_rate,
      data.video_bytes,
      data.contains_spoilers,
    ],
    ["webm", "vp9", "opus", 12_480, 29.97, 4_000_000, true],
  );
  assert.deepEqual(found.processed, [{ bytes: 2048, posterMs: 2000 }]);
  // The API sends no comments scope: the column's default.
  assert.equal(found.inserted[0].commentsScope, undefined);

  const key = await answer("apiMp4WithKey");
  assert.equal(key.status, 201, JSON.stringify(key.body));
  assert.equal(key.body!.data!.video_codec, "h264");
  apiRefused(await answer("apiReadKey"), 403, "insufficient_scope");
});

test("the API refuses a clip with a stable reason beside its error code", async () => {
  apiRefused(await answer("apiCodec"), 400, "invalid_request", "clip_codec");
  apiRefused(await answer("apiPoster"), 400, "invalid_request", "clip_poster");
  const daily = await answer("apiQuotaDaily");
  apiRefused(daily, 429, "rate_limited", "clip_quota_daily");
  assert.equal(
    (daily.body!.error as Record<string, unknown>).retry_after,
    5400,
  );
  nothingSpent(daily, "the API's full day");
  const clips = await answer("apiQuotaClips");
  apiRefused(clips, 409, "conflict", "clip_quota_total");
  assert.equal((clips.body!.error as Record<string, unknown>).limit, "clips");
  const raced = await answer("apiInsertDaily");
  apiRefused(raced, 429, "rate_limited", "clip_quota_daily");
  assert.equal((raced.body!.error as Record<string, unknown>).retry_after, 77);
  assert.deepEqual(raced.rolledBack, raced.uploaded);
  const busy = await answer("apiBusy");
  apiRefused(busy, 429, "rate_limited", "busy");
  assert.equal((busy.body!.error as Record<string, unknown>).retry_after, 5);
  apiRefused(
    await answer("apiScreening"),
    500,
    "internal",
    "screening_unavailable",
  );
  apiRefused(await answer("apiUploadFailed"), 500, "internal", "upload_failed");
  const over = await answer("apiOversize");
  apiRefused(over, 400, "invalid_request", "clip_size");
  nothingSpent(over, "the API's 7 MiB");
  apiRefused(await answer("apiBoth"), 400, "invalid_request");
  apiRefused(await answer("apiBadPoster"), 400, "invalid_request");
  const hourly = await answer("apiHourly");
  apiRefused(hourly, 429, "rate_limited");
  assert.equal(
    (hourly.body!.error as Record<string, unknown>).retry_after,
    3600,
  );
  assert.equal(hourly.quotaReads, 0);
  // The hour counts shots and clips together, and says so on either path.
  const shotHourly = await answer("apiShotHourly");
  apiRefused(shotHourly, 429, "rate_limited");
  assert.deepEqual(shotHourly.uploaded, []);
  for (const found of [hourly, shotHourly])
    assert.match(
      String((found.body!.error as Record<string, unknown>).message),
      /20 shots and clips an hour/,
    );
  // Refused before the form is read, so it cannot say which kind it was.
  const body = await answer("apiBody");
  apiRefused(body, 400, "invalid_request", "too_large");
  const bodyMessage = String(
    (body.body!.error as Record<string, unknown>).message,
  );
  assert.match(bodyMessage, /picture/);
  assert.match(bodyMessage, /clip/);
  assert.doesNotMatch(bodyMessage, /^image /);

  const shot = await answer("apiShot");
  assert.equal(shot.status, 201, JSON.stringify(shot.body));
  assert.equal(shot.body!.data!.kind, "shot");
  for (const field of ["media_kind", "video_url", "frame_rate", "duration_ms"])
    assert.ok(!(field in shot.body!.data!), `a shot carries ${field}`);
});

test("every read says shot or clip, and a clip carries its video", async () => {
  const list = await answer("ownList");
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const [clip, shot] = list.body!.data as unknown as Record<string, unknown>[];
  assert.equal(clip.kind, "clip");
  assert.match(String(clip.video_url), /^https?:\/\/.+\/clips\/.+\.mp4$/);
  assert.equal(clip.frame_rate, 60);
  assert.equal(clip.audio_codec, "aac");
  assert.equal(shot.kind, "shot");
  assert.ok(!("video_url" in shot) && !("media_kind" in shot));
  assert.ok(!("total_count" in clip));
  assert.equal((list.body!.page as { total_items: number }).total_items, 2);

  const detail = await answer("detailClip");
  assert.equal(detail.status, 200, JSON.stringify(detail.body));
  assert.equal(detail.body!.data!.kind, "clip");
  assert.equal(detail.body!.data!.duration_ms, 31_000);
  assert.match(String(detail.body!.data!.video_url), /^https?:\/\/.+\.mp4$/);
  const read = detail.calls.find((call) =>
    call.sql.startsWith("select item.id"),
  )!;
  assert.match(read.sql, /item\.media_kind,item\.video_url/);

  const patched = await answer("patchClip");
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body!.data!.kind, "clip");
  assert.equal(patched.body!.data!.frame_rate, 60);

  const feed = await answer("feed");
  assert.equal(feed.status, 200, JSON.stringify(feed.body));
  const [clipEntry, shotEntry] = feed.body!.data as unknown as Record<
    string,
    unknown
  >[];
  assert.equal(clipEntry.mediaKind, "clip");
  assert.match(String(clipEntry.videoUrl), /^https?:\/\/.+\/clips\/.+\.mp4$/);
  assert.equal(clipEntry.durationMs, 31_000);
  assert.equal(shotEntry.mediaKind, "shot");
  assert.equal(shotEntry.videoUrl, undefined);
  const feedSql = feed.calls.find((call) =>
    call.sql.startsWith("select item.id"),
  )!;
  assert.match(
    feedSql.sql,
    /item\.media_kind,item\.video_url,item\.duration_ms/,
  );

  const moments = await answer("journeyMoments");
  assert.equal(moments.status, 200, JSON.stringify(moments.body));
  const [first, second] = moments.body!.shots as Record<string, unknown>[];
  assert.equal(first.kind, "clip");
  assert.match(String(first.video_url), /^https?:\/\/.+\.mp4$/);
  assert.equal(second.kind, "shot");
  assert.ok(!("video_url" in second));
  // The 24 are a preview: the total is counted over every picture the run
  // claims, each once however often it was claimed, and the count is not a
  // field of any picture.
  assert.equal(moments.body!.moment_count, 30);
  assert.ok(!("claimed" in first) && !("claimed" in second));
  const momentSql = moments.calls.find((call) =>
    call.sql.startsWith("select claim.public_id"),
  )!;
  assert.match(momentSql.sql, /select distinct on \(shot\.id\)/);
  assert.match(momentSql.sql, /count\(\*\) over \(\) as claimed/);
  assert.match(momentSql.sql, /limit \$2$/);
  assert.equal(momentSql.values[1], 24);

  const events = await answer("entryEvents");
  assert.equal(events.status, 200, JSON.stringify(events.body));
  const eventSql = events.calls.find((call) =>
    call.sql.includes("from public.diary_entry_events event"),
  )!;
  assert.match(
    eventSql.sql,
    /case when shot\.id is null then null when shot\.media_kind = 'video' then 'clip' else 'shot' end as screenshot_kind/,
  );
  // The moment's own marks: the timeline veils a marked shot and never
  // previews a marked clip, and reads a missing mark as unmarked.
  assert.match(eventSql.sql, /shot\.contains_spoilers, shot\.sensitive/);

  const index = await answer("index");
  assert.equal(index.status, 200, JSON.stringify(index.body));
  const shots = (index.body!.data as unknown as Record<string, unknown[]>)
    .screenshots as Record<string, unknown>[];
  assert.deepEqual(
    shots.map((row) => [row.public_id, row.kind]),
    [
      ["Vid9Rq7Ab3", "clip"],
      ["Pic9Rq7Ab3", "shot"],
    ],
  );
  const reviews = (index.body!.data as unknown as Record<string, unknown[]>)
    .reviews;
  assert.deepEqual(reviews, []);
});

test("the public gallery is kept briefly for nobody, and never for a signed-in reader, whose hearts it carries", async () => {
  // Every item carries the reader's like mark, which its heart toggles: a
  // copy from before a like would draw it empty and turn the next press
  // into an unlike, because `POST /api/v1/likes` flips.
  const anonymous = await answer("feed");
  assert.match(anonymous.cacheControl ?? "", /^private, max-age=30\b/);
  const signedIn = await answer("feedSignedIn");
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const items = signedIn.body!.data as unknown as Record<string, unknown>[];
  assert.equal(items.length, 2);
  assert.ok(items.every((item) => "likedByViewer" in item));
  assert.equal(signedIn.cacheControl, null);
});

test("a notification about a clip opens the clip's page, and one about a shot the shot's", async () => {
  const found = await answer("notifications");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.deepEqual(
    (found.body!.data as unknown as { path: string }[]).map((row) => row.path),
    [
      "clip/Vid9Rq7Ab3",
      "shot/Pic9Rq7Ab3",
      "clip/Vid9Rq7Ab3#comment-Comm000001",
      "shot/Pic9Rq7Ab3#comment-Comm000002",
    ],
  );
  const query = found.calls.find((call) =>
    call.sql.startsWith("select notification.id"),
  )!;
  assert.match(
    query.sql,
    /coalesce\(liked_shot\.media_kind, parent_shot\.media_kind\) as screenshot_media_kind/,
  );
});

test("the clip helpers: two decimals of frame rate, a poster moment within 60 s, and the quota codes", async () => {
  const { helpers } = await probe();
  assert.deepEqual(helpers.frameRates, [29.97, 60, 0.01, 24]);
  assert.deepEqual(helpers.posters, [0, 0, 0, 1501, 60000, null, null, null]);
  // Drizzle's wrapper and the driver's own error read the same.
  assert.deepEqual(helpers.wrapped, {
    code: "22023",
    message: "clip_quota_total",
    detail: "clips",
    hint: "x",
  });
  assert.deepEqual(helpers.raw, {
    code: "53400",
    message: "clip_quota_daily",
    detail: null,
    hint: "30",
  });
  // Another 53400 (an allowance of some other action) is not a clip quota.
  assert.equal(helpers.noQuota, null);
});
