import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils, twoFactor } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  assurancePlugin,
  createUloggdAuth,
} from "@/integrations/better-auth/config";
import {
  ACCOUNT_CHANGED_MESSAGE,
  ceremonyStartPaths,
  changingAccountPaths,
  checksViewer,
  staleViewerPlugin,
} from "@/integrations/better-auth/stale-viewer";
import * as schema from "@/server/db/schema/auth";
import { VIEWER_HEADER } from "@/shared/api/viewer-header";
import { noticeStaleAccount } from "@/shared/api/viewer-fetch";

/**
 * The stale-tab check on Better Auth's own endpoints, through its handler.
 *
 * Settings writes to /api/auth directly through the auth client, and some of
 * those writes need no password: signing the other sessions out, changing
 * the email, the passkeys. A tab left open on account A, in a browser that
 * has since made B active, sent them with B's session and changed B. These
 * are the real endpoints of the installed Better Auth with the plugins in
 * production's order, over an in-memory store: the page names A
 * (VIEWER_HEADER) while B's session is the active one.
 */

const ORIGIN = "http://localhost:3118";

// The assurance plugin's after hooks write flags through Drizzle; here they
// only need somewhere to go.
const writes = { where: async () => undefined };
const database = {
  update: () => ({ set: () => writes }),
  delete: () => writes,
  transaction: async (run: (transaction: unknown) => Promise<unknown>) =>
    run(database),
} as unknown as NodePgDatabase<typeof schema>;

function makeAuth() {
  return betterAuth({
    baseURL: ORIGIN,
    basePath: "/api/auth",
    secret: "stale-viewer-test-secret-0123456789abcdef",
    trustedOrigins: [ORIGIN],
    logger: { disabled: true },
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      twoFactor: [],
      passkey: [],
    }),
    emailAndPassword: { enabled: true },
    user: {
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async () => undefined,
      },
    },
    socialProviders: {
      google: { clientId: "test-client", clientSecret: "test-secret" },
    },
    rateLimit: { enabled: false },
    session: {
      cookieCache: { enabled: false },
      additionalFields: {
        mfaVerified: { type: "boolean", input: false, defaultValue: false },
        passkeyVerified: { type: "boolean", input: false, defaultValue: false },
      },
    },
    // As production orders them (config.ts): the check, then the gates.
    plugins: [
      passkey({ rpName: "uloggd", rpID: "localhost", origin: ORIGIN }),
      twoFactor({ issuer: "uloggd", allowPasswordless: true }),
      staleViewerPlugin(),
      assurancePlugin(database),
      testUtils(),
    ],
  });
}
type Auth = ReturnType<typeof makeAuth>;

/**
 * Production's own auth (createUloggdAuth), for the endpoints it serves with
 * every plugin config.ts installs, which makeAuth does not have to repeat.
 * Building it opens no connection: the database it is given is only
 * Drizzle's schema, which Better Auth's startup check compares.
 */
function productionAuth() {
  return createUloggdAuth(
    { _: { fullSchema: schema } } as never,
    { async send() {} },
    {
      BETTER_AUTH_URL: ORIGIN,
      BETTER_AUTH_SECRET: "stale-viewer-test-secret-0123456789abcdef",
      GOOGLE_CLIENT_ID: "test",
      GOOGLE_CLIENT_SECRET: "test",
      DISCORD_CLIENT_ID: "test",
      DISCORD_CLIENT_SECRET: "test",
      TWITCH_CLIENT_ID: "test",
      TWITCH_CLIENT_SECRET: "test",
      TURNSTILE_SECRET_KEY: "test",
    },
  );
}

/** An account, and a session for it in this browser. */
async function account(
  auth: Auth,
  {
    twoFactorEnabled = false,
    mfaVerified = true,
    minutesAgo = 1,
  }: {
    twoFactorEnabled?: boolean;
    mfaVerified?: boolean;
    minutesAgo?: number;
  } = {},
) {
  const context = await auth.$context;
  const user = await context.test.saveUser(
    context.test.createUser({ twoFactorEnabled }),
  );
  return {
    user,
    cookie: await session(auth, user.id, { mfaVerified, minutesAgo }),
  };
}

async function session(
  auth: Auth,
  userId: string,
  { mfaVerified = true, minutesAgo = 1 } = {},
) {
  const context = await auth.$context;
  const login = await context.test.login({ userId, session: { mfaVerified } });
  await context.adapter.update({
    model: "session",
    where: [{ field: "token", value: login.token }],
    update: { createdAt: new Date(Date.now() - minutesAgo * 60_000) },
  });
  return login.headers.get("cookie")!;
}

type Answer = {
  status: number;
  body: Record<string, unknown> | null;
  setCookie: string[];
};

async function call(
  auth: Auth,
  path: string,
  {
    cookie,
    viewer,
    body = {},
    method = "POST",
  }: {
    cookie?: string;
    viewer?: string;
    body?: Record<string, unknown>;
    method?: "GET" | "POST";
  } = {},
): Promise<Answer> {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (viewer) headers[VIEWER_HEADER] = viewer;
  if (method === "POST") headers["content-type"] = "application/json";
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method,
      headers,
      body: method === "POST" ? JSON.stringify(body) : undefined,
      redirect: "manual",
    }),
  );
  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return {
    status: response.status,
    body: parsed,
    setCookie: response.headers.getSetCookie(),
  };
}

function assertStale(answer: Answer, label: string) {
  assert.equal(answer.status, 409, `${label}: ${JSON.stringify(answer.body)}`);
  assert.deepEqual(
    answer.body,
    {
      error: "account_changed",
      code: "ACCOUNT_CHANGED",
      message: ACCOUNT_CHANGED_MESSAGE,
    },
    label,
  );
}

function assertNotStale(answer: Answer, label: string) {
  assert.notEqual(
    answer.status,
    409,
    `${label}: ${JSON.stringify(answer.body)}`,
  );
  assert.notEqual(answer.body?.error, "account_changed", label);
}

async function currentCode(totpURI: string) {
  const secret = new TextDecoder().decode(
    base32.decode(new URL(totpURI).searchParams.get("secret")!),
  );
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

/** The writes the settings page sends through the auth client, and others. */
const GUARDED_WRITES = [
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/change-email",
  "/change-password",
  "/update-user",
  "/delete-user",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  "/link-social",
  "/unlink-account",
];

test("signing the other sessions out from a tab showing another account is refused before it runs", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const shown = await account(auth);
  const active = await account(auth);
  await session(auth, active.user.id);
  assert.equal(
    (await context.internalAdapter.listSessions(active.user.id)).length,
    2,
  );

  const stale = await call(auth, "/revoke-other-sessions", {
    cookie: active.cookie,
    viewer: shown.user.id,
  });
  assertStale(stale, "/revoke-other-sessions");
  // The browser reads this answer as the reload prompt (viewer-fetch.ts).
  assert.equal(noticeStaleAccount(stale.status, stale.body), true);
  // Nothing ran: the active account's other session is still there.
  assert.equal(
    (await context.internalAdapter.listSessions(active.user.id)).length,
    2,
  );
});

test("adding a passkey from a tab showing another account is refused before it runs", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const shown = await account(auth);
  const active = await account(auth);
  const challenges = async () =>
    (await context.adapter.findMany({ model: "verification" })).length;
  const before = await challenges();
  // The ceremony's first half is a read, but it opens the device's passkey
  // dialog for the active account: refused like a write, before a challenge
  // is made, so the device is never asked to make a key.
  const stale = await call(auth, "/passkey/generate-register-options", {
    cookie: active.cookie,
    viewer: shown.user.id,
    method: "GET",
  });
  assertStale(stale, "/passkey/generate-register-options");
  assert.equal(noticeStaleAccount(stale.status, stale.body), true);
  assert.deepEqual(stale.setCookie, []);
  assert.equal(await challenges(), before);
  // No header (the previous build, which sent none on a read) is no check.
  const unnamed = await call(auth, "/passkey/generate-register-options", {
    cookie: active.cookie,
    method: "GET",
  });
  assert.equal(unnamed.status, 200, JSON.stringify(unnamed.body));
  // The page's own account starts the ceremony.
  const options = await call(auth, "/passkey/generate-register-options", {
    cookie: active.cookie,
    viewer: active.user.id,
    method: "GET",
  });
  assert.equal(options.status, 200, JSON.stringify(options.body));
  // The write that would register the authenticator on the active account
  // is refused the same way, whatever challenge the browser holds.
  const challenge = options.setCookie
    .map((line) => line.split(";")[0])
    .join("; ");
  const cookie = `${active.cookie}; ${challenge}`;
  const body = {
    response: {
      id: "credential",
      rawId: "credential",
      type: "public-key",
      response: { attestationObject: "AA", clientDataJSON: "AA" },
      clientExtensionResults: {},
    },
  };
  assertStale(
    await call(auth, "/passkey/verify-registration", {
      cookie,
      viewer: shown.user.id,
      body,
    }),
    "/passkey/verify-registration",
  );
  // The page's own account reaches the endpoint, which judges the
  // authenticator's answer itself.
  assertNotStale(
    await call(auth, "/passkey/verify-registration", {
      cookie,
      viewer: active.user.id,
      body,
    }),
    "/passkey/verify-registration as the active account",
  );
  const passkeys = await context.adapter.findMany({
    model: "passkey",
    where: [{ field: "userId", value: active.user.id }],
  });
  assert.equal(passkeys.length, 0);
});

test("every other write is refused the same way, before the second-factor and recent sign-in gates", async () => {
  const auth = makeAuth();
  const shown = await account(auth);
  const active = await account(auth);
  for (const path of GUARDED_WRITES)
    assertStale(
      await call(auth, path, { cookie: active.cookie, viewer: shown.user.id }),
      path,
    );

  // A session owing its code (a switch into a two-factor account) is told to
  // reload rather than to give the code, when the page shows another account.
  const owing = await account(auth, {
    twoFactorEnabled: true,
    mfaVerified: false,
  });
  assertStale(
    await call(auth, "/change-email", {
      cookie: owing.cookie,
      viewer: shown.user.id,
      body: { newEmail: "new@example.com" },
    }),
    "/change-email owing the code",
  );
  const asked = await call(auth, "/change-email", {
    cookie: owing.cookie,
    viewer: owing.user.id,
    body: { newEmail: "new@example.com" },
  });
  assert.equal(asked.status, 403);
  assert.equal(asked.body?.code, "MFA_REQUIRED");

  // An old session without a password, likewise, before "sign in again".
  const old = await account(auth, { minutesAgo: 60 * 24 });
  assertStale(
    await call(auth, "/two-factor/enable", {
      cookie: old.cookie,
      viewer: shown.user.id,
    }),
    "/two-factor/enable on an old session",
  );
  const again = await call(auth, "/two-factor/enable", {
    cookie: old.cookie,
    viewer: old.user.id,
  });
  assert.equal(again.status, 403);
  assert.equal(again.body?.code, "RECENT_SIGN_IN_REQUIRED");
});

test("no header, the page's own account, a read or no session is not checked", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const shown = await account(auth);
  const active = await account(auth);
  await session(auth, active.user.id);
  await session(auth, active.user.id);

  // A read naming another account is a read.
  const listed = await call(auth, "/list-sessions", {
    cookie: active.cookie,
    viewer: shown.user.id,
    method: "GET",
  });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  // No script, an old bundle, a form: no header, no check.
  const unnamed = await call(auth, "/revoke-other-sessions", {
    cookie: active.cookie,
  });
  assert.equal(unnamed.status, 200, JSON.stringify(unnamed.body));
  assert.equal(
    (await context.internalAdapter.listSessions(active.user.id)).length,
    1,
  );
  // The page's own account writes as before.
  await session(auth, active.user.id);
  const own = await call(auth, "/revoke-other-sessions", {
    cookie: active.cookie,
    viewer: active.user.id,
  });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(
    (await context.internalAdapter.listSessions(active.user.id)).length,
    1,
  );
  // Nobody signed in: the endpoint's own answer.
  const nobody = await call(auth, "/revoke-other-sessions", {
    viewer: shown.user.id,
  });
  assert.equal(nobody.status, 401);
  // The server's own calls come from routes that make the check themselves.
  await session(auth, active.user.id);
  const server = await auth.api.revokeOtherSessions({
    headers: new Headers({
      cookie: active.cookie,
      [VIEWER_HEADER]: shown.user.id,
    }),
  });
  assert.deepEqual(server, { status: true });
});

test("signing in or up, a provider's callback, the passkey sign-in and sign-out are never refused", async () => {
  const auth = makeAuth();
  const shown = await account(auth);
  const active = await account(auth);
  const browser = { cookie: active.cookie, viewer: shown.user.id };
  const password = "added-account-password-1";

  // Adding an account from a page rendered for another one.
  const signedUp = await call(auth, "/sign-up/email", {
    ...browser,
    body: { email: "added@example.com", password, name: "Added" },
  });
  assert.equal(signedUp.status, 200, JSON.stringify(signedUp.body));
  const signedIn = await call(auth, "/sign-in/email", {
    ...browser,
    body: { email: "added@example.com", password },
  });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  assert.ok(
    signedIn.setCookie.some((line) =>
      line.startsWith("better-auth.session_token="),
    ),
  );
  const social = await call(auth, "/sign-in/social", {
    ...browser,
    body: { provider: "google", callbackURL: "/" },
  });
  assert.equal(social.status, 200, JSON.stringify(social.body));
  // A provider answering with a form post comes back through its callback.
  assertNotStale(
    await call(auth, "/callback/google", {
      ...browser,
      body: { state: "x", code: "y" },
    }),
    "/callback/google",
  );
  // The passkey sign-in's verification judges the authenticator itself.
  assertNotStale(
    await call(auth, "/passkey/verify-authentication", {
      ...browser,
      body: { response: { id: "credential" } },
    }),
    "/passkey/verify-authentication",
  );
  // Every account in the browser.
  const out = await call(auth, "/sign-out", browser);
  assert.equal(out.status, 200, JSON.stringify(out.body));
});

test("the code step is never refused, whatever account the page names", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const shown = await account(auth);
  const target = await account(auth);
  // The target enrols in its own tab...
  const enabled = await call(auth, "/two-factor/enable", {
    cookie: target.cookie,
    viewer: target.user.id,
  });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  const totpURI = enabled.body?.totpURI as string;
  const enrolled = await call(auth, "/two-factor/verify-totp", {
    cookie: target.cookie,
    viewer: target.user.id,
    body: { code: await currentCode(totpURI) },
  });
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled.body));
  const user = (await context.internalAdapter.findUserById(target.user.id)) as {
    twoFactorEnabled?: boolean;
  } | null;
  assert.equal(user?.twoFactorEnabled, true);

  // ...and is switched into from a page still showing another account: its
  // session owes the code, which is asked for there.
  const owing = await session(auth, target.user.id, { mfaVerified: false });
  const wrong = await call(auth, "/two-factor/verify-backup-code", {
    cookie: owing,
    viewer: shown.user.id,
    body: { code: "not-a-code" },
  });
  assertNotStale(wrong, "/two-factor/verify-backup-code");
  const verified = await call(auth, "/two-factor/verify-totp", {
    cookie: owing,
    viewer: shown.user.id,
    body: { code: await currentCode(totpURI) },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
});

type Endpoint = {
  path?: string;
  options?: {
    method?: string | string[];
    metadata?: { SERVER_ONLY?: boolean };
  };
};

test("only the writes of signing in or changing accounts go unchecked", async () => {
  // Every write production's auth serves over HTTP is checked except these,
  // with every plugin config.ts installs. A new one (an upgrade, another
  // plugin, a sign-in added only there) is checked until it is added here on
  // purpose; a path renamed away fails here rather than leaving a dead name
  // in the list.
  const endpoints = Object.entries(productionAuth().api).map(
    ([name, endpoint]) => ({ name, ...(endpoint as Endpoint) }),
  );
  // Each member is an endpoint with its path, or one only the server can
  // call: anything else would be left out of the comparison below.
  assert.deepEqual(
    endpoints
      .filter(
        (endpoint) =>
          !endpoint.path && endpoint.options?.metadata?.SERVER_ONLY !== true,
      )
      .map((endpoint) => endpoint.name),
    [],
  );
  const served = endpoints
    .filter(
      (endpoint) =>
        endpoint.path &&
        [endpoint.options?.method ?? []]
          .flat()
          .some((method) => method !== "GET"),
    )
    .map((endpoint) => endpoint.path!);
  assert.deepEqual(served.filter((path) => !checksViewer(path)).sort(), [
    "/callback/:id",
    "/get-session",
    "/passkey/verify-authentication",
    "/request-password-reset",
    "/reset-password",
    "/send-verification-email",
    "/sign-in/email",
    "/sign-in/social",
    "/sign-out",
    "/sign-up/email",
    "/two-factor/send-otp",
    "/two-factor/verify-backup-code",
    "/two-factor/verify-otp",
    "/two-factor/verify-totp",
  ]);
  const all = new Set(endpoints.map((endpoint) => endpoint.path));
  for (const path of changingAccountPaths) assert.ok(all.has(path), path);
  // The reads checked as writes are production's, and are checked.
  for (const path of ceremonyStartPaths) {
    assert.ok(all.has(path), path);
    assert.equal(checksViewer(path), true, path);
  }
  for (const path of GUARDED_WRITES) {
    assert.ok(all.has(path), path);
    assert.equal(checksViewer(path), true, path);
  }
});

test("production installs the check before the assurance gates", async () => {
  const source = await readFile(
    "src/integrations/better-auth/config.ts",
    "utf8",
  );
  const plugins = source.slice(source.indexOf("plugins: ["));
  const check = plugins.indexOf("staleViewerPlugin()");
  assert.ok(check >= 0, "staleViewerPlugin() is not installed");
  assert.ok(check < plugins.indexOf("assurancePlugin("));
});
