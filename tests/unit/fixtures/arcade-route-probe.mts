import { mock } from "node:test";
import { NextRequest } from "next/server";
import { readdir } from "node:fs/promises";
import path from "node:path";

/**
 * Runs Arcade's route handlers against a database that only records what it
 * is asked, and prints each answer beside the statements behind it. Run in a
 * child process by `tests/unit/features/arcade/arcade-routes.test.mts`, as
 * `api-route-probe.mts` is: module mocks have to be in place before a route
 * is imported, and `server-only` needs the react-server condition.
 *
 * Only the edges are replaced: who is asking and when they signed in, the
 * rate counter, the transaction and the backend pool, Redis, the signing
 * keys, the network, the image pipeline and the catalogue. `apiRoute`, the
 * body readers, the refusal mapping and the handlers are the real ones.
 */

process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";
delete process.env.ULOGGD_E2E;

const VIEWER = "00000000-0000-4000-8000-000000000001";
const APP = "00000000-0000-4000-8000-000000000002";
const RELEASE = "00000000-0000-4000-8000-000000000003";
const INSTANCE = "00000000-0000-4000-8000-000000000004";
const REVIEW_INSTANCE = "00000000-0000-4000-8000-000000000005";
const FOREIGN_INSTANCE = "00000000-0000-4000-8000-000000000006";
const FRAME = "AAAAAAAAAAAAAAAAAAAAAA";

type Call = { sql: string; values: unknown[]; backend: boolean };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
let respond: Responder = () => [];
let signing = true;

function record(backend: boolean) {
  return async (sql: string, values: unknown[] = []) => {
    const clean = sql.replace(/\s+/g, " ").trim();
    calls.push({ sql: clean, values, backend });
    return { rows: respond(clean, values) };
  };
}

mock.module("@/server/auth/api-identity", {
  namedExports: {
    // "Bearer key:<scopes>" is a key; anything else is a signed-in session,
    // which `x-mfa: owed` makes one that still owes its second factor.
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
        mfaVerified: request.headers.get("x-mfa") !== "owed",
        passkeyVerified: false,
      };
    },
  },
});
mock.module("@/server/auth/session", {
  namedExports: {
    // The console's staff member, signed in with a passkey.
    getAuthUser: async () => ({
      id: VIEWER,
      email: null,
      sessionId: "session",
      mfaVerified: true,
      passkeyVerified: true,
    }),
    // `x-signed-in: old` is a session that started a day ago.
    sessionFromHeaders: async (headers: Headers) => ({
      user: {
        id: VIEWER,
        email: null,
        sessionId: "session",
        mfaVerified: true,
        passkeyVerified: false,
      },
      twoFactorEnabled: true,
      legacyMfaReenrollment: false,
      legacyPasskeyReenrollment: false,
      signedInAt:
        headers.get("x-signed-in") === "old"
          ? new Date(Date.now() - 24 * 3600_000)
          : new Date(),
    }),
  },
});
// The console's own reads load the queue's icons; only the Arcade branch,
// which never touches them, is probed here.
mock.module("@/features/moderation/server/console-read", {
  namedExports: {
    readModerationStates: async () => [],
    readOpenReportCount: async () => 0,
    readCaseDetail: async () => null,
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
    ) => run({ query: record(false) }),
  },
});
mock.module("@/server/db/pool", {
  namedExports: { apiPool: () => ({ query: record(true) }) },
});
let staffIdentity: unknown = null;
mock.module("@/server/db/request-context", {
  namedExports: {
    withRequestDatabase: async (
      identity: unknown,
      run: (client: unknown) => Promise<unknown>,
    ) => {
      staffIdentity = identity;
      return run({ query: record(false) });
    },
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: {
    scheduleMediaCleanup: () => {},
    drainMediaCleanup: async () => {},
    rollbackMedia: async () => {},
  },
});
mock.module("@/integrations/igdb/igdb", {
  namedExports: { getGamesByIds: async () => [] },
});
mock.module("@/integrations/square/square-blob", {
  namedExports: {
    squareBlobConfigured: () => false,
    uploadImage: async () => ({ key: "none" }),
    removeImage: async () => {},
  },
});
mock.module("@/server/media/server-image-screening", {
  namedExports: {
    screenProfileImage: async () => {
      throw new Error("not in this probe");
    },
    InvalidProfileImageError: class extends Error {},
  },
});
mock.module("@/server/media/image-processing", {
  namedExports: { ImageProcessingBusyError: class extends Error {} },
});
mock.module("@/server/media/user-image", {
  namedExports: {
    IMAGE_MIME_TYPES: new Set(["image/png"]),
    MAX_IMAGE_INPUT_BYTES: 15 * 1024 * 1024,
  },
});
const plays = new Map<string, Record<string, unknown>>();
// A game's shared state as Redis holds it: whatever the first load put
// there, for every play of the game, until a kill path forgets it. A
// pass-through here would hide a per-play answer cached for everybody.
const appStates = new Map<string, unknown>();
// Runs once after the next read of a remembered play: another request
// changing it while a beat is between its read and its write.
let afterRead: (() => void) | null = null;
mock.module("@/features/arcade/server/arcade-cache", {
  namedExports: {
    cachedLivePolicy: async (_slug: string, load: () => Promise<unknown>) =>
      load(),
    cachedAppState: async (app: string, load: () => Promise<unknown>) => {
      if (appStates.has(app)) return appStates.get(app);
      const value = await load();
      appStates.set(app, value);
      return value;
    },
    globalKillActive: async (load: () => Promise<unknown>) => load(),
    rememberPlay: async (id: string, play: Record<string, unknown>) => {
      plays.set(id, play);
    },
    readPlay: async (id: string) => {
      const found = plays.get(id) ?? null;
      const then = afterRead;
      afterRead = null;
      then?.();
      return found;
    },
    forgetPlay: async (id: string) => {
      plays.delete(id);
    },
    invalidateArcadeApp: async (target: { appId: string }) => {
      appStates.delete(target.appId);
    },
    invalidateArcadeDeveloper: async () => {},
    invalidateArcadeGlobal: async () => {},
  },
});
mock.module("@/features/arcade/server/identity-keys", {
  namedExports: {
    arcadeSigningAvailable: () => signing,
    signArcadeToken: (_typ: string, claims: Record<string, unknown>) =>
      `signed.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`,
    arcadeJwks: () => ({ keys: [] }),
  },
});
class ProbeFetchError extends Error {
  code: string;
  constructor(code = "connection_failed") {
    super(code);
    this.code = code;
  }
}
// The address check: what the next lookup answers (the addresses a name
// has, or the code it is refused with), and every name a request looked up.
let lookupAnswer: { addresses: string[] } | { code: string } = {
  addresses: ["203.0.113.10"],
};
let lookups: string[] = [];
mock.module("@/server/net/public-fetch", {
  namedExports: {
    publicFetch: async () => ({
      status: 204,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
      address: "203.0.113.1",
      tls: null,
    }),
    PublicFetchError: ProbeFetchError,
    resolvePublicAddresses: async (hostname: string) => {
      lookups.push(hostname);
      if ("code" in lookupAnswer) throw new ProbeFetchError(lookupAnswer.code);
      return lookupAnswer.addresses.map((address) => ({ address, family: 4 }));
    },
  },
});
mock.module("@/integrations/resend/notice-mailer", {
  namedExports: {
    createResendNoticeMailer: () => ({ send: async () => {} }),
  },
});
// The emails the developer would get, by subject and paragraphs.
type Mail = { subject: string; paragraphs: string[] };
const mails: Mail[] = [];
(globalThis as { uloggdNoticeMailer?: unknown }).uloggdNoticeMailer = {
  send: async (message: Mail) => {
    mails.push({ subject: message.subject, paragraphs: message.paragraphs });
  },
};
// The words are loaded when a mail is written; loaded here first, so a
// mail sent without waiting lands before the next request is probed.
await import("@/features/arcade/components/moderation/arcade-labels");
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
// The staff-facing signal lines the violation route writes.
const signals: unknown[] = [];
const warn = console.warn;
console.warn = (...args: unknown[]) => {
  if (args[0] === "arcade.violation") signals.push(args[1]);
  else warn(...args);
};

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  route: string,
  init: {
    method?: string;
    body?: unknown;
    key?: string;
    headers?: Record<string, string>;
    responder?: Responder;
  } = {},
) {
  calls = [];
  lookups = [];
  respond = init.responder ?? (() => []);
  const headers: Record<string, string> = { ...init.headers };
  if (init.key !== undefined) headers.authorization = `Bearer key:${init.key}`;
  if (init.body !== undefined && !headers["content-type"])
    headers["content-type"] = "application/json";
  // The console's route reads `nextUrl`, as Next hands it every request.
  const Built = route.startsWith("/api/moderation") ? NextRequest : Request;
  const response = await handler(
    new Built(`https://uloggd.com${route}`, {
      method: init.method ?? "GET",
      headers,
      body:
        init.body === undefined
          ? undefined
          : typeof init.body === "string"
            ? init.body
            : JSON.stringify(init.body),
    }),
  );
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return {
    status: response.status,
    cache: response.headers.get("cache-control"),
    body,
    calls,
    lookups,
  };
}

const failWith =
  (code: string, message: string, hint?: string, detail?: string): Responder =>
  () => {
    throw Object.assign(new Error(message), { code, hint, detail });
  };

// --- Every route under the Arcade v1 folders and /api/arcade -------------

const ROOT = path.join(process.cwd(), "src/app/api");
const ARCADE_DIRS = [
  "v1/account/apps/[id]/arcade",
  "v1/account/arcade",
  "v1/arcade",
  "arcade",
];

async function routeFiles(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await routeFiles(file)));
    else if (entry.name === "route.ts") found.push(file);
  }
  return found;
}

/** `v1/account/apps/[id]/arcade/releases/[rid]/route.ts` as a request path. */
function requestPath(relative: string) {
  return (
    "/api/" +
    path
      .dirname(relative)
      .split(path.sep)
      .map((part) =>
        part === "[id]"
          ? APP
          : part === "[rid]"
            ? RELEASE
            : part === "[appId]"
              ? APP
              : part === "[slug]"
                ? "good-game"
                : part,
      )
      .join("/")
  );
}

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const withKey: Record<string, Awaited<ReturnType<typeof run>>> = {};
const modules: Record<string, Record<string, unknown>> = {};
for (const dir of ARCADE_DIRS)
  for (const file of await routeFiles(path.join(ROOT, dir))) {
    const relative = path.relative(ROOT, file);
    const alias = `@/app/api/${relative.split(path.sep).join("/").replace(/\.ts$/, "")}`;
    const loaded = (await import(alias)) as Record<string, unknown>;
    modules[requestPath(relative)] = loaded;
    for (const method of METHODS) {
      const handler = loaded[method];
      if (typeof handler !== "function") continue;
      withKey[`${method} ${requestPath(relative)}`] = await run(
        handler as Handler,
        requestPath(relative),
        {
          method,
          key: "profile.read,profile.write,social.read,social.write",
          body: method === "GET" || method === "DELETE" ? undefined : {},
        },
      );
    }
  }

const handler = (route: string, method: string) =>
  modules[route][method] as Handler;
const arcade = `/api/v1/account/apps/${APP}/arcade`;
const release = `${arcade}/releases/${RELEASE}`;

// --- Recent sign-in -------------------------------------------------------

const recent: Record<string, Awaited<ReturnType<typeof run>>> = {};
for (const route of [
  `${arcade}/listing/submit`,
  `${release}/submit`,
  `${release}/live`,
  `${arcade}/remove`,
]) {
  recent[`old ${route}`] = await run(handler(route, "POST"), route, {
    method: "POST",
    headers: { "x-signed-in": "old" },
  });
  recent[`new ${route}`] = await run(handler(route, "POST"), route, {
    method: "POST",
  });
}

// --- Refusals carry their reason -----------------------------------------

const reasons: Record<string, Awaited<ReturnType<typeof run>>> = {};
const withdraw = handler(`${release}/withdraw`, "POST");
for (const [name, code, message, hint, detail] of [
  ["locked", "55006", "release_locked"],
  ["missing", "P0002", "release_not_found"],
  ["owner", "42501", "not_owner"],
  ["prefixed", "42501", "withdraw_arcade_release: not_owner"],
  ["invalid", "22023", "url_denied", undefined, "entry_url"],
  ["limited", "53400", "rate limited", "120"],
  ["unplanned", "42501", "permission denied for table arcade_releases"],
  ["unplannedConflict", "55006", "some internal state"],
  // 0130 and 0131: a url_denied that says why names its input in HINT.
  ["idnDenied", "22023", "url_denied", "third_parties.1.origin", "idn"],
  ["networkDenied", "22023", "url_denied", "entry_url", "network"],
  ["deniedOddHint", "22023", "url_denied", "Not an input name", "idn"],
  ["blocked", "42501", "publisher_blocked"],
  ["termsChanged", "42501", "terms_required"],
  ["appLimit", "55006", "arcade_app_limit"],
  ["domainTooNew", "55006", "domain_too_new"],
] as const)
  reasons[name] = await run(withdraw, `${release}/withdraw`, {
    method: "POST",
    responder: failWith(code, message, hint, detail),
  });

const appRoute = (await import("@/app/api/v1/account/apps/[id]/route")) as {
  DELETE: Handler;
};
reasons.deleteFirst = await run(
  appRoute.DELETE,
  `/api/v1/account/apps/${APP}`,
  {
    method: "DELETE",
    responder: failWith("42501", "remove_from_arcade_first"),
  },
);
reasons.deleteOther = await run(
  appRoute.DELETE,
  `/api/v1/account/apps/${APP}`,
  {
    method: "DELETE",
    responder: failWith("42501", "not the owner"),
  },
);
reasons.badRelease = await run(
  handler(`${arcade}/releases`, "POST"),
  `${arcade}/releases`,
  {
    method: "POST",
    body: {
      entry_url: "https://uloggd.com/game",
      capabilities: [],
      scopes: [],
      orientation: "any",
      platforms: ["desktop"],
      third_parties: [],
      data_events_url: null,
      notes: "",
    },
  },
);
// International names the label rules refuse, before the database: the
// entry passes for Latin, a third party mixes scripts.
const releaseFields = {
  entry_url: "https://game.example-host.com/",
  capabilities: [],
  scopes: [],
  orientation: "any",
  platforms: ["desktop"],
  third_parties: [],
  data_events_url: null,
  notes: "",
};
reasons.idnEntry = await run(
  handler(`${arcade}/releases`, "POST"),
  `${arcade}/releases`,
  {
    method: "POST",
    body: { ...releaseFields, entry_url: "https://xn--80ak6aa92e.com/" },
  },
);
reasons.idnThirdParty = await run(
  handler(`${arcade}/releases`, "POST"),
  `${arcade}/releases`,
  {
    method: "POST",
    body: {
      ...releaseFields,
      third_parties: [
        { origin: "https://cdn.example-host.com", purpose: "Assets" },
        { origin: "https://xn--pypal-4ve.com", purpose: "Payments" },
      ],
    },
  },
);
reasons.identifyWithoutEvents = await run(
  handler(`${arcade}/releases`, "POST"),
  `${arcade}/releases`,
  {
    method: "POST",
    body: {
      entry_url: "https://game.example-host.com/",
      capabilities: [],
      scopes: ["identify"],
      orientation: "any",
      platforms: ["desktop"],
      third_parties: [],
      data_events_url: null,
      notes: "",
    },
  },
);
reasons.extraField = await run(
  handler(`${arcade}/listing`, "PUT"),
  `${arcade}/listing`,
  { method: "PUT", body: { name: "Jogo", surprise: true } },
);
reasons.badNickname = await run(
  handler(`/api/v1/account/arcade/grants/${APP}`, "PATCH"),
  `/api/v1/account/arcade/grants/${APP}`,
  { method: "PATCH", body: { nickname: "a\u202eb" } },
);

// --- The development URL ----------------------------------------------------

const overrides: Record<string, Awaited<ReturnType<typeof run>>> = {};
const override = `${arcade}/override`;
const PUBLIC_DEV_URL = "https://dev.example-host.com:8443/play/";
const devOverride = {
  url: PUBLIC_DEV_URL,
  origin: "https://dev.example-host.com:8443",
  host: "dev.example-host.com:8443",
  loopback: false,
  release_id: RELEASE,
  release_number: 2,
  set_at: "2026-10-14T18:00:00Z",
  expires_at: "2026-10-15T18:00:00Z",
  expired: false,
  ready: true,
  blocked_reason: null,
  changes_left: 19,
};
/** The read finds nothing saved; the save answers the saved URL. */
const saves: Responder = (sql) =>
  sql.includes("set_arcade_dev_override")
    ? [{ value: devOverride }]
    : sql.includes("arcade_dev_override")
      ? [{ value: null }]
      : [];
/** The read passes; the save is refused as the database would. */
const saveRefused =
  (code: string, message: string, hint?: string): Responder =>
  (sql, values) => {
    if (sql.includes("set_arcade_dev_override"))
      throw Object.assign(new Error(message), { code, hint });
    return saves(sql, values);
  };
const putOverride = handler(override, "PUT");
const saveBody = { url: PUBLIC_DEV_URL, release_id: RELEASE };
overrides.read = await run(handler(override, "GET"), override, {
  responder: () => [{ value: devOverride }],
});
overrides.readNone = await run(handler(override, "GET"), override, {
  responder: () => [{ value: null }],
});
overrides.readNotOwner = await run(handler(override, "GET"), override, {
  responder: failWith("42501", "not_owner"),
});
overrides.readMissing = await run(handler(override, "GET"), override, {
  responder: failWith("P0002", "app_not_found"),
});
overrides.save = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: saves,
});
overrides.saveLoopback = await run(putOverride, override, {
  method: "PUT",
  body: { url: "http://localhost:5173", release_id: RELEASE },
  responder: saves,
});
lookupAnswer = { code: "address_refused" };
overrides.savePrivateAddress = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: saves,
});
lookupAnswer = { code: "dns_failed" };
overrides.saveNoAddress = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: saves,
});
lookupAnswer = { addresses: ["203.0.113.10"] };
overrides.saveHttpPublic = await run(putOverride, override, {
  method: "PUT",
  body: { url: "http://dev.example-host.com/", release_id: RELEASE },
  responder: saves,
});
// The site served on localhost:3100: a game on localhost:5173 would be
// same-site with it, whatever the port.
overrides.saveSiteHost = await run(putOverride, override, {
  method: "PUT",
  body: { url: "http://localhost:5173/", release_id: RELEASE },
  headers: { host: "localhost:3100" },
  responder: saves,
});
overrides.saveExtraField = await run(putOverride, override, {
  method: "PUT",
  body: { ...saveBody, expires_at: "2099-01-01T00:00:00Z" },
  responder: saves,
});
overrides.saveNotOwner = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: failWith("42501", "not_owner"),
});
overrides.saveMfaOwed = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  headers: { "x-mfa": "owed" },
  responder: saves,
});
overrides.saveLimited = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: saveRefused("53400", "rate limited", "3600"),
});
overrides.saveOriginInUse = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: saveRefused("55006", "origin_in_use"),
});
overrides.saveReleaseMissing = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: saveRefused("P0002", "release_not_found"),
});
// The lookup's own ceiling (0130), claimed before the name is resolved: a
// refused claim looks nothing up and saves nothing.
const claimRefused =
  (code: string, message: string, hint?: string): Responder =>
  (sql, values) => {
    if (sql.includes("claim_arcade_override_lookup"))
      throw Object.assign(new Error(message), { code, hint });
    return saves(sql, values);
  };
overrides.saveLookupLimited = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: claimRefused("53400", "rate limited", "1800"),
});
overrides.saveLookupBlocked = await run(putOverride, override, {
  method: "PUT",
  body: saveBody,
  responder: claimRefused("42501", "publisher_blocked"),
});
overrides.clear = await run(handler(override, "DELETE"), override, {
  method: "DELETE",
});
overrides.clearMfaOwed = await run(handler(override, "DELETE"), override, {
  method: "DELETE",
  headers: { "x-mfa": "owed" },
  responder: failWith("42501", "mfa_required"),
});

// --- Accepting the developer terms again (0130) ---------------------------

const { ARCADE_DEVELOPER_TERMS_VERSION } =
  await import("@/features/legal/legal-content");
const terms: Record<string, Awaited<ReturnType<typeof run>>> = {};
const termsRoute = "/api/v1/account/arcade/terms";
const acceptTerms = handler(termsRoute, "POST");
const current = { terms_version: ARCADE_DEVELOPER_TERMS_VERSION };
terms.accept = await run(acceptTerms, termsRoute, {
  method: "POST",
  body: current,
  responder: (sql, values) =>
    sql.includes("accept_arcade_terms")
      ? [{ value: { current: values[0], accepted: values[0] } }]
      : [],
});
// The hash is the server's to work out: a client that sends one is refused.
terms.clientHash = await run(acceptTerms, termsRoute, {
  method: "POST",
  body: { ...current, terms_sha256: "a".repeat(64) },
});
// A version this build does not show is refused before the database.
terms.otherVersion = await run(acceptTerms, termsRoute, {
  method: "POST",
  body: { terms_version: "2020-01-01" },
});
for (const [name, code, message, hint] of [
  ["notCurrent", "42501", "terms_required"],
  ["mfaOwed", "42501", "mfa_required"],
  ["banned", "42501", "banned"],
  ["limited", "53400", "rate limited", "40000"],
] as const)
  terms[name] = await run(acceptTerms, termsRoute, {
    method: "POST",
    body: current,
    responder: failWith(code, message, hint),
  });

// Enabling records the same hash, so it holds the version to this build's
// too: while a deploy rolls, the database may already call a newer one
// current.
const enable = handler(arcade, "POST");
const enabling =
  (refuse?: [code: string, message: string]): Responder =>
  (sql) => {
    if (sql.includes("enable_arcade_app")) {
      if (refuse)
        throw Object.assign(new Error(refuse[1]), { code: refuse[0] });
      return [{ id: APP }];
    }
    if (sql.includes("arcade_owner_view"))
      return [{ value: { slug: "good-game" } }];
    return sql.includes("public.developer_apps") ? [{ id: APP }] : [];
  };
terms.enable = await run(enable, arcade, {
  method: "POST",
  body: { slug: "good-game", ...current },
  responder: enabling(),
});
terms.enableOtherVersion = await run(enable, arcade, {
  method: "POST",
  body: { slug: "good-game", terms_version: "2020-01-01" },
  responder: enabling(),
});
terms.enableNotCurrent = await run(enable, arcade, {
  method: "POST",
  body: { slug: "good-game", ...current },
  responder: enabling(["42501", "terms_required"]),
});
terms.enableNotInvited = await run(enable, arcade, {
  method: "POST",
  body: { slug: "good-game", ...current },
  responder: enabling(["42501", "not_allowlisted"]),
});

// --- The worker routes ----------------------------------------------------

const workers: Record<string, Awaited<ReturnType<typeof run>>> = {};
const recheck = handler("/api/arcade/recheck", "POST");
const deliver = handler("/api/arcade/deliver-event", "POST");
const job = { id: RELEASE, token: INSTANCE };
delete process.env.ARCADE_DISPATCH_SECRET;
workers.unset = await run(recheck, "/api/arcade/recheck", {
  method: "POST",
  body: job,
  headers: { "x-arcade-secret": "s3cret-value" },
});
process.env.ARCADE_DISPATCH_SECRET = "s3cret-value";
for (const [name, route, init] of [
  ["noSecret", "/api/arcade/recheck", { body: job }],
  ["wrongSecret", "/api/arcade/recheck", { body: job, secret: "s3cret-valuf" }],
  ["shortSecret", "/api/arcade/recheck", { body: job, secret: "s3cret" }],
  [
    "oversized",
    "/api/arcade/recheck",
    { body: { ...job, pad: "x".repeat(600) }, secret: "s3cret-value" },
  ],
  [
    "extraField",
    "/api/arcade/recheck",
    { body: { ...job, url: "https://evil.example" }, secret: "s3cret-value" },
  ],
  ["notJson", "/api/arcade/recheck", { body: "{", secret: "s3cret-value" }],
  ["leaseLost", "/api/arcade/recheck", { body: job, secret: "s3cret-value" }],
  [
    "eventOversized",
    "/api/arcade/deliver-event",
    { body: { ...job, pad: "x".repeat(600) }, secret: "s3cret-value" },
  ],
  [
    "eventExtraField",
    "/api/arcade/deliver-event",
    { body: { ...job, extra: 1 }, secret: "s3cret-value" },
  ],
  [
    "eventLeaseLost",
    "/api/arcade/deliver-event",
    { body: job, secret: "s3cret-value" },
  ],
] as const)
  workers[name] = await run(
    route === "/api/arcade/recheck" ? recheck : deliver,
    route,
    {
      method: "POST",
      body: init.body,
      headers:
        "secret" in init ? { "x-arcade-secret": init.secret } : undefined,
    },
  );
workers.eventDelivered = await run(deliver, "/api/arcade/deliver-event", {
  method: "POST",
  body: job,
  headers: { "x-arcade-secret": "s3cret-value" },
  responder: (sql) =>
    sql.includes("arcade_data_event_payload")
      ? [
          {
            value: {
              app_id: APP,
              url: "https://events.example-host.com/uloggd",
              subject: "subject-1",
              event: "nickname_changed",
              nickname: "Novo",
              created_at: "2026-10-13T00:00:00Z",
            },
          },
        ]
      : sql.includes("complete_arcade_data_event")
        ? [
            {
              value: {
                state: "delivered",
                app_id: APP,
                first_failure_today: false,
              },
            },
          ]
        : [],
});
const jwks = handler("/api/v1/arcade/jwks", "GET");
workers.jwks = await run(jwks, "/api/v1/arcade/jwks");
signing = false;
workers.jwksNoKeys = await run(jwks, "/api/v1/arcade/jwks");
workers.eventNoKeys = await run(deliver, "/api/arcade/deliver-event", {
  method: "POST",
  body: job,
  headers: { "x-arcade-secret": "s3cret-value" },
});
const identity = handler("/api/arcade/identity", "POST");
workers.identityNoKeys = await run(identity, "/api/arcade/identity", {
  method: "POST",
  body: { instance_id: INSTANCE, nonce: "n".repeat(20) },
});
signing = true;
workers.identity = await run(identity, "/api/arcade/identity", {
  method: "POST",
  body: { instance_id: INSTANCE, nonce: "n".repeat(20) },
  responder: () => [
    {
      value: {
        aud: APP,
        sub: "pairwise",
        nickname: "Raposa Azul 12",
        scope: "identify",
        iid: INSTANCE,
        mode: "live",
      },
    },
  ],
});

// --- The player's host routes ---------------------------------------------

const player: Record<string, Awaited<ReturnType<typeof run>>> = {};
const launchRecord = (entry: string, capabilities: string[] = []) => ({
  instance_id: INSTANCE,
  frame_id: FRAME,
  app_id: APP,
  release_id: RELEASE,
  kind: "live",
  mode: "live",
  role: "player",
  entry_url: entry,
  origin: new URL(entry).origin,
  capabilities,
  scopes: ["identify"],
  orientation: "any",
  platforms: ["desktop"],
  game: { slug: "good-game", name: "Bom Jogo", icon_url: null, host: "x" },
  controller: {
    name: "Acme",
    country: "US",
    privacy_url: "https://acme.example-host.com/privacy",
    privacy_contact: "privacy@acme.example-host.com",
  },
  notice_required: true,
  grant: null,
  suggested_nickname: "Raposa Azul 12",
});
const launch = handler("/api/arcade/launch", "POST");
const launchBody = {
  kind: "live",
  target: "good-game",
  platform: "desktop",
  locale: "pt-BR",
};
player.launch = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: launchBody,
  responder: () => [
    { value: launchRecord("https://game.example-host.com/", ["pointer-lock"]) },
  ],
});
const rememberedAtLaunch = { ...plays.get(INSTANCE) };
player.launchDenied = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: launchBody,
  responder: () => [{ value: launchRecord("https://uloggd.com/game") }],
});
// The owner's development URL: its own rules, and the local network for a
// game on the owner's machine.
const overrideBody = {
  kind: "override",
  target: APP,
  platform: "desktop",
  locale: "en",
};
const overrideRecord = (entry: string, origin = new URL(entry).origin) => ({
  ...launchRecord(entry),
  origin,
  kind: "override",
  mode: "test",
  role: "owner",
});
player.launchOverride = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: overrideBody,
  responder: () => [{ value: overrideRecord("http://localhost:5173/") }],
});
player.launchOverridePublic = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: overrideBody,
  responder: () => [{ value: overrideRecord(PUBLIC_DEV_URL) }],
});
player.launchOverrideMismatch = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: overrideBody,
  responder: () => [
    {
      value: overrideRecord("http://localhost:5173/", "http://localhost:5174"),
    },
  ],
});
player.launchOverrideSameSite = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: overrideBody,
  headers: { host: "localhost:3100" },
  responder: () => [{ value: overrideRecord("http://localhost:5173/") }],
});
// The same entry under a live launch: the release rules refuse it.
player.launchLiveLoopback = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: launchBody,
  responder: () => [{ value: launchRecord("http://localhost:5173/") }],
});
player.launchOverrideSlug = await run(launch, "/api/arcade/launch", {
  method: "POST",
  body: { ...overrideBody, target: "good-game" },
});
for (const [name, code, message] of [
  ["launchOverrideMissing", "P0002", "override_not_found"],
  ["launchOverrideExpired", "55006", "override_expired"],
  ["launchOverrideOriginInUse", "55006", "origin_in_use"],
  ["launchOverrideDenied", "22023", "url_denied"],
] as const)
  player[name] = await run(launch, "/api/arcade/launch", {
    method: "POST",
    body: overrideBody,
    responder: failWith(code, message),
  });
player.consent = await run(
  handler("/api/arcade/consent", "POST"),
  "/api/arcade/consent",
  {
    method: "POST",
    body: {
      instance_id: INSTANCE,
      scopes: ["identify"],
      nickname: "Raposa Azul 12",
      consent_version: "2026-10-13",
      locale: "en",
    },
    responder: (sql, values) =>
      sql.includes("arcade_consent_context")
        ? [
            {
              value: {
                game_name: "Bom Jogo",
                controller_name: "Acme",
                controller_country: "US",
                mode: "test",
              },
            },
          ]
        : sql.includes("grant_arcade_scopes")
          ? [{ value: { scopes: values[1], nickname: values[2] } }]
          : [],
  },
);
player.consentOldVersion = await run(
  handler("/api/arcade/consent", "POST"),
  "/api/arcade/consent",
  {
    method: "POST",
    body: {
      instance_id: INSTANCE,
      scopes: ["identify"],
      nickname: "Raposa Azul 12",
      consent_version: "2020-01-01",
      locale: "en",
    },
  },
);
player.end = await run(handler("/api/arcade/end", "POST"), "/api/arcade/end", {
  method: "POST",
  body: JSON.stringify({
    instance_id: INSTANCE,
    frame_id: FRAME,
    active_seconds: 30,
  }),
  headers: { "content-type": "text/plain;charset=UTF-8" },
});
const rememberedAfterEnd = plays.has(INSTANCE);
// A beat after Fechar: the play is forgotten, so the database answers it,
// and its closed state stays its own.
const closedPlay: Responder = (sql) =>
  sql.includes("touch_arcade_play")
    ? [
        {
          value: {
            state: "closed",
            close_code: 4010,
            scopes: [],
            app_id: APP,
            slug: "good-game",
          },
        },
      ]
    : sql.includes("arcade_frame_policy")
      ? [
          {
            origin: "https://game.example-host.com",
            app_id: APP,
            release_id: RELEASE,
          },
        ]
      : [];
player.heartbeatClosed = await run(
  handler("/api/arcade/heartbeat", "POST"),
  "/api/arcade/heartbeat",
  {
    method: "POST",
    body: { instance_id: INSTANCE, frame_id: FRAME, active_seconds: 30 },
    responder: closedPlay,
  },
);
const stateAfterEndedBeat = appStates.get(APP) ?? null;
// A beat within two minutes of the last write: the state from the cache,
// the scopes remembered, the seconds kept for later.
const live = [
  { origin: "https://game.example-host.com", app_id: APP, release_id: RELEASE },
];
const okState: Responder = (sql) =>
  sql.includes("touch_arcade_play")
    ? [
        {
          value: {
            state: "ok",
            close_code: null,
            scopes: ["identify"],
            app_id: APP,
            slug: "good-game",
          },
        },
      ]
    : sql.includes("arcade_frame_policy")
      ? live
      : sql.includes("from public.arcade_plays")
        ? [{ role: "player" }]
        : [];
const beat = { instance_id: INSTANCE, frame_id: FRAME, active_seconds: 30 };
const playerPlay = () => ({
  profileId: VIEWER,
  appId: APP,
  frameId: FRAME,
  lastWriteMs: Date.now(),
  scopes: ["identify"],
  pendingSeconds: 0,
  role: "player",
  slug: "good-game",
});
appStates.clear();
plays.set(INSTANCE, playerPlay());
player.heartbeatHit = await run(
  handler("/api/arcade/heartbeat", "POST"),
  "/api/arcade/heartbeat",
  { method: "POST", body: beat, responder: okState },
);
player.heartbeatHit2 = await run(
  handler("/api/arcade/heartbeat", "POST"),
  "/api/arcade/heartbeat",
  { method: "POST", body: beat, responder: okState },
);
// Two minutes on: this beat writes, with every second not yet written.
plays.set(INSTANCE, {
  ...(plays.get(INSTANCE) as object),
  lastWriteMs: Date.now() - 121_000,
});
player.heartbeatDue = await run(
  handler("/api/arcade/heartbeat", "POST"),
  "/api/arcade/heartbeat",
  { method: "POST", body: beat, responder: okState },
);
player.heartbeatOtherFrame = await run(
  handler("/api/arcade/heartbeat", "POST"),
  "/api/arcade/heartbeat",
  {
    method: "POST",
    body: { ...beat, frame_id: "BBBBBBBBBBBBBBBBBBBBBB" },
    responder: okState,
  },
);

// A reviewer's play whose claim lapsed beats while the game's state is cold:
// its closed answer is its own, and never the game's.
const heartbeat = handler("/api/arcade/heartbeat", "POST");
const reviewBeat = { ...beat, instance_id: REVIEW_INSTANCE };
appStates.clear();
plays.set(REVIEW_INSTANCE, {
  ...playerPlay(),
  role: "reviewer",
  scopes: [],
});
player.heartbeatReviewerLapsed = await run(heartbeat, "/api/arcade/heartbeat", {
  method: "POST",
  body: reviewBeat,
  responder: closedPlay,
});
const stateAfterReviewer = appStates.get(APP) ?? null;
plays.set(INSTANCE, playerPlay());
player.heartbeatPlayerAfterReviewer = await run(
  heartbeat,
  "/api/arcade/heartbeat",
  { method: "POST", body: beat, responder: okState },
);
// The other way: the game is suspended, which a review play may still open.
// The reviewer's "ok" stays its own, and players are closed.
appStates.clear();
plays.set(REVIEW_INSTANCE, { ...playerPlay(), role: "reviewer" });
const suspended: Responder = (sql) =>
  sql.includes("arcade_frame_policy") ? [] : okState(sql, []);
player.heartbeatReviewerOpen = await run(heartbeat, "/api/arcade/heartbeat", {
  method: "POST",
  body: reviewBeat,
  responder: suspended,
});
const stateAfterReviewerOpen = appStates.get(APP) ?? null;
player.heartbeatPlayerSuspended = await run(
  heartbeat,
  "/api/arcade/heartbeat",
  { method: "POST", body: beat, responder: suspended },
);
// A memory without a role (an older build's) goes to the database, which
// gives the role back for the beats after it.
appStates.clear();
const { role: _role, ...roleless } = playerPlay();
void _role;
plays.set(INSTANCE, roleless);
player.heartbeatNoRole = await run(heartbeat, "/api/arcade/heartbeat", {
  method: "POST",
  body: beat,
  responder: okState,
});
const roleAfterNoRole = plays.get(INSTANCE)?.role ?? null;
// The consent route lands between a beat's read and its write: the beat
// keeps the new scopes rather than writing back the ones it read.
plays.set(INSTANCE, { ...playerPlay(), scopes: [] });
afterRead = () =>
  plays.set(INSTANCE, { ...playerPlay(), scopes: ["identify"] });
player.heartbeatDuringConsent = await run(heartbeat, "/api/arcade/heartbeat", {
  method: "POST",
  body: beat,
  responder: okState,
});
const scopesAfterConsentRace = plays.get(INSTANCE)?.scopes ?? null;
// Revogar while the game runs: its remembered play is forgotten, so the next
// beat asks the database, which answers without the scope.
plays.set(INSTANCE, playerPlay());
const grants = handler(`/api/v1/account/arcade/grants/${APP}`, "DELETE");
player.revoke = await run(grants, `/api/v1/account/arcade/grants/${APP}`, {
  method: "DELETE",
  responder: (sql) =>
    sql.includes("from public.arcade_plays") ? [{ id: INSTANCE }] : [],
});
const rememberedAfterRevoke = plays.has(INSTANCE);
player.heartbeatAfterRevoke = await run(heartbeat, "/api/arcade/heartbeat", {
  method: "POST",
  body: beat,
  responder: (sql) =>
    sql.includes("touch_arcade_play")
      ? [
          {
            value: {
              state: "ok",
              close_code: null,
              scopes: [],
              app_id: APP,
              slug: "good-game",
            },
          },
        ]
      : okState(sql, []),
});
// Violation signals: the caller's own play is logged with who sent it; any
// other instance id is answered the same and logged nowhere.
const violation = handler("/api/arcade/violation", "POST");
player.violationForeign = await run(violation, "/api/arcade/violation", {
  method: "POST",
  body: { instance_id: FOREIGN_INSTANCE, kind: "navigation" },
});
const signalsAfterForeign = signals.length;
player.violationOwn = await run(violation, "/api/arcade/violation", {
  method: "POST",
  body: { instance_id: INSTANCE, kind: "navigation", detail: "top" },
});
// A report that was not logged is not remembered either: the same report,
// once the database finds the play the caller's, is logged.
player.violationLater = await run(violation, "/api/arcade/violation", {
  method: "POST",
  body: { instance_id: FOREIGN_INSTANCE, kind: "navigation" },
  responder: (sql) =>
    sql.includes("select role from public.arcade_plays")
      ? [{ role: "player" }]
      : [],
});
player.framePolicyBadTarget = await run(
  handler("/api/arcade/frame-policy", "GET"),
  "/api/arcade/frame-policy?kind=review&target=good-game",
);
player.framePolicyNone = await run(
  handler("/api/arcade/frame-policy", "GET"),
  "/api/arcade/frame-policy?kind=live&target=good-game",
);
player.framePolicyOverride = await run(
  handler("/api/arcade/frame-policy", "GET"),
  `/api/arcade/frame-policy?kind=override&target=${APP}`,
  {
    responder: (sql) =>
      sql.includes("arcade_frame_policy")
        ? [
            {
              origin: "http://localhost:5173",
              app_id: APP,
              release_id: RELEASE,
            },
          ]
        : [],
  },
);
player.framePolicyOverrideSlug = await run(
  handler("/api/arcade/frame-policy", "GET"),
  "/api/arcade/frame-policy?kind=override&target=good-game",
);

// --- Reports and notifications -------------------------------------------

const reports = (await import("@/app/api/v1/reports/route")) as {
  POST: Handler;
};
const other: Record<string, Awaited<ReturnType<typeof run>>> = {};
other.reportGame = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  body: { on: "ARCADE_APP", id: APP, reason: "SCAM", instance_id: INSTANCE },
  responder: (sql) =>
    sql.includes("report_arcade_app") ? [{ value: "report-1" }] : [],
});
other.reportGameWithKey = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  key: "social.write",
  body: { on: "ARCADE_APP", id: APP, reason: "SCAM" },
});
other.reportOwnGame = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  body: { on: "ARCADE_APP", id: APP, reason: "SCAM" },
  responder: failWith("42501", "own_app"),
});
other.scamOnProfile = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  body: { on: "PROFILE", username: "someone", reason: "SCAM" },
});
const notifications = (await import("@/app/api/v1/notifications/route")) as {
  GET: Handler;
};
const notice = (kind: string) => ({
  id: kind,
  kind,
  target_id: kind.startsWith("arcade_") ? APP : null,
  target_title: null,
  created_at: "2026-10-13T00:00:00Z",
  read_at: null,
  actor_username: "somebody",
  recipient_username: "me",
  actor_display_name: "Somebody",
  actor_avatar_url: null,
});
other.notifications = await run(notifications.GET, "/api/v1/notifications", {
  responder: (sql) =>
    sql.startsWith("select notification.id")
      ? [
          notice("review_like"),
          notice("moderation_warning"),
          notice("moderation_suspended"),
          notice("arcade_release_decided"),
          notice("arcade_listing_decided"),
          notice("arcade_app_suspended"),
          notice("arcade_app_restored"),
          notice("arcade_app_hidden"),
        ]
      : [],
});

// --- The console's Arcade actions and reads -------------------------------

const moderation = (await import("@/app/api/moderation/route")) as {
  GET: Handler;
  POST: Handler;
};
const staff: Record<string, Awaited<ReturnType<typeof run>>> = {};
staff.claimWithoutPasskey = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: { do: "arcade_claim", item_kind: "release", target: RELEASE },
  responder: failWith("42501", "passkey_required"),
});
const claimIdentity = staffIdentity;
staff.claimExtraField = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_claim",
    item_kind: "release",
    target: RELEASE,
    as: "someone",
  },
});
// The developer's address, for every mail below.
const contact = (sql: string) =>
  sql.includes("arcade_owner_contact")
    ? [{ email: "dev@example-host.com", locale: "en", name: "Bom Jogo" }]
    : null;
/** Where the game is before and after the action, in that order. */
const moved = (...states: { status: string; flagged: boolean }[]) => {
  let at = 0;
  return (sql: string) =>
    sql.includes("arcade_app_moderation_state")
      ? [{ value: states[Math.min(at++, states.length - 1)] }]
      : null;
};
const mailed = async (name: string, from: number) => {
  await settle();
  staffMails[name] = mails.slice(from);
};
const staffMails: Record<string, Mail[]> = {};
const suspendBody = {
  do: "arcade_app",
  app_id: APP,
  action: "suspend",
  reason: "Fake login form on level 2",
  note: "seen in review",
  report_ids: [],
};
const listed = { status: "listed", flagged: false };
const off = { status: "suspended", flagged: false };
let state = moved(listed, off);
let sent = mails.length;
staff.suspend = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: suspendBody,
  responder: (sql) =>
    contact(sql) ??
    state(sql) ??
    (sql.includes("moderate_arcade_app")
      ? [{ value: { id: APP, slug: "good-game", status: "suspended" } }]
      : []),
});
await mailed("suspend", sent);
// The same suspension again, from another case: nothing moved.
state = moved(off, off);
sent = mails.length;
staff.suspendAgain = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: suspendBody,
  responder: (sql) =>
    contact(sql) ??
    state(sql) ??
    (sql.includes("moderate_arcade_app")
      ? [{ value: { id: APP, slug: "good-game", status: "suspended" } }]
      : []),
});
await mailed("suspendAgain", sent);
const review =
  (decision: string, number: number | null = null) =>
  () => [
    {
      value: {
        id: "review-1",
        kind: "rereview",
        app_id: APP,
        release_id: RELEASE,
        listing_id: null,
        decision,
        reasons: ["credential_or_payment_form"],
        note_to_developer: "Asks for a password",
        decided_at: "2026-10-13T00:00:00Z",
        ...(number === null ? {} : { number }),
      },
    },
  ];
// Every item of the checklist, as the console sends it.
const { ARCADE_CHECKLIST } = await import("@/features/arcade/contracts");
const checklist = Object.fromEntries(
  ARCADE_CHECKLIST.map((item) => [item, true]),
);
const rereview = (decision: string) => ({
  do: "arcade_decide_rereview",
  app_id: APP,
  decision,
  reasons: ["credential_or_payment_form"],
  note_to_developer: "Asks for a password",
  staff_note: null,
  checklist,
});
// A re-review that suspends a game another moderator already suspended (the
// third run) moved nothing, and mails nothing either.
for (const [name, decision, states] of [
  ["rereview_passed", "passed", [listed, listed]],
  ["rereview_suspended", "suspended", [listed, off]],
  ["rereview_suspendedAgain", "suspended", [off, off]],
] as const) {
  sent = mails.length;
  const decided = review(decision);
  const where = moved(...states);
  staff[name] = await run(moderation.POST, "/api/moderation", {
    method: "POST",
    body: rereview(decision),
    responder: (sql) =>
      contact(sql) ??
      where(sql) ??
      (sql.includes("decide_arcade_rereview") ? decided() : []),
  });
  await mailed(name, sent);
}
sent = mails.length;
const approvedFour = review("approved", 4);
staff.releaseDecided = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_decide_release",
    release_id: RELEASE,
    decision: "approved",
    reasons: [],
    note_to_developer: null,
    staff_note: null,
    checklist,
    check_id: null,
  },
  responder: (sql) =>
    contact(sql) ??
    (sql.includes("decide_arcade_release") ? approvedFour() : []),
});
await mailed("releaseDecided", sent);
// The global kill: every game with a live release is forgotten at once.
appStates.set(APP, "playable");
sent = mails.length;
staff.flagGlobal = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_flag",
    level: "global",
    app_id: null,
    active: true,
    reason: "Incident",
  },
  responder: (sql) =>
    sql.includes("from public.arcade_apps")
      ? [{ id: APP, slug: "good-game" }]
      : [],
});
await mailed("flagGlobal", sent);
const stateAfterGlobalFlag = appStates.get(APP) ?? null;
// An app flag tells the developer once, as a suspension.
state = moved(listed, { status: "listed", flagged: true });
sent = mails.length;
staff.flagApp = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_flag",
    level: "app",
    app_id: APP,
    active: true,
    reason: "Phishing reported",
  },
  responder: (sql) => contact(sql) ?? state(sql) ?? [],
});
await mailed("flagApp", sent);
// Clearing the flag of a game that is also suspended does not say it is back.
state = moved(
  { status: "suspended", flagged: true },
  { status: "suspended", flagged: false },
);
sent = mails.length;
staff.unflagSuspended = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_flag",
    level: "app",
    app_id: APP,
    active: false,
    reason: "Cleared",
  },
  responder: (sql) => contact(sql) ?? state(sql) ?? [],
});
await mailed("unflagSuspended", sent);
// A scheduled re-check that hides the game: the developer is told why, and
// the game is named as its approved listing names it, not by its slug. The
// URL fails the rules, so nothing is fetched.
sent = mails.length;
staff.hiddenByCheck = await run(recheck, "/api/arcade/recheck", {
  method: "POST",
  body: job,
  headers: { "x-arcade-secret": "s3cret-value" },
  responder: (sql) =>
    contact(sql) ??
    (sql.includes("arcade_check_target")
      ? [
          {
            app_id: APP,
            release_id: RELEASE,
            url: "http://insecure.example/",
            origin: "http://insecure.example",
            data_events_url: null,
            third_party_origins: [],
          },
        ]
      : sql.includes("complete_arcade_url_check")
        ? [
            {
              value: {
                passed: false,
                app_id: APP,
                slug: "good-game",
                status_before: "listed",
                status_after: "hidden",
                origin_claimed: false,
                hidden_reason: "provider_change",
              },
            },
          ]
        : []),
});
await mailed("hiddenByCheck", sent);
// The next check lists it again: the developer hears that too, from the
// checks rather than from a moderator. What the check found is the
// database's answer here; the route acts on the statuses it returns.
sent = mails.length;
staff.relistedByCheck = await run(recheck, "/api/arcade/recheck", {
  method: "POST",
  body: job,
  headers: { "x-arcade-secret": "s3cret-value" },
  responder: (sql) =>
    contact(sql) ??
    (sql.includes("arcade_check_target")
      ? [
          {
            app_id: APP,
            release_id: RELEASE,
            url: "http://insecure.example/",
            origin: "http://insecure.example",
            data_events_url: null,
            third_party_origins: [],
          },
        ]
      : sql.includes("complete_arcade_url_check")
        ? [
            {
              value: {
                passed: true,
                app_id: APP,
                slug: "good-game",
                status_before: "hidden",
                status_after: "listed",
                origin_claimed: false,
                hidden_reason: null,
                restored_notified: true,
              },
            },
          ]
        : []),
});
await mailed("relistedByCheck", sent);
// Listed again while a flag still keeps the game off: 0128 withholds the
// notice, so the email stays quiet too.
sent = mails.length;
staff.relistedUnderFlag = await run(recheck, "/api/arcade/recheck", {
  method: "POST",
  body: job,
  headers: { "x-arcade-secret": "s3cret-value" },
  responder: (sql) =>
    contact(sql) ??
    (sql.includes("arcade_check_target")
      ? [
          {
            app_id: APP,
            release_id: RELEASE,
            url: "http://insecure.example/",
            origin: "http://insecure.example",
            data_events_url: null,
            third_party_origins: [],
          },
        ]
      : sql.includes("complete_arcade_url_check")
        ? [
            {
              value: {
                passed: true,
                app_id: APP,
                slug: "good-game",
                status_before: "hidden",
                status_after: "listed",
                origin_claimed: false,
                hidden_reason: null,
                restored_notified: false,
              },
            },
          ]
        : []),
});
await mailed("relistedUnderFlag", sent);
staff.queue = await run(
  moderation.GET,
  "/api/moderation?arcade=queue&queue=pending",
  {
    responder: (sql) =>
      sql.includes("arcade_review_queue")
        ? [{ value: { data: [], next: null } }]
        : [],
  },
);
staff.itemWithoutTarget = await run(
  moderation.GET,
  "/api/moderation?arcade=item&item_kind=release",
);
staff.itemMissing = await run(
  moderation.GET,
  `/api/moderation?arcade=item&item_kind=release&target=${RELEASE}`,
  { responder: () => [{ value: null }] },
);
// Re-review coverage and the check diff (0129), and the rules around them.
const ICON_KEY = `layout/${VIEWER}/${APP}.webp`;
const coverage = {
  quarter_days: 90,
  floor_days: 77,
  sample_size: 3,
  eligible: 4,
  covered: 3,
  coming_due: 1,
  overdue: 1,
  waiting: 1,
  apps: [
    {
      app_id: APP,
      slug: "good-game",
      name: "Bom Jogo",
      icon_url: ICON_KEY,
      last_reviewed_at: null,
      days_since_review: null,
      waiting_since: "2026-10-12T00:00:00Z",
    },
  ],
  weeks: [],
};
staff.coverage = await run(moderation.GET, "/api/moderation?arcade=coverage", {
  responder: (sql) =>
    sql.includes("arcade_rereview_coverage") ? [{ value: coverage }] : [],
});
staff.coverageNotReviewer = await run(
  moderation.GET,
  "/api/moderation?arcade=coverage",
  { responder: failWith("42501", "not_reviewer") },
);
const diff = {
  release: { id: RELEASE, app_id: APP, number: 2, status: "approved" },
  approval: null,
  base: null,
  head: null,
  history: [],
};
staff.diff = await run(
  moderation.GET,
  `/api/moderation?arcade=diff&release=${RELEASE}&base=${INSTANCE}`,
  {
    responder: (sql) =>
      sql.includes("arcade_check_diff") ? [{ value: diff }] : [],
  },
);
staff.diffMissing = await run(
  moderation.GET,
  `/api/moderation?arcade=diff&release=${RELEASE}`,
  { responder: () => [{ value: null }] },
);
staff.diffCheckMissing = await run(
  moderation.GET,
  `/api/moderation?arcade=diff&release=${RELEASE}&head=${INSTANCE}`,
  { responder: failWith("P0002", "check_not_found") },
);
staff.diffSameCheck = await run(
  moderation.GET,
  `/api/moderation?arcade=diff&release=${RELEASE}&base=${INSTANCE}&head=${INSTANCE}`,
  { responder: failWith("22023", "fields_invalid", undefined, "base_check") },
);
staff.diffBadRelease = await run(
  moderation.GET,
  "/api/moderation?arcade=diff&release=good-game",
);
staff.claimSameReviewer = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: { do: "arcade_claim", item_kind: "rereview", target: APP },
  responder: failWith("42501", "same_reviewer"),
});
for (const [name, size] of [
  ["sampleNone", 0],
  ["sampleMost", 10],
  ["sampleTooMany", 11],
  ["sampleHalf", 2.5],
] as const)
  staff[name] = await run(moderation.POST, "/api/moderation", {
    method: "POST",
    body: { do: "arcade_settings", changes: { rereview_sample_size: size } },
    responder: (sql, values) =>
      sql.includes("set_arcade_settings")
        ? [
            {
              value: {
                rereview_sample_size: JSON.parse(String(values[0]))
                  .rereview_sample_size,
              },
            },
          ]
        : [],
  });

// --- 2b: report holds, the denylist by domain, blocks, the network list ----

// Releasing a hold that hid the game: it is back, said as a restore.
const hidden = { status: "hidden", flagged: false };
const releaseHold = {
  do: "arcade_app",
  app_id: APP,
  action: "release_hold",
  reason: "The reports did not hold up",
  note: "played it through",
  report_ids: [INSTANCE],
};
appStates.set(APP, "hidden");
state = moved(hidden, listed);
sent = mails.length;
staff.releaseHold = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: releaseHold,
  responder: (sql) =>
    contact(sql) ??
    state(sql) ??
    (sql.includes("moderate_arcade_app")
      ? [{ value: { id: APP, slug: "good-game", status: "listed" } }]
      : []),
});
await mailed("releaseHold", sent);
const stateAfterReleaseHold = appStates.get(APP) ?? null;
// A hold that was only due: the game never left, nobody is told.
state = moved(listed, listed);
sent = mails.length;
staff.releaseDueHold = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: releaseHold,
  responder: (sql) =>
    contact(sql) ??
    state(sql) ??
    (sql.includes("moderate_arcade_app")
      ? [{ value: { id: APP, slug: "good-game", status: "listed" } }]
      : []),
});
await mailed("releaseDueHold", sent);
staff.releaseHoldForeignReport = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: releaseHold,
  responder: (sql) =>
    state(sql) ??
    (sql.includes("moderate_arcade_app")
      ? failWith("22023", "fields_invalid", undefined, "report_ids")(sql, [])
      : []),
});

// The host denylist: as typed, or the typed host's whole registrable domain.
// The games live under it are forgotten either way.
const underPattern: Responder = (sql) =>
  sql.includes("join public.arcade_releases r")
    ? [{ id: APP, slug: "good-game" }]
    : [];
appStates.set(APP, "playable");
staff.denyDomain = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_denylist",
    pattern: "play.games.example.co.uk",
    scope: "domain",
    active: true,
    reason: "Phishing kit",
  },
  responder: underPattern,
});
const stateAfterDenyDomain = appStates.get(APP) ?? null;
staff.denyHost = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_denylist",
    pattern: "play.example-host.com",
    active: true,
    reason: "Phishing kit",
  },
  responder: underPattern,
});
// A public suffix has no registrable domain to deny whole.
for (const [name, pattern] of [
  ["denyDomainSuffix", "github.io"],
  ["denyDomainAddress", "203.0.113.10"],
] as const)
  staff[name] = await run(moderation.POST, "/api/moderation", {
    method: "POST",
    body: {
      do: "arcade_denylist",
      pattern,
      scope: "domain",
      active: true,
      reason: null,
    },
    responder: underPattern,
  });
staff.denyDomainWildcard = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_denylist",
    pattern: "*.example.co.uk",
    scope: "domain",
    active: true,
    reason: null,
  },
});
staff.domainPreview = await run(
  moderation.GET,
  "/api/moderation?arcade=domain&host=play.games.example.co.uk",
);
staff.domainPreviewSuffix = await run(
  moderation.GET,
  "/api/moderation?arcade=domain&host=github.io",
);
staff.domainPreviewBad = await run(
  moderation.GET,
  "/api/moderation?arcade=domain&host=Not%20a%20host",
);

// Publisher blocks (0130).
const blockBody = {
  do: "arcade_publisher_block",
  profile_id: VIEWER,
  blocked: true,
  reason: "Spam games",
};
staff.block = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: blockBody,
});
staff.blockWithoutReason = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: { ...blockBody, reason: null },
});
staff.unblockNotAdmin = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: { ...blockBody, blocked: false, reason: null },
  responder: failWith("42501", "admin_required"),
});
staff.blockReasonRefused = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: blockBody,
  responder: failWith("22023", "fields_invalid", undefined, "reason"),
});

// The network denylist (0131).
const networkBody = {
  do: "arcade_network_denylist",
  kind: "asn",
  value: "64500",
  action: "deny",
  active: true,
  reason: "Bulletproof host",
};
staff.network = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: networkBody,
});
staff.networkAsText = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: { ...networkBody, value: "AS64500" },
});
staff.networkLiftWithoutPasskey = await run(
  moderation.POST,
  "/api/moderation",
  {
    method: "POST",
    body: { ...networkBody, active: false },
    responder: failWith("42501", "passkey_required"),
  },
);

// An approval the network verdict refuses (0131), as the console reads it.
staff.decideNetworkDenied = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_decide_release",
    release_id: RELEASE,
    decision: "approved",
    reasons: [],
    note_to_developer: null,
    staff_note: null,
    checklist,
    check_id: null,
  },
  responder: failWith("22023", "url_denied", "entry_url", "network"),
});

// The published list's state filter (0132), and the settings 2b added.
const publishedPage: Responder = (sql) =>
  sql.includes("arcade_published") ? [{ value: { data: [], next: null } }] : [];
staff.published = await run(
  moderation.GET,
  "/api/moderation?arcade=published",
  { responder: publishedPage },
);
staff.publishedHidden = await run(
  moderation.GET,
  "/api/moderation?arcade=published&state=report_hidden&q=%20orbit%20",
  { responder: publishedPage },
);
staff.publishedBadState = await run(
  moderation.GET,
  "/api/moderation?arcade=published&state=hidden",
  { responder: publishedPage },
);
staff.settings2b = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_settings",
    changes: { report_hold_child_safety_daily_cap: 7, open_publishing: false },
  },
  responder: (sql, values) =>
    sql.includes("set_arcade_settings")
      ? [{ value: JSON.parse(String(values[0])) }]
      : [],
});
staff.settings2bTooHigh = await run(moderation.POST, "/api/moderation", {
  method: "POST",
  body: {
    do: "arcade_settings",
    changes: { report_hold_child_safety_daily_cap: 51 },
  },
});

console.log(
  JSON.stringify({
    staff,
    staffMails,
    cacheState: {
      rememberedAtLaunch,
      rememberedAfterEnd,
      stateAfterEndedBeat,
      stateAfterReviewer,
      stateAfterReviewerOpen,
      roleAfterNoRole,
      scopesAfterConsentRace,
      rememberedAfterRevoke,
      stateAfterGlobalFlag,
      stateAfterReleaseHold,
      stateAfterDenyDomain,
    },
    signals: { afterForeign: signalsAfterForeign, logged: signals },
    claimIdentity,
    ids: {
      viewer: VIEWER,
      app: APP,
      release: RELEASE,
      instance: INSTANCE,
      foreign: FOREIGN_INSTANCE,
    },
    withKey,
    recent,
    reasons,
    overrides,
    terms,
    workers,
    player,
    other,
  }),
);
