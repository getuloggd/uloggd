import assert from "node:assert/strict";
import test from "node:test";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils, twoFactor } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import { PgDialect } from "drizzle-orm/pg-core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { assurancePlugin } from "@/integrations/better-auth/config";
import * as schema from "@/server/db/schema/auth";

/**
 * Which sessions count as signed in with a passkey (arcade.md 10.2), through
 * Better Auth's own endpoints.
 *
 * The passkey here is a software authenticator: a P-256 key whose public
 * half is stored as the plugin stores a registered passkey, and which signs
 * the challenge the server hands out, so /passkey/verify-authentication runs
 * its real verification. The assurance plugin writes its flags through
 * Drizzle; the stand-in below applies those writes to the same in-memory
 * store Better Auth reads, so `getSession` answers what the database would.
 */

const ORIGIN = "http://localhost:3118";
const RP_ID = "localhost";

type Auth = ReturnType<typeof makeAuth>;

const dialect = new PgDialect();
const FIELDS: Record<string, string> = {
  id: "id",
  user_id: "userId",
};

/** The part of Better Auth's context the stand-in writes through. */
type Store = {
  adapter: {
    updateMany(query: {
      model: string;
      where: { field: string; value: string }[];
      update: Record<string, unknown>;
    }): Promise<unknown>;
  };
};

/** Drizzle's update chain, applied to the auth's own store. */
function storeDatabase(store: () => Promise<Store>) {
  const apply = async (
    table: unknown,
    values: Record<string, unknown>,
    where: Parameters<PgDialect["sqlToQuery"]>[0],
  ) => {
    // Only the session flags matter here; the user's legacy flags and the
    // trusted-device cleanup have no column in this store.
    if (table !== schema.session) return;
    const query = dialect.sqlToQuery(where);
    const conditions = [...query.sql.matchAll(/"(\w+)" = \$(\d+)/g)].map(
      ([, column, index]) => ({
        field: FIELDS[column],
        value: query.params[Number(index) - 1] as string,
      }),
    );
    assert.ok(conditions.every((condition) => condition.field));
    await (
      await store()
    ).adapter.updateMany({
      model: "session",
      where: conditions,
      update: values,
    });
  };
  const database = {
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (where: Parameters<PgDialect["sqlToQuery"]>[0]) =>
          apply(table, values, where),
      }),
    }),
    delete: () => ({ where: async () => undefined }),
    transaction: async (run: (transaction: unknown) => Promise<unknown>) =>
      run(database),
  };
  return database as unknown as NodePgDatabase<typeof schema>;
}

function makeAuth() {
  // The plugin is built before the auth whose store it writes to.
  const late: { store?: Promise<Store> } = {};
  const instance = betterAuth({
    baseURL: ORIGIN,
    basePath: "/api/auth",
    secret: "passkey-sessions-test-secret-0123456789",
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
        passkeyVerified: {
          type: "boolean",
          input: false,
          defaultValue: false,
        },
      },
    },
    plugins: [
      passkey({ rpName: "uloggd", rpID: RP_ID, origin: ORIGIN }),
      twoFactor({ issuer: "uloggd", allowPasswordless: true }),
      assurancePlugin(storeDatabase(() => late.store!)),
      testUtils(),
    ],
  });
  late.store = instance.$context as unknown as Promise<Store>;
  return instance;
}

/** Every cookie a response set, as a request's Cookie header. */
function cookiesOf(response: Response, previous = "") {
  const jar = new Map(
    previous
      .split(/;\s*/)
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf("=")), pair] as const),
  );
  for (const line of response.headers.getSetCookie()) {
    const pair = line.split(";")[0];
    const name = pair.slice(0, pair.indexOf("="));
    if (/max-age=0/i.test(line) || pair.endsWith("=")) jar.delete(name);
    else jar.set(name, pair);
  }
  return [...jar.values()].join("; ");
}

async function request(
  auth: Auth,
  path: string,
  cookie: string,
  body?: Record<string, unknown>,
) {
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
    body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null,
    cookie: cookiesOf(response, cookie),
  };
}

const base64url = (bytes: Buffer) => bytes.toString("base64url");

/** A registered passkey: the stored row, and the key that answers for it. */
async function registerPasskey(auth: Auth, userId: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const jwk = publicKey.export({ format: "jwk" });
  const x = Buffer.from(jwk.x!, "base64url");
  const y = Buffer.from(jwk.y!, "base64url");
  // The COSE_Key of an ES256 credential: {1: 2, 3: -7, -1: 1, -2: x, -3: y}.
  const cose = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);
  const credentialID = base64url(randomBytes(16));
  const context = await auth.$context;
  await context.adapter.create({
    model: "passkey",
    data: {
      name: "test key",
      publicKey: cose.toString("base64"),
      userId,
      credentialID,
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
      transports: "internal",
      createdAt: new Date(),
      aaguid: "",
    },
  });
  return { credentialID, privateKey };
}

/** Signs in with the passkey, as a browser would, from `cookie`'s state. */
async function passkeySignIn(
  auth: Auth,
  key: { credentialID: string; privateKey: KeyObject },
  cookie = "",
) {
  const options = await request(
    auth,
    "/passkey/generate-authenticate-options",
    cookie,
  );
  assert.equal(options.status, 200, JSON.stringify(options.body));
  const clientData = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge: options.body?.challenge,
      origin: ORIGIN,
      crossOrigin: false,
    }),
  );
  const authenticatorData = Buffer.concat([
    createHash("sha256").update(RP_ID).digest(),
    Buffer.from([0x05]), // user present and verified
    Buffer.from([0, 0, 0, 0]),
  ]);
  const signature = sign(
    "sha256",
    Buffer.concat([
      authenticatorData,
      createHash("sha256").update(clientData).digest(),
    ]),
    key.privateKey,
  );
  return request(auth, "/passkey/verify-authentication", options.cookie, {
    response: {
      id: key.credentialID,
      rawId: key.credentialID,
      type: "public-key",
      response: {
        clientDataJSON: base64url(clientData),
        authenticatorData: base64url(authenticatorData),
        signature: base64url(signature),
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    },
  });
}

async function sessionOf(auth: Auth, cookie: string) {
  const current = (await auth.api.getSession({
    headers: new Headers({ cookie }),
  })) as {
    session: { id: string; mfaVerified?: boolean; passkeyVerified?: boolean };
  } | null;
  assert.ok(current, "no session for the cookie");
  return current.session;
}

async function account(auth: Auth, password?: string) {
  const context = await auth.$context;
  const user = await context.test.saveUser(context.test.createUser({}));
  if (password)
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await context.password.hash(password),
    });
  return user;
}

async function currentCode(totpURI: string) {
  const secret = new TextDecoder().decode(
    base32.decode(new URL(totpURI).searchParams.get("secret")!),
  );
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

/** Turns two-factor on from a fresh session; answers its authenticator URI. */
async function enrolTotp(auth: Auth, cookie: string, password?: string) {
  const enabled = await request(
    auth,
    "/two-factor/enable",
    cookie,
    password ? { password } : {},
  );
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  const totpURI = enabled.body?.totpURI as string;
  const verified = await request(
    auth,
    "/two-factor/verify-totp",
    enabled.cookie,
    {
      code: await currentCode(totpURI),
    },
  );
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  return { totpURI, cookie: verified.cookie };
}

test("a passkey sign-in marks the session it creates, and only that one", async () => {
  const auth = makeAuth();
  const user = await account(auth);
  const key = await registerPasskey(auth, user.id);
  const context = await auth.$context;
  const open = await context.test.login({ userId: user.id });
  const openCookie = open.headers.get("cookie")!;

  // Signing in again while another session is open: a new session is made,
  // marked, and the open one is not upgraded.
  const signedIn = await passkeySignIn(auth, key, openCookie);
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const fresh = await sessionOf(auth, signedIn.cookie);
  assert.equal(fresh.passkeyVerified, true);
  assert.notEqual(fresh.id, open.session.id);
  assert.equal((await sessionOf(auth, openCookie)).passkeyVerified, false);

  // A failed ceremony marks nothing: a signature over another challenge.
  const before = (await context.internalAdapter.listSessions(user.id)).length;
  const forged = await passkeySignIn(auth, {
    credentialID: key.credentialID,
    privateKey: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey,
  });
  assert.notEqual(forged.status, 200);
  assert.equal(
    (await context.internalAdapter.listSessions(user.id)).length,
    before,
  );
});

test("a two-factor account keeps the mark through its code, and a password with a code never gets it", async () => {
  const auth = makeAuth();
  const password = "present-and-correct-1";
  const user = await account(auth, password);
  const context = await auth.$context;
  const enrolling = await context.test.login({ userId: user.id });
  const { totpURI } = await enrolTotp(
    auth,
    enrolling.headers.get("cookie")!,
    password,
  );
  const key = await registerPasskey(auth, user.id);

  // Passkey first: the session is marked but still owes the code.
  const signedIn = await passkeySignIn(auth, key);
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const pending = await sessionOf(auth, signedIn.cookie);
  assert.equal(pending.passkeyVerified, true);
  assert.equal(pending.mfaVerified, false);

  // The code answers on the same session, which keeps the mark.
  const proved = await request(
    auth,
    "/two-factor/verify-totp",
    signedIn.cookie,
    {
      code: await currentCode(totpURI),
    },
  );
  assert.equal(proved.status, 200, JSON.stringify(proved.body));
  const after = await sessionOf(auth, proved.cookie);
  assert.equal(after.id, pending.id);
  assert.equal(after.mfaVerified, true);
  assert.equal(after.passkeyVerified, true);

  // Password, then the code: a session the two-factor plugin creates,
  // second factor and all, but not a passkey sign-in.
  const challenged = await request(auth, "/sign-in/email", "", {
    email: user.email,
    password,
  });
  assert.equal(challenged.status, 200, JSON.stringify(challenged.body));
  assert.equal(challenged.body?.twoFactorRedirect, true);
  const coded = await request(
    auth,
    "/two-factor/verify-totp",
    challenged.cookie,
    { code: await currentCode(totpURI) },
  );
  assert.equal(coded.status, 200, JSON.stringify(coded.body));
  const passworded = await sessionOf(auth, coded.cookie);
  assert.equal(passworded.mfaVerified, true);
  assert.equal(passworded.passkeyVerified, false);
});

test("turning two-factor on or off leaves a session without the mark", async () => {
  const auth = makeAuth();
  const user = await account(auth);
  const key = await registerPasskey(auth, user.id);

  // On: the enrolment's last step rotates the passkey session.
  const first = await passkeySignIn(auth, key);
  assert.equal((await sessionOf(auth, first.cookie)).passkeyVerified, true);
  const { cookie: enrolled } = await enrolTotp(auth, first.cookie);
  const afterEnrol = await sessionOf(auth, enrolled);
  assert.equal(afterEnrol.passkeyVerified, false);
  assert.equal(afterEnrol.mfaVerified, true);

  // Off: a marked, fully verified session rotates again.
  const again = await passkeySignIn(auth, key);
  const enabledAt = await sessionOf(auth, again.cookie);
  assert.equal(enabledAt.passkeyVerified, true);
  // Two-factor is on now, so the session first answers its code (as the
  // previous test shows, keeping the mark), then turns it off.
  const context = await auth.$context;
  await context.adapter.updateMany({
    model: "session",
    where: [{ field: "id", value: enabledAt.id }],
    update: { mfaVerified: true },
  });
  const disabled = await request(auth, "/two-factor/disable", again.cookie, {});
  assert.equal(disabled.status, 200, JSON.stringify(disabled.body));
  const afterDisable = await sessionOf(auth, disabled.cookie);
  assert.notEqual(afterDisable.id, enabledAt.id);
  assert.equal(afterDisable.passkeyVerified, false);
});

test("the production configuration declares the field and runs the hook", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    "src/integrations/better-auth/config.ts",
    "utf8",
  );
  const session = source.slice(source.indexOf("session: {"));
  assert.match(
    session.slice(0, session.indexOf("account: {")),
    /passkeyVerified: \{\s*type: "boolean",\s*input: false,\s*defaultValue: false,/,
  );
});
