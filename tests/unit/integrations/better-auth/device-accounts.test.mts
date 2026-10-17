import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { multiSession, testUtils, twoFactor } from "better-auth/plugins";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import {
  DEVICE_ACCOUNTS_FULL,
  MAX_DEVICE_ACCOUNTS,
  deviceAccountCookieCount,
} from "@/integrations/better-auth/cookies";
import {
  MULTI_SESSION_HTTP_PATHS,
  deviceAccounts,
  deviceCookieName,
} from "@/integrations/better-auth/device-accounts";

/**
 * Several accounts in one browser, through the installed Better Auth's own
 * endpoints: the multi-session plugin as production configures it, and the
 * device accounts plugin on top, over an in-memory store. Each "browser" is
 * a cookie jar that keeps what the answers set, so what a test reads is what
 * a browser would send next. The site's routes around the server-only
 * endpoints are tested in tests/unit/server/auth/device-accounts-routes.
 */

const ORIGIN = "http://localhost:3119";
const PASSWORD = "present-and-correct-1";

/**
 * A sign-in that ends in a redirect, as a provider's callback does: the
 * session is made and the browser sent on.
 */
function redirectingSignIn() {
  return {
    id: "test-redirecting-sign-in",
    endpoints: {
      redirectingSignIn: createAuthEndpoint(
        "/test/redirecting-sign-in",
        { method: "POST" },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserByEmail(
            (ctx.body as { email: string }).email,
          );
          const session = await ctx.context.internalAdapter.createSession(
            user!.user.id,
          );
          await setSessionCookie(ctx, { session, user: user!.user });
          throw ctx.redirect(`${ORIGIN}/en/auth/callback?next=%2Fen`);
        },
      ),
    },
  };
}

function makeAuth() {
  return betterAuth({
    baseURL: ORIGIN,
    basePath: "/api/auth",
    secret: "device-accounts-test-secret-0123456789",
    trustedOrigins: [ORIGIN],
    logger: { disabled: true },
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      twoFactor: [],
    }),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: false },
    disabledPaths: [...MULTI_SESSION_HTTP_PATHS],
    session: {
      cookieCache: { enabled: false },
      additionalFields: {
        mfaVerified: { type: "boolean", input: false, defaultValue: false },
        passkeyVerified: {
          type: "boolean",
          input: false,
          defaultValue: false,
        },
      },
    },
    plugins: [
      twoFactor({ issuer: "uloggd", allowPasswordless: true }),
      multiSession({ maximumSessions: MAX_DEVICE_ACCOUNTS }),
      deviceAccounts(),
      redirectingSignIn(),
      testUtils(),
    ],
  });
}
type Auth = ReturnType<typeof makeAuth>;

/** Every cookie a response set, applied to a request's Cookie header. */
function applyCookies(setCookies: string[], previous: string) {
  const jar = new Map(
    previous
      .split(/;\s*/)
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf("=")), pair] as const),
  );
  for (const line of setCookies) {
    const pair = line.split(";")[0];
    const name = pair.slice(0, pair.indexOf("="));
    // An empty value is an expiry; a signed value may itself end in "=".
    if (/max-age=0/i.test(line) || pair === `${name}=`) jar.delete(name);
    else jar.set(name, pair);
  }
  return [...jar.values()].join("; ");
}

const cookieNames = (jar: string) =>
  jar
    .split(/;\s*/)
    .filter(Boolean)
    .map((pair) => pair.slice(0, pair.indexOf("=")));

async function request(
  auth: Auth,
  path: string,
  jar: string,
  body?: Record<string, unknown>,
) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: body ? "POST" : "GET",
      headers: body
        ? { cookie: jar, origin: ORIGIN, "content-type": "application/json" }
        : { cookie: jar },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
    }),
  );
  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // "Not Found" from a disabled path.
  }
  return {
    status: response.status,
    location: response.headers.get("location"),
    setCookies: response.headers.getSetCookie(),
    body: parsed,
    jar: applyCookies(response.headers.getSetCookie(), jar),
  };
}

/** Every answer of the device accounts endpoints, for the token check. */
const answers: unknown[] = [];

async function settle<T>(
  call: Promise<{ headers: Headers | null; response: T }>,
  jar: string,
) {
  const { headers, response } = await call;
  answers.push(response);
  const setCookies = headers?.getSetCookie() ?? [];
  return { answer: response, setCookies, jar: applyCookies(setCookies, jar) };
}

const list = (auth: Auth, jar: string) =>
  settle(
    auth.api.listDeviceAccounts({
      headers: new Headers({ cookie: jar }),
      returnHeaders: true,
    }),
    jar,
  );
const switchTo = (auth: Auth, jar: string, handle: string) =>
  settle(
    auth.api.switchDeviceAccount({
      headers: new Headers({ cookie: jar }),
      body: { handle },
      returnHeaders: true,
    }),
    jar,
  );
const leave = (
  auth: Auth,
  jar: string,
  body: { handle?: string; then: "next" | "none" },
) =>
  settle(
    auth.api.leaveDeviceAccount({
      headers: new Headers({ cookie: jar }),
      body,
      returnHeaders: true,
    }),
    jar,
  );

async function currentCode(totpURI: string) {
  const secret = new TextDecoder().decode(
    base32.decode(new URL(totpURI).searchParams.get("secret")!),
  );
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

/** An account with a password, and two-factor turned on when asked. */
async function account(auth: Auth, { twoFactor = false } = {}) {
  const context = await auth.$context;
  const user = await context.test.saveUser(context.test.createUser({}));
  await context.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await context.password.hash(PASSWORD),
  });
  let totpURI = "";
  if (twoFactor) {
    // Turned on in a browser of its own, which plays no further part.
    const signed = await request(auth, "/sign-in/email", "", {
      email: user.email,
      password: PASSWORD,
    });
    const enabled = await request(auth, "/two-factor/enable", signed.jar, {
      password: PASSWORD,
    });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    totpURI = enabled.body?.totpURI as string;
    const verified = await request(
      auth,
      "/two-factor/verify-totp",
      enabled.jar,
      { code: await currentCode(totpURI) },
    );
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
  }
  return { user, totpURI };
}

async function signIn(auth: Auth, jar: string, email: string) {
  const signed = await request(auth, "/sign-in/email", jar, {
    email,
    password: PASSWORD,
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.body));
  return signed;
}

async function sessionOf(auth: Auth, jar: string) {
  return (await auth.api.getSession({
    headers: new Headers({ cookie: jar }),
  })) as {
    session: {
      id: string;
      token: string;
      createdAt: Date;
      mfaVerified?: boolean;
      passkeyVerified?: boolean;
    };
    user: { id: string };
  } | null;
}

async function sessionRows(auth: Auth) {
  const context = await auth.$context;
  return (await context.adapter.findMany({ model: "session" })) as {
    id: string;
    token: string;
    userId: string;
  }[];
}

const userIds = (accounts: { userId: string }[]) =>
  accounts.map((entry) => entry.userId);

test("the plugin's token-returning endpoints answer 404 over HTTP", async () => {
  const auth = makeAuth();
  const { user } = await account(auth);
  const { jar } = await signIn(auth, "", user.email);
  const { token } = (await sessionOf(auth, jar))!.session;
  const served = new Set(
    Object.values(auth.api).map(
      (endpoint) => (endpoint as { path?: string }).path,
    ),
  );
  for (const path of MULTI_SESSION_HTTP_PATHS) {
    // The list is the plugin's real set: a path renamed in an upgrade would
    // otherwise be served again without a sound.
    assert.ok(served.has(path), path);
    const read = path === "/multi-session/list-device-sessions";
    const answer = await request(
      auth,
      path,
      jar,
      read ? undefined : { sessionToken: token },
    );
    assert.equal(answer.status, 404, path);
  }
  // The server still has the plugin's reader, which the round trips below use.
  const devices = await auth.api.listDeviceSessions({
    headers: new Headers({ cookie: jar }),
  });
  assert.equal(devices.length, 1);
});

test("signing in to a second account keeps the first, and the plugin reads both back", async () => {
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth);
  let { jar } = await signIn(auth, "", a.user.email);
  ({ jar } = await signIn(auth, jar, b.user.email));
  assert.equal(deviceAccountCookieCount(jar), 2);

  const listed = await list(auth, jar);
  assert.deepEqual(userIds(listed.answer.accounts), [a.user.id, b.user.id]);
  const active = (await sessionOf(auth, jar))!;
  assert.equal(active.user.id, b.user.id);
  assert.equal(listed.answer.active, active.session.id);
  assert.deepEqual(
    listed.answer.accounts.map((entry) => entry.active),
    [false, true],
  );
  const plugin = await auth.api.listDeviceSessions({
    headers: new Headers({ cookie: listed.jar }),
  });
  assert.deepEqual(
    plugin.map((entry) => entry.user.id).sort(),
    [a.user.id, b.user.id].sort(),
  );
});

test("a session from before the plugin gets its cookie under the plugin's exact name", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const { user } = await account(auth);
  // test.login writes the session cookie alone, as every session made before
  // the plugin was installed has it.
  const login = await context.test.login({ userId: user.id });
  const jar = login.headers.get("cookie")!;
  assert.equal(deviceAccountCookieCount(jar), 0);
  assert.equal(
    (
      await auth.api.listDeviceSessions({
        headers: new Headers({ cookie: jar }),
      })
    ).length,
    0,
  );

  const listed = await list(auth, jar);
  const name = deviceCookieName(
    context.authCookies.sessionToken.name,
    login.token,
  );
  const written = listed.setCookies.find((line) => line.startsWith(`${name}=`));
  assert.ok(written, listed.setCookies.join("\n"));
  // The session's own life, and the attributes of the session cookie.
  assert.match(written, new RegExp(`Max-Age=${60 * 60 * 24 * 7}`));
  assert.match(written, /HttpOnly/);
  assert.match(written, /SameSite=Lax/);
  assert.match(written, /Path=\//);
  const plugin = await auth.api.listDeviceSessions({
    headers: new Headers({ cookie: listed.jar }),
  });
  assert.deepEqual(
    plugin.map((entry) => entry.user.id),
    [user.id],
  );

  // Adding an account straight away, without the list ever being read,
  // keeps it too: the sign-in writes the cookie of the account it replaces.
  const fresh = await context.test.login({ userId: user.id });
  const other = await account(auth);
  const added = await signIn(
    auth,
    fresh.headers.get("cookie")!,
    other.user.email,
  );
  assert.deepEqual(
    userIds((await list(auth, added.jar)).answer.accounts).sort(),
    [user.id, other.user.id].sort(),
  );
});

test("the device cookie is written again whenever the session's cookie is", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const { user } = await account(auth);
  const { jar } = await signIn(auth, "", user.email);
  const { token } = (await sessionOf(auth, jar))!.session;
  // Old enough for Better Auth to extend it (a day past updateAge).
  await context.adapter.update({
    model: "session",
    where: [{ field: "token", value: token }],
    update: { expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000) },
  });
  const refreshed = await request(auth, "/get-session", jar);
  assert.equal(refreshed.status, 200);
  const name = deviceCookieName(context.authCookies.sessionToken.name, token);
  assert.ok(
    refreshed.setCookies.some((line) =>
      line.startsWith(`${context.authCookies.sessionToken.name}=`),
    ),
    "the session was not extended",
  );
  const device = refreshed.setCookies.find((line) =>
    line.startsWith(`${name}=`),
  );
  assert.ok(device, refreshed.setCookies.join("\n"));
  assert.match(device, new RegExp(`Max-Age=${60 * 60 * 24 * 7}`));
});

test("a two-factor account added by password: the first stays while the code is owed, and after", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const a = await account(auth);
  const b = await account(auth, { twoFactor: true });
  // A from before the plugin: the sign-in owing its code is what replaces it.
  const login = await context.test.login({ userId: a.user.id });
  const challenged = await signIn(
    auth,
    login.headers.get("cookie")!,
    b.user.email,
  );
  assert.equal(challenged.body?.twoFactorRedirect, true);
  assert.equal(await sessionOf(auth, challenged.jar), null);
  const waiting = await list(auth, challenged.jar);
  assert.deepEqual(userIds(waiting.answer.accounts), [a.user.id]);
  assert.equal(waiting.answer.active, null);
  assert.equal(waiting.answer.pending, true);

  const coded = await request(auth, "/two-factor/verify-totp", waiting.jar, {
    code: await currentCode(b.totpURI),
  });
  assert.equal(coded.status, 200, JSON.stringify(coded.body));
  const after = await list(auth, coded.jar);
  assert.deepEqual(
    userIds(after.answer.accounts).sort(),
    [a.user.id, b.user.id].sort(),
  );
  assert.equal((await sessionOf(auth, coded.jar))!.user.id, b.user.id);
});

test("giving up the code keeps every other account, and the way back is a switch", async () => {
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth, { twoFactor: true });
  const { jar } = await signIn(auth, "", a.user.email);
  const challenged = await signIn(auth, jar, b.user.email);
  assert.equal(challenged.body?.twoFactorRedirect, true);

  const given = await leave(auth, challenged.jar, { then: "none" });
  assert.equal(given.answer.status, "nothing");
  assert.ok(
    !cookieNames(given.jar).some((name) => name.endsWith("two_factor")),
    "the pending sign-in survived",
  );
  const listed = await list(auth, given.jar);
  assert.deepEqual(userIds(listed.answer.accounts), [a.user.id]);
  const back = await switchTo(
    auth,
    listed.jar,
    listed.answer.accounts[0].handle,
  );
  assert.equal(back.answer.status, "switched");
  assert.equal((await sessionOf(auth, back.jar))!.user.id, a.user.id);
});

test("signing in to an account the browser already holds keeps one of it", async () => {
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth);
  let { jar } = await signIn(auth, "", a.user.email);
  const first = (await sessionOf(auth, jar))!.session;
  ({ jar } = await signIn(auth, jar, b.user.email));
  ({ jar } = await signIn(auth, jar, a.user.email));
  const listed = await list(auth, jar);
  assert.deepEqual(
    userIds(listed.answer.accounts).sort(),
    [a.user.id, b.user.id].sort(),
  );
  assert.equal(deviceAccountCookieCount(listed.jar), 2);
  // The older session of the same account is gone, not left behind.
  assert.ok(!(await sessionRows(auth)).some((row) => row.id === first.id));
});

test("a fifth account is refused, and the browser keeps the account it had", async () => {
  const auth = makeAuth();
  const accounts = [];
  for (let index = 0; index < MAX_DEVICE_ACCOUNTS + 1; index++)
    accounts.push(await account(auth));
  let jar = "";
  for (const { user } of accounts.slice(0, MAX_DEVICE_ACCOUNTS))
    ({ jar } = await signIn(auth, jar, user.email));
  const fourth = (await sessionOf(auth, jar))!;
  const fifth = accounts[MAX_DEVICE_ACCOUNTS].user;

  const refused = await request(auth, "/sign-in/email", jar, {
    email: fifth.email,
    password: PASSWORD,
  });
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
  assert.equal(refused.body?.code, DEVICE_ACCOUNTS_FULL);
  assert.ok(!JSON.stringify(refused.body).includes("token"));
  assert.ok(!(await sessionRows(auth)).some((row) => row.userId === fifth.id));
  const kept = (await sessionOf(auth, refused.jar))!;
  assert.equal(kept.session.id, fourth.session.id);
  assert.equal(deviceAccountCookieCount(refused.jar), MAX_DEVICE_ACCOUNTS);

  // A provider's callback is sent to the login page instead, in its language.
  const redirected = await request(
    auth,
    "/test/redirecting-sign-in",
    refused.jar,
    { email: fifth.email },
  );
  assert.equal(redirected.status, 302);
  assert.equal(
    redirected.location,
    `${ORIGIN}/en/login?error=${DEVICE_ACCOUNTS_FULL.toLowerCase()}`,
  );
  assert.ok(!(await sessionRows(auth)).some((row) => row.userId === fifth.id));
  assert.equal(
    (await sessionOf(auth, redirected.jar))!.session.id,
    fourth.session.id,
  );
});

test("a fifth account that owes its code is refused once the code is given", async () => {
  const auth = makeAuth();
  let jar = "";
  for (let index = 0; index < MAX_DEVICE_ACCOUNTS; index++)
    ({ jar } = await signIn(auth, jar, (await account(auth)).user.email));
  const fifth = await account(auth, { twoFactor: true });
  const challenged = await signIn(auth, jar, fifth.user.email);
  assert.equal(challenged.body?.twoFactorRedirect, true);
  const coded = await request(auth, "/two-factor/verify-totp", challenged.jar, {
    code: await currentCode(fifth.totpURI),
  });
  // The right code, and still no: the mfa page says why (DEVICE_ACCOUNTS_FULL).
  assert.equal(coded.status, 403, JSON.stringify(coded.body));
  assert.equal(coded.body?.code, DEVICE_ACCOUNTS_FULL);
  assert.equal(await sessionOf(auth, coded.jar), null);
  // The browser keeps the four it had, and nothing of the fifth.
  const listed = await list(auth, coded.jar);
  assert.equal(listed.answer.accounts.length, MAX_DEVICE_ACCOUNTS);
  assert.ok(
    !listed.answer.accounts.some((entry) => entry.userId === fifth.user.id),
  );
});

test("a cookie whose session is gone does not hold a place", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const accounts = [];
  for (let index = 0; index < MAX_DEVICE_ACCOUNTS + 1; index++)
    accounts.push(await account(auth));
  let jar = "";
  for (const { user } of accounts.slice(0, MAX_DEVICE_ACCOUNTS))
    ({ jar } = await signIn(auth, jar, user.email));
  // Revoked from another device: the browser still sends its cookie.
  const [first] = await context.internalAdapter.listSessions(
    accounts[0].user.id,
  );
  await context.internalAdapter.deleteSession(first.token);

  const fifth = accounts[MAX_DEVICE_ACCOUNTS].user;
  const added = await signIn(auth, jar, fifth.email);
  // At the sign-in itself, before anything reads the list: the dead cookie
  // expired and the new account's written in its place.
  const deadName = deviceCookieName(
    context.authCookies.sessionToken.name,
    first.token,
  );
  assert.ok(!cookieNames(added.jar).includes(deadName));
  assert.ok(
    cookieNames(added.jar).includes(
      deviceCookieName(
        context.authCookies.sessionToken.name,
        (await sessionOf(auth, added.jar))!.session.token,
      ),
    ),
  );
  const listed = await list(auth, added.jar);
  assert.deepEqual(
    userIds(listed.answer.accounts).sort(),
    accounts
      .slice(1)
      .map(({ user }) => user.id)
      .sort(),
  );
  assert.equal(deviceAccountCookieCount(listed.jar), MAX_DEVICE_ACCOUNTS);
});

test("switching asks the account's second factor again and never makes the session recent", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const a = await account(auth);
  const b = await account(auth, { twoFactor: true });
  // B signs in with its code and trusts this browser.
  const challenged = await signIn(auth, "", b.user.email);
  const coded = await request(auth, "/two-factor/verify-totp", challenged.jar, {
    code: await currentCode(b.totpURI),
    trustDevice: true,
  });
  assert.equal(coded.status, 200, JSON.stringify(coded.body));
  assert.ok(
    cookieNames(coded.jar).some((name) => name.endsWith("trust_device")),
  );
  const proved = (await sessionOf(auth, coded.jar))!.session;
  // Signed in an hour ago, code and passkey both proved.
  const signedInAt = new Date(Date.now() - 60 * 60 * 1000);
  await context.adapter.update({
    model: "session",
    where: [{ field: "token", value: proved.token }],
    update: { mfaVerified: true, passkeyVerified: true, createdAt: signedInAt },
  });
  const { jar } = await signIn(auth, coded.jar, a.user.email);

  const listed = await list(auth, jar);
  const entry = listed.answer.accounts.find((one) => one.userId === b.user.id)!;
  assert.equal(entry.secondFactor, true);
  const switched = await switchTo(auth, listed.jar, entry.handle);
  assert.equal(switched.answer.status, "switched");
  assert.deepEqual(
    switched.answer.status === "switched" && switched.answer.account,
    {
      handle: proved.id,
      userId: b.user.id,
      secondFactorOwed: true,
    },
  );
  const now = (await sessionOf(auth, switched.jar))!.session;
  assert.equal(now.id, proved.id, "a switch made a new session");
  assert.equal(now.mfaVerified, false);
  assert.equal(now.passkeyVerified, false);
  assert.equal(new Date(now.createdAt).getTime(), signedInAt.getTime());
  // The trusted-device cookie is still there, and changed nothing.
  assert.ok(
    cookieNames(switched.jar).some((name) => name.endsWith("trust_device")),
  );

  // The code answers on the same session, as on any session owing it.
  const answered = await request(
    auth,
    "/two-factor/verify-totp",
    switched.jar,
    {
      code: await currentCode(b.totpURI),
    },
  );
  assert.equal(answered.status, 200, JSON.stringify(answered.body));
  assert.equal((await sessionOf(auth, answered.jar))!.session.id, proved.id);

  // An account without two-factor switches straight in.
  const toA = listed.answer.accounts.find((one) => one.userId === a.user.id)!;
  const direct = await switchTo(auth, answered.jar, toA.handle);
  assert.equal(direct.answer.status, "switched");
  assert.equal(
    direct.answer.status === "switched" &&
      direct.answer.account.secondFactorOwed,
    false,
  );
});

test("a handle from another browser names nothing here", async () => {
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth);
  const c = await account(auth);
  let { jar: mine } = await signIn(auth, "", a.user.email);
  ({ jar: mine } = await signIn(auth, mine, b.user.email));
  const { jar: theirs } = await signIn(auth, "", c.user.email);
  const theirHandle = (await list(auth, theirs)).answer.accounts[0].handle;
  const myHandles = (await list(auth, mine)).answer.accounts.map(
    (entry) => entry.handle,
  );

  const refused = await switchTo(auth, mine, theirHandle);
  assert.equal(refused.answer.status, "unknown_account");
  assert.equal((await sessionOf(auth, refused.jar))!.user.id, b.user.id);
  for (const handle of myHandles) {
    const across = await switchTo(auth, theirs, handle);
    assert.equal(across.answer.status, "unknown_account");
    const gone = await leave(auth, theirs, { handle, then: "none" });
    assert.equal(gone.answer.status, "unknown_account");
  }
  // Nothing of the other browser's was touched.
  assert.equal((await list(auth, mine)).answer.accounts.length, 2);
});

test("leaving signs one account out and touches no other", async () => {
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth, { twoFactor: true });
  const c = await account(auth);
  let { jar } = await signIn(auth, "", a.user.email);
  const challenged = await signIn(auth, jar, b.user.email);
  ({ jar } = await request(auth, "/two-factor/verify-totp", challenged.jar, {
    code: await currentCode(b.totpURI),
  }));
  ({ jar } = await signIn(auth, jar, c.user.email));
  const handles = Object.fromEntries(
    (await list(auth, jar)).answer.accounts.map((entry) => [
      entry.userId,
      entry.handle,
    ]),
  );

  // Not the active one: only it goes.
  const away = await leave(auth, jar, {
    handle: handles[a.user.id],
    then: "next",
  });
  assert.equal(away.answer.status, "left");
  assert.equal((await sessionOf(auth, away.jar))!.user.id, c.user.id);
  assert.ok(
    !(await sessionRows(auth)).some((row) => row.id === handles[a.user.id]),
  );
  assert.deepEqual(
    userIds((await list(auth, away.jar)).answer.accounts).sort(),
    [b.user.id, c.user.id].sort(),
  );

  // The active one, moving to the next: which owes its code.
  const next = await leave(auth, away.jar, { then: "next" });
  assert.equal(next.answer.status, "left");
  assert.deepEqual(next.answer.status === "left" && next.answer.active, {
    handle: handles[b.user.id],
    userId: b.user.id,
    secondFactorOwed: true,
  });
  assert.equal((await sessionOf(auth, next.jar))!.session.mfaVerified, false);

  // And to none.
  const none = await leave(auth, next.jar, { then: "none" });
  assert.equal(none.answer.status, "left");
  assert.equal(none.answer.active, null);
  assert.equal(await sessionOf(auth, none.jar), null);
  assert.equal(deviceAccountCookieCount(none.jar), 0);
  assert.equal((await list(auth, none.jar)).answer.accounts.length, 0);
});

test("an account deleted under its own cookie leaves for the next one", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  const a = await account(auth);
  const b = await account(auth);
  let { jar } = await signIn(auth, "", a.user.email);
  ({ jar } = await signIn(auth, jar, b.user.email));
  // As the account route does: the account is gone before the cookies are.
  await context.adapter.deleteMany({
    model: "session",
    where: [{ field: "userId", value: b.user.id }],
  });
  await context.internalAdapter.deleteUser(b.user.id);
  const left = await leave(auth, jar, { then: "next" });
  assert.equal(left.answer.status, "left");
  assert.equal(
    left.answer.status === "left" && left.answer.active?.userId,
    a.user.id,
  );
  assert.equal((await sessionOf(auth, left.jar))!.user.id, a.user.id);
  assert.equal(deviceAccountCookieCount(left.jar), 1);
});

test("/sign-out signs every account in the browser out", async () => {
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth);
  let { jar } = await signIn(auth, "", a.user.email);
  ({ jar } = await signIn(auth, jar, b.user.email));
  const out = await request(auth, "/sign-out", jar, {});
  assert.equal(out.status, 200);
  assert.equal(deviceAccountCookieCount(out.jar), 0);
  assert.equal(await sessionOf(auth, out.jar), null);
  const rows = await sessionRows(auth);
  for (const id of [a.user.id, b.user.id])
    assert.ok(
      !rows.some((row) => row.userId === id),
      "a device account's session outlived the sign-out",
    );
});

test("no answer of the device accounts endpoints carries a session token", async () => {
  // Runs last: every answer the tests above received is in `answers`, and
  // every session they made is in its auth's store. One more browser here
  // checks the tokens of the store it can see.
  const auth = makeAuth();
  const a = await account(auth);
  const b = await account(auth);
  let { jar } = await signIn(auth, "", a.user.email);
  ({ jar } = await signIn(auth, jar, b.user.email));
  const listed = await list(auth, jar);
  await switchTo(auth, listed.jar, listed.answer.accounts[0].handle);
  await leave(auth, listed.jar, { then: "next" });
  const tokens = (await sessionRows(auth)).map((row) => row.token);
  const signed = jar
    .split(/;\s*/)
    .map((pair) => decodeURIComponent(pair.slice(pair.indexOf("=") + 1)))
    .map((value) => value.slice(0, value.lastIndexOf(".")));
  assert.ok(answers.length > 20);
  for (const answer of answers) {
    const text = JSON.stringify(answer);
    assert.doesNotMatch(text, /"token"/);
    for (const token of [...tokens, ...signed])
      if (token.length >= 20)
        assert.ok(!text.includes(token), "an answer held a token");
  }
});

test("the production configuration installs the plugins in this order, with no client plugin", async () => {
  const source = await readFile(
    "src/integrations/better-auth/config.ts",
    "utf8",
  );
  const plugins = source.slice(source.indexOf("plugins: ["));
  const at = (needle: string) => {
    const index = plugins.indexOf(needle);
    assert.ok(index >= 0, needle);
    return index;
  };
  assert.ok(at("twoFactor(") < at("multiSession("));
  assert.ok(at("multiSession(") < at("deviceAccounts()"));
  assert.ok(at("deviceAccounts()") < at("nextCookies()"));
  assert.match(
    plugins,
    /multiSession\(\{ maximumSessions: MAX_DEVICE_ACCOUNTS \}\)/,
  );
  assert.equal(MAX_DEVICE_ACCOUNTS, 4);
  assert.match(source, /disabledPaths: \[\.\.\.MULTI_SESSION_HTTP_PATHS\]/);
  assert.deepEqual([...MULTI_SESSION_HTTP_PATHS].sort(), [
    "/multi-session/list-device-sessions",
    "/multi-session/revoke",
    "/multi-session/set-active",
  ]);
  const client = await readFile(
    "src/integrations/better-auth/client.ts",
    "utf8",
  );
  assert.doesNotMatch(client, /multiSession/);
});
