import { mock } from "node:test";
import { createBlock } from "@/features/profile/layout/layout-blocks";
import { defaultLayout } from "@/features/profile/layout/default-layout";
import { ImageProcessingBusyError } from "@/server/media/image-processing";

/**
 * Runs the layout media routes (`/api/v1/profile/layout/media`, its `{id}`,
 * and the two layout reads that resolve `media`) against a database, an
 * image host and a screening step that only record what they are asked, and
 * prints each answer beside the statements behind it. Run in a child process
 * by `tests/unit/server/api/layout-media.test.mts`: module mocks have to be
 * in place before a route is imported, and the routes' `server-only` marker
 * needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, whether the session owes its
 * second factor, the rate counter, the transaction, the media queue, the
 * image host and the decoder. `apiRoute`, the form reading, the quota and
 * refusal translation and the handlers are the real ones.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const KEY = `layout/${VIEWER}/11111111-1111-4111-8111-111111111111.avif`;
const NAMED = "abcdefgh12";
const UNNAMED = "zzzzzzzz99";

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
let respond: Responder = () => [];
let owes = false;
let screening: { sensitive: boolean } | Error = { sensitive: false };
let rolledBack: string[] = [];

class InvalidProfileImageError extends Error {
  constructor(
    message: string,
    readonly code = "invalid_image",
  ) {
    super(message);
  }
}

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async (request: Request) => {
      const token = /^Bearer key:(.*)$/.exec(
        request.headers.get("authorization") ?? "",
      )?.[1];
      if (token !== undefined)
        return {
          kind: "key",
          keyId: "key",
          profileId: VIEWER,
          scopes: token ? token.split(",") : [],
        };
      return {
        kind: "session",
        profileId: VIEWER,
        sessionId: "session",
        mfaVerified: !owes,
      };
    },
  },
});
mock.module("@/server/auth/session", {
  namedExports: {
    sessionFromHeaders: async () => ({
      user: {
        id: VIEWER,
        email: null,
        sessionId: "session",
        mfaVerified: !owes,
      },
      twoFactorEnabled: owes,
      legacyMfaReenrollment: false,
      legacyPasskeyReenrollment: false,
      signedInAt: new Date(),
    }),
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
          return { rows: respond(clean, values) };
        },
      }),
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
    uploadImage: async () => ({ key: KEY, url: `https://media.test/${KEY}` }),
    removeImage: async () => {},
    newMediaKey: () => KEY,
    verifyStoredImage: async () => true,
  },
});
mock.module("@/server/media/server-image-screening", {
  namedExports: {
    InvalidProfileImageError,
    PROFILE_SCREENING_VERSION: "probe",
    classifyPublishedImage: async () => ({ sensitive: false }),
    screenProfileImage: async () => {
      if (screening instanceof Error) throw screening;
      return {
        verdict: screening,
        processed: Buffer.alloc(0),
        image: {
          buffer: Buffer.alloc(0),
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
        },
        screening: {},
      };
    },
  },
});

const media = await import("@/app/api/v1/profile/layout/media/route");
const one = await import("@/app/api/v1/profile/layout/media/[id]/route");
const own = await import("@/app/api/v1/profile/layout/route");
const seen = await import("@/app/api/v1/profiles/[username]/layout/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    form?: Record<string, string | File>;
    key?: string;
    owes?: boolean;
    screening?: typeof screening;
    responder?: Responder;
  } = {},
) {
  calls = [];
  rolledBack = [];
  respond = init.responder ?? (() => []);
  owes = init.owes ?? false;
  screening = init.screening ?? { sensitive: false };
  const headers: Record<string, string> = {};
  if (init.key !== undefined) headers.authorization = `Bearer key:${init.key}`;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let body: BodyInit | undefined;
  if (init.form) {
    body = new FormData();
    for (const [name, value] of Object.entries(init.form))
      body.append(name, value);
  } else if (init.body !== undefined) body = JSON.stringify(init.body);
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers,
      body,
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    calls,
    rolledBack,
  };
}

const failWith =
  (code: string, message = "", hint?: string) =>
  () => {
    throw Object.assign(new Error(message), { code, hint });
  };

const png = () =>
  new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "a.png", {
    type: "image/png",
  });

const row = (id: string, bytes = 1234) => ({
  id,
  storage_key: KEY,
  width: 1600,
  height: 900,
  bytes,
  animated: false,
  created_at: "2026-10-11T19:02:00.000Z",
});

/** The quota read, the claim and the record, with a way to fail any of them. */
const uploadResponder =
  (
    overrides: {
      quota?: { count: number; bytes: number };
      claim?: Responder;
      record?: Responder;
    } = {},
  ): Responder =>
  (sql, values) => {
    if (sql.startsWith("select count(*) as count"))
      return [
        {
          count: String(overrides.quota?.count ?? 0),
          bytes: String(overrides.quota?.bytes ?? 0),
        },
      ];
    if (sql.includes("claim_layout_media_slot"))
      return overrides.claim ? overrides.claim(sql, values) : [];
    if (sql.includes("record_layout_media"))
      return overrides.record
        ? overrides.record(sql, values)
        : [row("k3Jd8Qp2Lm")];
    return [];
  };

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};
const LIST = "/api/v1/profile/layout/media";

answers.listEmpty = await run(media.GET, LIST, {
  responder: (sql) =>
    sql.startsWith("select count(*)") ? [{ count: "0", bytes: "0" }] : [],
});
answers.listInUse = await run(media.GET, LIST, {
  responder: (sql) => {
    if (sql.startsWith("select id, storage_key, width, height, bytes"))
      return [row("newer00001"), row("older00002", 100)];
    if (sql.includes("layout_media_in_use"))
      return [
        { id: "newer00001", in_use: true },
        { id: "older00002", in_use: false },
      ];
    if (sql.startsWith("select count(*)"))
      return [{ count: "2", bytes: "1334" }];
    return [];
  },
});
answers.listWithKey = await run(media.GET, LIST, { key: "profile.read" });

answers.uploadWithKey = await run(media.POST, LIST, {
  method: "POST",
  key: "profile.write",
  form: { image: png() },
});
answers.uploadOwed = await run(media.POST, LIST, {
  method: "POST",
  owes: true,
  form: { image: png() },
});
answers.uploadNotForm = await run(media.POST, LIST, {
  method: "POST",
  body: { image: "x" },
});
answers.uploadNoImage = await run(media.POST, LIST, {
  method: "POST",
  form: { kind: "layout" },
});
answers.uploadWrongType = await run(media.POST, LIST, {
  method: "POST",
  form: { image: new File(["hello"], "notes.txt", { type: "text/plain" }) },
});
answers.uploadQuota = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  responder: uploadResponder({
    quota: { count: 15, bytes: 5000 },
    claim: failWith("22023", "quota exceeded", "quota_exceeded"),
  }),
});
answers.uploadBytesFull = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  responder: uploadResponder({ quota: { count: 12, bytes: 10_485_760 } }),
});
answers.uploadRate = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  responder: uploadResponder({
    claim: failWith("53400", "rate limit: layout_media in 120s", "120"),
  }),
});
answers.uploadSensitive = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  screening: { sensitive: true },
  responder: uploadResponder(),
});
answers.uploadUnreadable = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  screening: new InvalidProfileImageError("bad", "too_many_pixels"),
  responder: uploadResponder(),
});
answers.uploadTooHeavy = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  screening: new InvalidProfileImageError(
    "optimized image exceeds hard limit",
    "too_heavy",
  ),
  responder: uploadResponder(),
});
answers.uploadBusy = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  screening: new ImageProcessingBusyError(),
  responder: uploadResponder(),
});
answers.uploadOk = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  responder: uploadResponder({ quota: { count: 3, bytes: 9000 } }),
});
answers.uploadRecordRefused = await run(media.POST, LIST, {
  method: "POST",
  form: { image: png() },
  responder: uploadResponder({
    quota: { count: 14, bytes: 9000 },
    record: failWith("22023", "quota exceeded", "quota_exceeded"),
  }),
});

answers.deleteInUse = await run(one.DELETE, `${LIST}/k3Jd8Qp2Lm`, {
  method: "DELETE",
  responder: failWith("55006", "the image is in use", "in_use"),
});
answers.deleteForce = await run(one.DELETE, `${LIST}/k3Jd8Qp2Lm?force=true`, {
  method: "DELETE",
  responder: () => [{ removed: true }],
});
answers.deleteMissing = await run(one.DELETE, `${LIST}/k3Jd8Qp2Lm`, {
  method: "DELETE",
  responder: () => [{ removed: false }],
});
answers.deleteBadId = await run(one.DELETE, `${LIST}/not%20an%20id`, {
  method: "DELETE",
});
answers.deleteWithKey = await run(one.DELETE, `${LIST}/k3Jd8Qp2Lm`, {
  method: "DELETE",
  key: "profile.write",
});
answers.deleteOwed = await run(one.DELETE, `${LIST}/k3Jd8Qp2Lm`, {
  method: "DELETE",
  owes: true,
  responder: () => [{ removed: true }],
});

answers.ownLayout = await run(own.GET, "/api/v1/profile/layout", {
  responder: (sql) =>
    sql.startsWith("select id, storage_key, width, height, animated")
      ? [row(NAMED), row(UNNAMED)]
      : [],
});

/** A published layout whose heading names one id, as a layout names media. */
function publishedNaming(id: string) {
  const layout = defaultLayout();
  const section = layout.sections[1];
  if (!("columns" in section)) throw new Error("the default has no columns");
  section.columns[0].blocks.unshift({
    ...createBlock("heading", "headingone"),
    config: { text: id, size: "lg" },
  });
  return layout;
}
const mediaFor = (sql: string) =>
  sql.includes("profile_layout_media_for") ? [row(NAMED), row(UNNAMED)] : [];
answers.publicLayout = await run(seen.GET, "/api/v1/profiles/someone/layout", {
  responder: (sql) =>
    sql.includes("profile_layout(")
      ? [{ id: OWNER, published: publishedNaming(NAMED) }]
      : mediaFor(sql),
});
answers.publicDefault = await run(seen.GET, "/api/v1/profiles/someone/layout", {
  responder: (sql) =>
    sql.includes("profile_layout(")
      ? [{ id: OWNER, published: null }]
      : mediaFor(sql),
});

console.log(
  JSON.stringify({
    viewer: VIEWER,
    owner: OWNER,
    key: KEY,
    named: NAMED,
    answers,
  }),
);
