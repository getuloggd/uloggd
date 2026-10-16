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
  owedCodePaths,
  recentSignInPaths,
} from "@/integrations/better-auth/config";
import type * as schema from "@/server/db/schema/auth";
import { RECENT_SIGN_IN_MINUTES } from "@/server/api/presence-rules";
import { needsRecentSignIn } from "@/features/settings/components/presence-proof";

/**
 * The assurance plugin's recent sign-in gate, through Better Auth's own
 * handler.
 *
 * For an account without a password, a session that started in the last
 * RECENT_SIGN_IN_MINUTES is the proof that its owner is here before clearing
 * data or deleting the account. That only holds if an old session cannot make
 * itself new, or give itself a code: these requests are the real endpoints of
 * the installed Better Auth, configured as production configures them
 * (passwordless two-factor, passkeys), over an in-memory store, so a refusal
 * here is the refusal a browser gets. What the database then does with an
 * account is tested in tests/db.
 */

const ORIGIN = "http://localhost:3117";

// The plugin's after hooks write assurance flags through Drizzle; here they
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
    secret: "session-assurance-test-secret-0123456789",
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
    rateLimit: { enabled: false },
    session: {
      cookieCache: { enabled: false },
      additionalFields: {
        mfaVerified: { type: "boolean", input: false, defaultValue: false },
      },
    },
    plugins: [
      passkey({ rpName: "uloggd", rpID: "localhost", origin: ORIGIN }),
      twoFactor({ issuer: "uloggd", allowPasswordless: true }),
      assurancePlugin(database),
      testUtils(),
    ],
  });
}
type Auth = ReturnType<typeof makeAuth>;

/** A signed-in account whose session started `minutesAgo` minutes ago. */
async function signedIn(
  auth: Auth,
  {
    minutesAgo,
    password,
    twoFactorEnabled = false,
  }: { minutesAgo: number; password?: string; twoFactorEnabled?: boolean },
) {
  const context = await auth.$context;
  const user = await context.test.saveUser(
    context.test.createUser({ twoFactorEnabled }),
  );
  if (password)
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await context.password.hash(password),
    });
  return { user, cookie: await session(auth, user.id, minutesAgo) };
}

/** A new session for the account, dated `minutesAgo` minutes ago. */
async function session(auth: Auth, userId: string, minutesAgo: number) {
  const context = await auth.$context;
  const login = await context.test.login({
    userId,
    session: { mfaVerified: true },
  });
  await context.adapter.update({
    model: "session",
    where: [{ field: "token", value: login.token }],
    update: { createdAt: new Date(Date.now() - minutesAgo * 60_000) },
  });
  return login.headers.get("cookie")!;
}

async function call(
  auth: Auth,
  path: string,
  cookie: string,
  body: Record<string, unknown> = {},
) {
  const read = path === "/passkey/generate-register-options";
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: read ? "GET" : "POST",
      headers: read
        ? { cookie }
        : { cookie, origin: ORIGIN, "content-type": "application/json" },
      body: read ? undefined : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null,
  };
}

async function currentCode(totpURI: string) {
  const secret = new TextDecoder().decode(
    base32.decode(new URL(totpURI).searchParams.get("secret")!),
  );
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

const STALE = RECENT_SIGN_IN_MINUTES + 1;
const FRESH = 1;

test("every path the gate names is an endpoint of the installed Better Auth", () => {
  // A path renamed in an upgrade would otherwise leave its endpoint ungated
  // without a sound.
  const served = new Set(
    Object.values(makeAuth().api).map(
      (endpoint) => (endpoint as { path?: string }).path,
    ),
  );
  for (const path of recentSignInPaths) assert.ok(served.has(path), path);
});

test("an old session without a password cannot mint a session, a second factor or a passkey", async () => {
  const auth = makeAuth();
  const context = await auth.$context;
  // Two-factor on, so disabling it and making recovery codes are both real.
  const { user, cookie } = await signedIn(auth, {
    minutesAgo: STALE,
    twoFactorEnabled: true,
  });
  for (const path of recentSignInPaths) {
    if (path === "/two-factor/verify-totp") continue; // Below: only enrolment.
    // An empty body: the gate answers before the endpoint reads any of it.
    const answer = await call(auth, path, cookie);
    assert.equal(answer.status, 403, `${path}: ${JSON.stringify(answer.body)}`);
    assert.equal(answer.body?.code, "RECENT_SIGN_IN_REQUIRED", path);
  }
  // Refused before the endpoint ran: two-factor is still on, and the old
  // session was not swapped for a new one.
  const after = (await context.internalAdapter.findUserById(user.id)) as {
    twoFactorEnabled?: boolean;
  } | null;
  assert.equal(after?.twoFactorEnabled, true);
  assert.equal((await context.internalAdapter.listSessions(user.id)).length, 1);

  // Finishing an enrolment rotates to a session dated now, so it is refused
  // too, but only while enrolling (the code is checked after the gate).
  const enrolling = await signedIn(auth, { minutesAgo: STALE });
  const finish = await call(auth, "/two-factor/verify-totp", enrolling.cookie, {
    code: "000000",
  });
  assert.equal(finish.status, 403);
  assert.equal(finish.body?.code, "RECENT_SIGN_IN_REQUIRED");
});

test("a fresh session without a password still enrols, and an old one still answers with a code", async () => {
  const auth = makeAuth();
  const { user, cookie } = await signedIn(auth, { minutesAgo: FRESH });
  assert.equal(
    (await call(auth, "/passkey/generate-register-options", cookie)).status,
    200,
  );
  const enabled = await call(auth, "/two-factor/enable", cookie);
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  const totpURI = enabled.body?.totpURI as string;
  assert.match(totpURI, /^otpauth:\/\//);
  const verified = await call(auth, "/two-factor/verify-totp", cookie, {
    code: await currentCode(totpURI),
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));

  // With two-factor on, a code is how an old session proves its owner is
  // here (the presence check sends it here), so that keeps working...
  const old = await session(auth, user.id, STALE);
  const proved = await call(auth, "/two-factor/verify-totp", old, {
    code: await currentCode(totpURI),
  });
  assert.equal(proved.status, 200, JSON.stringify(proved.body));
  // ...while the secret and new recovery codes stay out of its reach.
  for (const path of [
    "/two-factor/get-totp-uri",
    "/two-factor/generate-backup-codes",
  ]) {
    const answer = await call(auth, path, old);
    assert.equal(answer.status, 403, path);
    assert.equal(answer.body?.code, "RECENT_SIGN_IN_REQUIRED", path);
  }
});

test("an account with a password keeps the endpoints' own rules, however old the session", async () => {
  const auth = makeAuth();
  const password = "present-and-correct-1";
  const { cookie } = await signedIn(auth, { minutesAgo: STALE, password });
  // Two-factor asks for the password, as it did before the gate...
  const asked = await call(auth, "/two-factor/enable", cookie);
  assert.equal(asked.status, 400);
  assert.equal(asked.body?.code, "INVALID_PASSWORD");
  const enabled = await call(auth, "/two-factor/enable", cookie, { password });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  // ...and a passkey answers within Better Auth's own day of freshness.
  assert.equal(
    (await call(auth, "/passkey/generate-register-options", cookie)).status,
    200,
  );
});

test("the settings page reads every refusal that asks for a new sign-in", async () => {
  // The two sides of one contract: the code this handler sends is the code
  // the security cards look for (the client's `error` is this body plus its
  // status), so a rename on either side fails here rather than in a browser.
  const auth = makeAuth();
  const passwordless = await signedIn(auth, { minutesAgo: STALE });
  const gated = await call(auth, "/two-factor/enable", passwordless.cookie);
  assert.equal(gated.status, 403);
  assert.equal(needsRecentSignIn(gated.body), true);

  // Better Auth's own day of freshness for a passkey, on an account with a
  // password, asks the same thing.
  const withPassword = await signedIn(auth, {
    minutesAgo: 2 * 24 * 60,
    password: "present-and-correct-1",
  });
  const stale = await call(
    auth,
    "/passkey/generate-register-options",
    withPassword.cookie,
  );
  assert.equal(stale.status, 403, JSON.stringify(stale.body));
  assert.equal(stale.body?.code, "SESSION_NOT_FRESH");
  assert.equal(needsRecentSignIn(stale.body), true);

  // A missing second factor is a different question, with its own answer.
  assert.equal(needsRecentSignIn({ code: "MFA_REQUIRED" }), false);
});

test("the authenticator secret needs the second factor first, like any credential", async () => {
  // An OAuth sign-in on an account with two-factor on starts as a session
  // still owing its code. Better Auth hands an account with no password its
  // secret without asking for anything, which would be that code.
  const auth = makeAuth();
  const context = await auth.$context;
  const { user } = await signedIn(auth, {
    minutesAgo: FRESH,
    twoFactorEnabled: true,
  });
  const pending = await context.test.login({
    userId: user.id,
    session: { mfaVerified: false },
  });
  const answer = await call(
    auth,
    "/two-factor/get-totp-uri",
    pending.headers.get("cookie")!,
  );
  assert.equal(answer.status, 403);
  assert.equal(answer.body?.code, "MFA_REQUIRED");
});

test("a session owing its code reads and changes nothing of the account over HTTP", async () => {
  // A switch into a two-factor account ("Mudar de conta") leaves its session
  // owing the code every time, in a browser somebody else may be using.
  // Better Auth would still hand it the email, the other sessions, the linked
  // providers and their tokens, and let it rename the account.
  const auth = makeAuth();
  const context = await auth.$context;
  const pendingFor = async (userId: string) =>
    (
      await context.test.login({ userId, session: { mfaVerified: false } })
    ).headers.get("cookie")!;
  const { user } = await signedIn(auth, {
    minutesAgo: FRESH,
    twoFactorEnabled: true,
  });
  const owing = await pendingFor(user.id);
  const verified = await session(auth, user.id, FRESH);
  // No second factor to give: nothing is owed, whatever the flag says.
  const plain = await pendingFor(
    (await signedIn(auth, { minutesAgo: FRESH })).user.id,
  );

  const ask = async (
    path: string,
    cookie: string,
    body?: Record<string, unknown>,
  ) => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: body ? "POST" : "GET",
        headers: body
          ? { cookie, origin: ORIGIN, "content-type": "application/json" }
          : { cookie },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      text,
      body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null,
    };
  };

  for (const [path, body] of [
    ["/get-session", undefined],
    ["/list-sessions", undefined],
    ["/list-accounts", undefined],
    ["/passkey/list-user-passkeys", undefined],
    ["/get-access-token", { providerId: "google" }],
    ["/update-user", { name: "Not the owner" }],
    ["/verify-password", { password: "a-guess-1234" }],
  ] as const) {
    const answer = await ask(path, owing, body);
    assert.equal(answer.status, 403, `${path}: ${answer.text}`);
    assert.equal(answer.body?.code, "MFA_REQUIRED", path);
    assert.equal(answer.text.includes(user.email), false, path);
  }
  const after = await context.internalAdapter.findUserById(user.id);
  assert.equal(after?.name, user.name);

  // The server still reads the session through auth.api, which is how the
  // proxy and the code step learn that it owes its code.
  const read = await auth.api.getSession({
    headers: new Headers({ cookie: owing }),
  });
  assert.equal(read?.user.id, user.id);
  assert.equal(
    (read?.session as { mfaVerified?: boolean } | undefined)?.mfaVerified,
    false,
  );

  // Once the code is given, and for an account without two-factor, as before.
  const own = await ask("/get-session", verified);
  assert.equal(own.status, 200, own.text);
  assert.equal((own.body?.user as { id?: string } | undefined)?.id, user.id);
  assert.equal((await ask("/list-sessions", verified)).status, 200);
  assert.equal((await ask("/get-session", plain)).status, 200);
  assert.equal((await ask("/list-sessions", plain)).status, 200);
});

test("every path the owed-code gate names is an endpoint of the installed Better Auth", () => {
  const served = new Set(
    Object.values(makeAuth().api).map(
      (endpoint) => (endpoint as { path?: string }).path,
    ),
  );
  for (const path of owedCodePaths) assert.ok(served.has(path), path);
});

test("the production configuration runs the gate after two-factor, without a password for it", async () => {
  const source = await readFile(
    "src/integrations/better-auth/config.ts",
    "utf8",
  );
  const plugins = source.slice(source.indexOf("plugins: ["));
  assert.match(plugins, /twoFactor\(\{[^}]*allowPasswordless: true/);
  assert.ok(
    plugins.indexOf("twoFactor(") <
      plugins.indexOf("assurancePlugin(database)"),
  );
});
