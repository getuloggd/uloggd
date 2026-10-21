import { mock } from "node:test";
import { ClipProcessingBusyError } from "@/server/media/image-processing";

/**
 * Runs the Galeria's routes (the website's `POST /api/screenshots`, the API's
 * `POST` and `GET /api/v1/screenshots`, `GET` and `PATCH
 * /api/v1/screenshots/{id}`, and the reads that carry a screenshot: the
 * activity feed, a journey's moments, the site index and the notifications)
 * against a database, a clip pipeline and an image host that only record
 * what they are asked, and prints each answer beside what was asked. Run in
 * a child process by `tests/unit/server/api/gallery-routes.test.mts`: module
 * mocks have to be in place before a route is imported, and the routes'
 * `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, the rate counter, the
 * transactions (the API's client and the Drizzle one the media records
 * write through), the media queue, the image host, the clip pipeline, the
 * picture pipeline and the catalogue. The routes, `apiRoute`, the media
 * records (`publishScreenshot`, `readClipQuota`), the clip publishing step
 * and its refusal translation are the real ones.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const CONTENT = "00000000-0000-4000-8000-000000000003";
const keyOf = (prefix: string, n: number, extension: string) =>
  `${prefix}/${VIEWER}/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.${extension}`;

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];
type Quota = {
  today: number;
  today_limit: number;
  retry_after: number | null;
  clips: number;
  clips_limit: number;
  bytes: string;
  bytes_limit: string;
};

const ROOMY: Quota = {
  today: 2,
  today_limit: 10,
  retry_after: null,
  clips: 12,
  clips_limit: 300,
  bytes: "48000000",
  bytes_limit: "1073741824",
};

/** One scenario's edges: what each of them answers. */
type Scenario = {
  identity?: "session" | "none" | { key: string };
  hourly?: number;
  quota?: Quota | Error;
  pipeline?: "webm" | "mp4" | Error;
  sensitive?: boolean;
  upload?: Error;
  insert?: Error;
  responder?: Responder;
};

let scenario: Scenario = {};
let calls: Call[] = [];
let quotaReads = 0;
let processed: { bytes: number; posterMs: number | undefined }[] = [];
let uploaded: string[] = [];
let inserted: Record<string, unknown>[] = [];
let rolledBack: string[] = [];

class InvalidUserClipError extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message);
  }
}

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async () => {
      const who = scenario.identity ?? "session";
      if (who === "none") return null;
      if (typeof who === "object")
        return {
          kind: "key",
          keyId: "key",
          profileId: VIEWER,
          scopes: who.key ? who.key.split(",") : [],
        };
      return {
        kind: "session",
        profileId: VIEWER,
        sessionId: "session",
        mfaVerified: true,
      };
    },
  },
});
mock.module("@/server/auth/session", {
  namedExports: {
    getAuthUser: async () =>
      scenario.identity === "none"
        ? null
        : {
            id: VIEWER,
            email: null,
            sessionId: "session",
            mfaVerified: true,
            passkeyVerified: false,
          },
  },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({
      allowed: true,
      limit: 60,
      remaining: 59,
      reset: new Date(0),
    }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
/** The API's transaction: the reads the routes write themselves. */
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      _profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string, values: unknown[] = []) => {
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, values });
          if (
            clean.startsWith("select count(*) as count from public.screenshots")
          )
            return { rows: [{ count: String(scenario.hourly ?? 0) }] };
          return { rows: scenario.responder?.(clean, values) ?? [] };
        },
      }),
  },
});

/**
 * The row the insert stores, by column name: the values it was given and the
 * table's defaults for the rest. `returning` answers only what its caller
 * projects from it.
 */
function stored(values: Record<string, unknown>): Record<string, unknown> {
  return {
    id: values.id,
    public_id: "Gal1ery0K9",
    igdb_id: values.igdbId,
    game_slug: values.gameSlug,
    image_url: values.imageUrl,
    thumbnail_url: values.thumbnailUrl ?? null,
    thumbnail_width: values.thumbnailWidth ?? null,
    thumbnail_height: values.thumbnailHeight ?? null,
    description: values.description ?? null,
    contains_spoilers: values.containsSpoilers ?? false,
    sensitive: values.sensitive ?? false,
    visibility: values.visibility ?? "PUBLIC",
    width: values.width,
    height: values.height,
    created_at: "2026-10-19T21:00:00.000Z",
    media_kind: values.mediaKind ?? "image",
    video_url: values.videoUrl ?? null,
    video_container: values.videoContainer ?? null,
    video_codec: values.videoCodec ?? null,
    audio_codec: values.audioCodec ?? null,
    duration_ms: values.durationMs ?? null,
    // Drizzle's numeric in number mode.
    frame_rate: values.frameRate ?? null,
    video_bytes: values.videoBytes ?? null,
  };
}
/**
 * What Drizzle's `returning(projection)` answers: each projected column,
 * under the projection's key, and nothing else, so a column the media
 * records forget to return is missing here as it would be from the database.
 */
function projected(
  row: Record<string, unknown>,
  projection: Record<string, { name: string }> | undefined,
) {
  if (!projection)
    throw new Error("the fake insert answers a projected returning() only");
  return Object.fromEntries(
    Object.entries(projection).map(([key, column]) => {
      if (!(column.name in row))
        throw new Error(`the fake insert does not hold ${column.name}`);
      return [key, row[column.name]];
    }),
  );
}
/** The Drizzle client the media records use, as far as they use it. */
const records = {
  select: () => records,
  from: () => records,
  // `countScreenshots` awaits the filter; `readScreenshotDraft` limits it.
  where: () =>
    Object.assign(Promise.resolve([{ count: scenario.hourly ?? 0 }]), {
      limit: async () => [],
    }),
  insert: () => ({
    values: (values: Record<string, unknown>) => {
      inserted.push(values);
      return {
        returning: async (projection?: Record<string, { name: string }>) => {
          if (scenario.insert) throw scenario.insert;
          return [projected(stored(values), projection)];
        },
      };
    },
  }),
  execute: async () => {
    quotaReads += 1;
    const quota = scenario.quota ?? ROOMY;
    if (quota instanceof Error) throw quota;
    return { rows: [quota] };
  },
};
mock.module("@/server/db/owned-database", {
  namedExports: {
    ownedDatabase: async (
      _owner: unknown,
      run: (database: unknown) => Promise<unknown>,
    ) => run(records),
    backendOwnedDatabase: async (
      _owner: unknown,
      run: (database: unknown) => Promise<unknown>,
    ) => run(records),
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: {
    scheduleMediaCleanup: () => {},
    drainMediaCleanup: async () => {},
    rollbackMedia: async (key: string) => {
      rolledBack.push(key);
    },
  },
});
mock.module("@/integrations/square/square-blob", {
  namedExports: {
    squareBlobConfigured: () => true,
    uploadImage: async () => {
      const key = keyOf("screenshots", 21, "avif");
      uploaded.push(key);
      return { key, url: `https://media.test/${key}` };
    },
    uploadClip: async (clip: { video: { extension: string } }) => {
      if (scenario.upload) throw scenario.upload;
      const files = {
        video: keyOf("clips", 11, clip.video.extension),
        poster: keyOf("clips", 12, "avif"),
        thumbnail: keyOf("clips", 13, "webp"),
      };
      uploaded.push(files.video, files.poster, files.thumbnail);
      return {
        video: { key: files.video, url: `https://media.test/${files.video}` },
        poster: {
          key: files.poster,
          url: `https://media.test/${files.poster}`,
        },
        thumbnail: {
          key: files.thumbnail,
          url: `https://media.test/${files.thumbnail}`,
        },
      };
    },
    removeImage: async () => {},
    newMediaKey: () => keyOf("screenshots", 22, "avif"),
    verifyStoredImage: async () => true,
  },
});
mock.module("@/server/media/user-clip", {
  namedExports: {
    InvalidUserClipError,
    processUserClip: async (
      input: Buffer,
      options: { posterMs?: number } = {},
    ) => {
      processed.push({ bytes: input.length, posterMs: options.posterMs });
      const made = scenario.pipeline ?? "webm";
      if (made instanceof Error) throw made;
      const webm = made === "webm";
      const image = (width: number, height: number, extension: string) => ({
        buffer: Buffer.from(extension),
        extension,
        contentType: `image/${extension}`,
        optimizedBytes: 1000,
        width,
        height,
      });
      return {
        video: {
          buffer: Buffer.from("video"),
          extension: made,
          contentType: `video/${made}`,
          optimizedBytes: 4_000_000,
          probe: {},
          container: made,
          codec: webm ? "vp9" : "h264",
          audioCodec: webm ? "opus" : "aac",
          width: 1920,
          height: 1080,
          durationMs: 12_480,
          frameRate: 29.97002997,
        },
        poster: image(1920, 1080, "avif"),
        thumbnail: image(640, 360, "webp"),
        sensitive: scenario.sensitive ?? false,
        sensitiveReason: null,
        frames: 7,
        timings: {},
      };
    },
  },
});
mock.module("@/server/media/user-image", {
  namedExports: {
    IMAGE_MIME_TYPES: new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/avif",
    ]),
    MAX_IMAGE_INPUT_BYTES: 15 * 1024 * 1024,
    processUserImage: async () => ({
      buffer: Buffer.from("avif"),
      extension: "avif",
      contentType: "image/avif",
      width: 1600,
      height: 900,
      animated: false,
      frames: 1,
      originalBytes: 2048,
      optimizedBytes: 1234,
      compressionRatio: 1,
      processingMs: 1,
      timings: {},
    }),
  },
});
mock.module("@/server/media/server-image-screening", {
  namedExports: {
    classifyPublishedImage: async () => ({ sensitive: false }),
    classifyFrames: async () => ({ verdict: { sensitive: false } }),
  },
});
mock.module("@/server/media/screenshot-thumbnail", {
  namedExports: {
    storeScreenshotThumbnail: async () => ({
      key: keyOf("screenshots", 23, "webp"),
      width: 640,
      height: 360,
    }),
  },
});
mock.module("@/server/media/media-download", {
  namedExports: { downloadUserMedia: async () => Buffer.from("") },
});
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async () => [],
    getGamesForRows: async () => [],
  },
});

const site = await import("@/app/api/screenshots/route");
const collection = await import("@/app/api/v1/screenshots/route");
const one = await import("@/app/api/v1/screenshots/[id]/route");
const activity = await import("@/app/api/v1/activity/route");
const journey = await import("@/app/api/v1/journal/journeys/[id]/route");
const entry = await import("@/app/api/v1/journal/entries/[id]/route");
const index = await import("@/app/api/v1/index/route");
const notifications = await import("@/app/api/v1/notifications/route");
const helpers = await import("@/features/media/server/clip-publish");
const { databaseRefusal } =
  await import("@/features/media/server/media-records");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: Scenario & {
    method?: string;
    form?: Record<string, string | File>;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  scenario = init;
  calls = [];
  quotaReads = 0;
  processed = [];
  uploaded = [];
  inserted = [];
  rolledBack = [];
  const headers: Record<string, string> = {
    origin: "https://uloggd.com",
    host: "uloggd.com",
    ...init.headers,
  };
  if (typeof init.identity === "object")
    headers.authorization = `Bearer ${init.identity.key}`;
  let body: BodyInit | undefined;
  if (init.form) {
    body = new FormData();
    for (const [name, value] of Object.entries(init.form))
      body.append(name, value);
  } else if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers,
      body,
    }),
  );
  const text = await response.text();
  return {
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
    cacheControl: response.headers.get("cache-control"),
    body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
    calls,
    quotaReads,
    processed,
    uploaded,
    inserted: inserted.map((values) =>
      Object.fromEntries(
        Object.entries(values).filter(([, value]) => value !== undefined),
      ),
    ),
    rolledBack,
  };
}

const webm = (bytes = 2048) =>
  new File([new Uint8Array(bytes)], "clip.webm", { type: "video/webm" });
const mp4 = () =>
  new File([new Uint8Array(2048)], "clip.mp4", { type: "video/mp4" });
const png = () =>
  new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "a.png", {
    type: "image/png",
  });

/** The website's form fields beside a file. */
const siteFields = {
  gameId: "900001",
  gameSlug: "e2e-game-1",
  description: "  The first boss  ",
  visibility: "FOLLOWERS",
  commentsScope: "FOLLOWERS",
};
/** The API's form fields beside a file. */
const apiFields = {
  igdb_id: "900001",
  game_slug: "e2e-game-1",
  description: "The first boss",
};

/** A refusal Drizzle wraps around the driver's error, as it does in production. */
function wrapped(code: string, message: string, extra: object = {}) {
  return Object.assign(new Error("Failed query: insert into screenshots"), {
    query: "insert into screenshots",
    params: [],
    cause: Object.assign(new Error(message), { code, ...extra }),
  });
}

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};
const SITE = "/api/screenshots";
const API = "/api/v1/screenshots";
const post = (
  handler: Handler,
  path: string,
  form: Record<string, string | File>,
  extra: Scenario & { headers?: Record<string, string> } = {},
) => run(handler, path, { method: "POST", form, ...extra });

// The website's route.
answers.siteWebm = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(),
  posterMs: "1500.4",
  spoilers: "true",
});
answers.siteMp4 = await post(
  site.POST,
  SITE,
  {
    ...siteFields,
    video: mp4(),
    // A browser verdict is a picture's: a clip ignores it.
    sensitiveAuto: "true",
  },
  { pipeline: "mp4" },
);
answers.siteServerSensitive = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { sensitive: true },
);
answers.siteAuthorSensitive = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(),
  sensitive: "true",
});
for (const code of [
  "clip_container",
  "clip_codec",
  "clip_tracks",
  "clip_duration",
  "clip_size",
  "clip_dimensions",
  "clip_keyframes",
  "clip_corrupt",
  "too_heavy",
])
  answers[`siteRefused_${code}`] = await post(
    site.POST,
    SITE,
    { ...siteFields, video: webm() },
    { pipeline: new InvalidUserClipError(code) },
  );
answers.siteQuotaDaily = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { quota: { ...ROOMY, today: 10, retry_after: 3600 } },
);
answers.siteQuotaClips = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { quota: { ...ROOMY, clips: 300, today: 10, retry_after: 60 } },
);
answers.siteQuotaBytes = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm(100) },
  { quota: { ...ROOMY, bytes: String(1_073_741_824 - 99) } },
);
answers.siteQuotaUnreadable = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { quota: new Error("connection reset") },
);
answers.siteInsertDaily = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  {
    insert: wrapped("53400", "clip_quota_daily", {
      detail: "At most 10 clips in 24 hours.",
      hint: "120",
    }),
  },
);
answers.siteInsertBytes = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  {
    insert: wrapped("22023", "clip_quota_total", {
      detail: "bytes",
      hint: "clip_quota_total",
    }),
  },
);
answers.siteInsertFailed = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { insert: wrapped("23514", "new row violates check constraint") },
);
answers.siteBusy = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { pipeline: new ClipProcessingBusyError() },
);
answers.siteScreening = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { pipeline: new Error("the model could not load") },
);
answers.siteUploadFailed = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { upload: new Error("blob unavailable") },
);
answers.siteDraft = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(),
  draft: "AbCdEf1234",
});
answers.siteBoth = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(),
  image: png(),
});
answers.siteOversize = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(7 * 1024 * 1024 + 1),
});
answers.siteAtLimit = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(7 * 1024 * 1024),
});
answers.siteBadPoster = await post(site.POST, SITE, {
  ...siteFields,
  video: webm(),
  posterMs: "later",
});
answers.siteBadGame = await post(site.POST, SITE, {
  ...siteFields,
  gameSlug: "Not A Slug",
  video: webm(),
});
answers.siteHourly = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { hourly: 20 },
);
answers.siteBody = await run(site.POST, SITE, {
  method: "POST",
  headers: { "content-length": String(15 * 1024 * 1024 + 256 * 1024 + 1) },
});
answers.siteNobody = await post(
  site.POST,
  SITE,
  { ...siteFields, video: webm() },
  { identity: "none" },
);
answers.siteShot = await post(site.POST, SITE, {
  ...siteFields,
  image: png(),
});

// The API's route.
answers.apiWebm = await post(collection.POST, API, {
  ...apiFields,
  video: webm(),
  poster_ms: "2000",
  contains_spoilers: "true",
});
answers.apiMp4WithKey = await post(
  collection.POST,
  API,
  { ...apiFields, video: mp4() },
  { pipeline: "mp4", identity: { key: "screenshots.write" } },
);
answers.apiReadKey = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { identity: { key: "screenshots.read" } },
);
answers.apiCodec = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { pipeline: new InvalidUserClipError("clip_codec") },
);
answers.apiPoster = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { pipeline: new InvalidUserClipError("too_heavy") },
);
answers.apiQuotaDaily = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { quota: { ...ROOMY, today: 10, retry_after: 5400 } },
);
answers.apiQuotaClips = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { quota: { ...ROOMY, clips: 300 } },
);
answers.apiInsertDaily = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { insert: wrapped("53400", "clip_quota_daily", { hint: "77" }) },
);
answers.apiBusy = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { pipeline: new ClipProcessingBusyError() },
);
answers.apiScreening = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { pipeline: new Error("the model could not load") },
);
answers.apiUploadFailed = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { upload: new Error("blob unavailable") },
);
answers.apiOversize = await post(collection.POST, API, {
  ...apiFields,
  video: webm(7 * 1024 * 1024 + 1),
});
answers.apiBoth = await post(collection.POST, API, {
  ...apiFields,
  video: webm(),
  image: png(),
});
answers.apiBadPoster = await post(collection.POST, API, {
  ...apiFields,
  video: webm(),
  poster_ms: "-1",
});
answers.apiHourly = await post(
  collection.POST,
  API,
  { ...apiFields, video: webm() },
  { hourly: 20 },
);
answers.apiShotHourly = await post(
  collection.POST,
  API,
  { ...apiFields, image: png() },
  { hourly: 20 },
);
answers.apiBody = await run(collection.POST, API, {
  method: "POST",
  headers: {
    "content-type": "multipart/form-data; boundary=x",
    "content-length": String(15 * 1024 * 1024 + 256 * 1024 + 1),
  },
});
answers.apiShot = await post(collection.POST, API, {
  ...apiFields,
  image: png(),
});

// The reads.
const clipRow = {
  media_kind: "video",
  video_url: `clips/${OWNER}/00000000-0000-4000-8000-000000000031.mp4`,
  video_container: "mp4",
  video_codec: "h264",
  audio_codec: "aac",
  duration_ms: 31_000,
  frame_rate: "60.00",
  video_bytes: 7_000_000,
};
const shotRow = {
  media_kind: "image",
  video_url: null,
  video_container: null,
  video_codec: null,
  audio_codec: null,
  duration_ms: null,
  frame_rate: null,
  video_bytes: null,
};
answers.ownList = await run(collection.GET, API, {
  responder: (sql) =>
    sql.startsWith("select id, public_id")
      ? [
          {
            id: "c1",
            public_id: "Vid9Rq7Ab3",
            image_url: `clips/${OWNER}/00000000-0000-4000-8000-000000000032.avif`,
            ...clipRow,
            total_count: "2",
          },
          {
            id: "s1",
            public_id: "Pic9Rq7Ab3",
            image_url: `screenshots/${OWNER}/00000000-0000-4000-8000-000000000033.avif`,
            ...shotRow,
            total_count: "2",
          },
        ]
      : [],
});
const author = {
  username: "someone",
  display_name: null,
  avatar_url: null,
  verified: false,
  content_comment_scope: "EVERYONE",
};
answers.detailClip = await run(one.GET, `${API}/Vid9Rq7Ab3`, {
  identity: "none",
  responder: (sql) =>
    sql.startsWith("select item.id")
      ? [
          {
            id: CONTENT,
            public_id: "Vid9Rq7Ab3",
            profile_id: OWNER,
            igdb_id: 900_001,
            image_url: `clips/${OWNER}/00000000-0000-4000-8000-000000000032.avif`,
            profiles: author,
            ...clipRow,
          },
        ]
      : sql.startsWith("select (select to_jsonb(l)")
        ? [{ standing: null, like: { like_count: 0, liked_by_viewer: false } }]
        : [],
});
answers.patchClip = await run(one.PATCH, `${API}/${CONTENT}`, {
  method: "PATCH",
  body: { description: "Renamed" },
  responder: (sql) =>
    sql.startsWith("update public.screenshots")
      ? [{ id: CONTENT, public_id: "Vid9Rq7Ab3", ...clipRow }]
      : [],
});
const feedRow = (kind: "clip" | "shot") => ({
  id: kind === "clip" ? "c1" : "s1",
  public_id: kind === "clip" ? "Vid9Rq7Ab3" : "Pic9Rq7Ab3",
  profile_id: OWNER,
  igdb_id: 900_001,
  game_slug: "e2e-game-1",
  created_at:
    kind === "clip" ? "2026-10-19T20:00:00.000Z" : "2026-10-18T20:00:00.000Z",
  image_url: `clips/${OWNER}/00000000-0000-4000-8000-000000000032.avif`,
  thumbnail_url: null,
  thumbnail_width: null,
  thumbnail_height: null,
  description: null,
  contains_spoilers: false,
  sensitive: false,
  visibility: "PUBLIC",
  comments_scope: "EVERYONE",
  width: 1920,
  height: 1080,
  updated_at: "2026-10-19T20:00:00.000Z",
  media_kind: kind === "clip" ? "video" : "image",
  video_url: kind === "clip" ? clipRow.video_url : null,
  duration_ms: kind === "clip" ? 31_000 : null,
  profiles: {
    username: "someone",
    display_name: null,
    avatar_url: null,
    verified: false,
  },
});
const feedResponder: Responder = (sql) =>
  sql.startsWith("select item.id")
    ? [feedRow("clip"), feedRow("shot")]
    : sql.startsWith("with preference as")
      ? [
          {
            custom_cover_scope: null,
            covers: [],
            images: [],
            likes: [],
            comments: [],
          },
        ]
      : [];
answers.feed = await run(activity.GET, "/api/v1/activity?kinds=screenshot", {
  identity: "none",
  responder: feedResponder,
});
// The home page's gallery, asked by somebody signed in: its hearts are theirs.
answers.feedSignedIn = await run(
  activity.GET,
  "/api/v1/activity?kinds=screenshot&spoilers=hide&limit=6",
  { identity: "session", responder: feedResponder },
);
answers.journeyMoments = await run(
  journey.GET,
  "/api/v1/journal/journeys/Jrn9Rq7Ab3",
  {
    identity: "none",
    responder: (sql) =>
      sql.startsWith("select item.id")
        ? [{ id: CONTENT, public_id: "Jrn9Rq7Ab3", profile_id: OWNER }]
        : sql.startsWith("select claim.public_id")
          ? // The first two of the thirty the run claims, as PostgreSQL
            // answers a count: text.
            [
              {
                public_id: "Vid9Rq7Ab3",
                image_url: "clips/x.avif",
                contains_spoilers: false,
                sensitive: false,
                at: "2026-10-19T20:00:00.000Z",
                ...clipRow,
                claimed: "30",
              },
              {
                public_id: "Pic9Rq7Ab3",
                image_url: "screenshots/x.avif",
                contains_spoilers: false,
                sensitive: false,
                at: "2026-10-19T21:00:00.000Z",
                ...shotRow,
                claimed: "30",
              },
            ]
          : [{}],
  },
);
answers.entryEvents = await run(
  entry.GET,
  "/api/v1/journal/entries/Ent9Rq7Ab3",
  {
    identity: "none",
    responder: (sql) =>
      sql.startsWith("select item.id")
        ? [{ id: CONTENT, public_id: "Ent9Rq7Ab3", profile_id: OWNER }]
        : [],
  },
);
answers.index = await run(index.GET, "/api/v1/index", {
  identity: "none",
  responder: (sql) =>
    sql.includes("from public.screenshots c")
      ? [
          { public_id: "Vid9Rq7Ab3", ...clipRow },
          { public_id: "Pic9Rq7Ab3", ...shotRow },
        ]
      : [],
});
answers.notifications = await run(notifications.GET, "/api/v1/notifications", {
  responder: (sql) =>
    sql.startsWith("select notification.id")
      ? [
          {
            id: "n1",
            kind: "screenshot_like",
            screenshot_public_id: "Vid9Rq7Ab3",
            screenshot_media_kind: "video",
          },
          {
            id: "n2",
            kind: "screenshot_like",
            screenshot_public_id: "Pic9Rq7Ab3",
            screenshot_media_kind: "image",
          },
          {
            id: "n3",
            kind: "screenshot_comment",
            post_parent_public_id: "Vid9Rq7Ab3",
            post_comment_public_id: "Comm000001",
            screenshot_media_kind: "video",
          },
          {
            id: "n4",
            kind: "screenshot_comment_like",
            post_parent_public_id: "Pic9Rq7Ab3",
            post_comment_public_id: "Comm000002",
            screenshot_media_kind: null,
          },
        ]
      : [],
});

console.log(
  JSON.stringify({
    viewer: VIEWER,
    owner: OWNER,
    helpers: {
      frameRates: [29.97002997, 60.0001, 0.001, 24].map(helpers.clipFrameRate),
      posters: [null, "", "0", "1500.6", "60000", "60001", "-1", "soon"].map(
        (value) => helpers.readPosterMs(value),
      ),
      wrapped: databaseRefusal(
        wrapped("22023", "clip_quota_total", { detail: "clips", hint: "x" }),
      ),
      raw: databaseRefusal(
        Object.assign(new Error("clip_quota_daily"), {
          code: "53400",
          hint: "30",
        }),
      ),
      noQuota: helpers.clipInsertRefusal(
        databaseRefusal(wrapped("53400", "rate limit: comment in 30s")),
      ),
    },
    answers,
  }),
);
