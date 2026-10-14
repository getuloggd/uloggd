import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { createAuthClient } from "better-auth/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createUloggdAuth } from "../../src/integrations/better-auth/config";
import * as schema from "../../src/server/db/schema/auth";

/**
 * A passkey sign-in through the site's own auth (createUloggdAuth, with its
 * real CAPTCHA plugin) and Better Auth's own client, called as the login
 * panel calls it: signIn.passkey({ fetchOptions: { headers:
 * { "x-captcha-response": token } } }).
 *
 * The client sends those fetchOptions only to /passkey/verify-authentication,
 * not to /passkey/generate-authenticate-options. When the CAPTCHA guarded the
 * challenge instead, every passkey sign-in in production failed with 400
 * MISSING_RESPONSE before the browser was even asked for the passkey, and no
 * test noticed: the ceremony tests call the endpoints directly, without the
 * plugin.
 *
 * Only what is outside the server is stood in for: the browser's WebAuthn
 * (a P-256 software authenticator behind navigator.credentials.get) and
 * Cloudflare's siteverify, which answers per token.
 */
const url = process.env.DIRECT_URL;
const ORIGIN = "http://localhost:3119";
const RP_ID = "localhost";

const toArrayBuffer = (bytes: Buffer) =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
/** The client types some of its errors without `code`; the plugins send it. */
const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;

test(
  "a passkey sign-in from the client passes the CAPTCHA where the session is made",
  { skip: !url },
  async (context) => {
    assert(
      ["localhost", "127.0.0.1"].includes(new URL(url!).hostname),
      "passkey fixtures require an isolated local database",
    );
    const pool = new Pool({
      connectionString: url,
      max: 2,
      onConnect: async (client) => {
        await client.query("set role uloggd_backend; set time zone 'UTC'");
      },
    });
    const admin = new Pool({ connectionString: url, max: 1 });
    const auth = createUloggdAuth(
      drizzle(pool, { schema }),
      { send: async () => {} },
      {
        BETTER_AUTH_URL: ORIGIN,
        BETTER_AUTH_SECRET: "passkey-captcha-test-" + randomUUID(),
        GOOGLE_CLIENT_ID: "test",
        GOOGLE_CLIENT_SECRET: "test",
        DISCORD_CLIENT_ID: "test",
        DISCORD_CLIENT_SECRET: "test",
        TWITCH_CLIENT_ID: "test",
        TWITCH_CLIENT_SECRET: "test",
        TURNSTILE_SECRET_KEY: "test",
      },
    );

    // Cloudflare: every token it was asked about, and a refusal for one.
    const verified: string[] = [];
    const realFetch = globalThis.fetch;
    context.mock.method(
      globalThis,
      "fetch",
      async (
        input: Parameters<typeof fetch>[0],
        init: Parameters<typeof fetch>[1],
      ) => {
        if (
          !String(input).startsWith(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
          )
        )
          return realFetch(input, init);
        const { response } = JSON.parse(String(init?.body)) as {
          response: string;
        };
        verified.push(response);
        return Response.json(
          response === "refused-token"
            ? { success: false, "error-codes": ["invalid-input-response"] }
            : { success: true },
        );
      },
    );

    // The account and its registered passkey, stored as the plugin stores
    // one: the COSE_Key {1: 2, 3: -7, -1: 1, -2: x, -3: y} in base64.
    const { privateKey, publicKey } = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const jwk = publicKey.export({ format: "jwk" });
    const cose = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
      Buffer.from(jwk.x!, "base64url"),
      Buffer.from([0x22, 0x58, 0x20]),
      Buffer.from(jwk.y!, "base64url"),
    ]);
    const credentialID = randomBytes(16).toString("base64url");
    const [{ id: userId }] = (
      await admin.query<{ id: string }>(
        `insert into uloggd_auth."user" (id, name, email, email_verified)
         values (gen_random_uuid(), '', $1, true) returning id`,
        [`passkey-captcha-${randomUUID()}@uloggd.invalid`],
      )
    ).rows;

    // The browser: WebAuthn present, and an authenticator that signs the
    // challenge it is handed for this origin.
    let signed = 0;
    const navigatorWithCredentials = navigator as Navigator & {
      credentials?: unknown;
    };
    const hadCredentials = Object.getOwnPropertyDescriptor(
      navigatorWithCredentials,
      "credentials",
    );
    Object.defineProperty(navigatorWithCredentials, "credentials", {
      configurable: true,
      value: {
        async get({
          publicKey: request,
        }: {
          publicKey: { challenge: ArrayBuffer };
        }) {
          signed += 1;
          const clientData = Buffer.from(
            JSON.stringify({
              type: "webauthn.get",
              challenge: Buffer.from(request.challenge).toString("base64url"),
              origin: ORIGIN,
              crossOrigin: false,
            }),
          );
          const authenticatorData = Buffer.concat([
            createHash("sha256").update(RP_ID).digest(),
            Buffer.from([0x05]), // user present and verified
            Buffer.from([0, 0, 0, signed]),
          ]);
          const signature = sign(
            "sha256",
            Buffer.concat([
              authenticatorData,
              createHash("sha256").update(clientData).digest(),
            ]),
            privateKey,
          );
          return {
            id: credentialID,
            rawId: toArrayBuffer(Buffer.from(credentialID, "base64url")),
            type: "public-key",
            authenticatorAttachment: "platform",
            getClientExtensionResults: () => ({}),
            response: {
              clientDataJSON: toArrayBuffer(clientData),
              authenticatorData: toArrayBuffer(authenticatorData),
              signature: toArrayBuffer(signature),
              userHandle: null,
            },
          };
        },
      },
    });
    const globals = globalThis as { PublicKeyCredential?: unknown };
    const hadPublicKeyCredential = "PublicKeyCredential" in globals;
    globals.PublicKeyCredential = function PublicKeyCredential() {};

    // The client, with the site's server behind its fetch: a cookie jar, the
    // page's origin, and a client address of its own for the rate limits.
    const jar = new Map<string, string>();
    const paths: { path: string; captcha: boolean; status: number }[] = [];
    const clientIP = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    const client = createAuthClient({
      baseURL: ORIGIN,
      plugins: [passkeyClient()],
      fetchOptions: {
        customFetchImpl: async (input, init) => {
          const request = new Request(input, init);
          const headers = new Headers(request.headers);
          headers.set("origin", ORIGIN);
          headers.set("x-forwarded-for", clientIP);
          if (jar.size)
            headers.set(
              "cookie",
              [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
            );
          const response = await auth.handler(
            new Request(request, { headers }),
          );
          for (const line of response.headers.getSetCookie()) {
            const pair = line.split(";", 1)[0];
            const name = pair.slice(0, pair.indexOf("="));
            const value = pair.slice(name.length + 1);
            if (!value || /max-age=0/i.test(line)) jar.delete(name);
            else jar.set(name, value);
          }
          paths.push({
            path: new URL(request.url).pathname.replace("/api/auth", ""),
            captcha: headers.has("x-captcha-response"),
            status: response.status,
          });
          return response;
        },
      },
    });
    const signIn = (token?: string) =>
      client.signIn.passkey(
        token
          ? { fetchOptions: { headers: { "x-captcha-response": token } } }
          : undefined,
      );

    try {
      await admin.query(
        `insert into uloggd_auth.passkey
           (name, public_key, user_id, credential_id, counter, device_type,
            backed_up, transports, created_at, aaguid)
         values ('test key', $1, $2, $3, 0, 'singleDevice', false, 'internal', now(), '')`,
        [cose.toString("base64"), userId, credentialID],
      );

      await context.test(
        "with the panel's token: the challenge, the passkey, then the CAPTCHA and a passkey session",
        async () => {
          paths.length = 0;
          const result = await signIn("panel-token");
          assert.equal(result.error, null, JSON.stringify(result.error));
          assert.deepEqual(
            paths.map(({ path, captcha, status }) => [path, captcha, status]),
            [
              ["/passkey/generate-authenticate-options", false, 200],
              ["/passkey/verify-authentication", true, 200],
            ],
          );
          assert.deepEqual(verified, ["panel-token"]);
          const sessions = await admin.query<{ passkey_verified: boolean }>(
            "select passkey_verified from uloggd_auth.session where user_id = $1",
            [userId],
          );
          assert.deepEqual(
            sessions.rows.map((row) => row.passkey_verified),
            [true],
          );
        },
      );

      await context.test(
        "without a token the passkey is asked for, and the session is refused",
        async () => {
          jar.clear();
          verified.length = 0;
          const before = signed;
          const result = await signIn();
          assert.equal(result.error?.status, 400);
          assert.equal(codeOf(result.error), "MISSING_RESPONSE");
          assert.equal(signed, before + 1);
          assert.deepEqual(verified, []);
          const sessions = await admin.query(
            "select 1 from uloggd_auth.session where user_id = $1",
            [userId],
          );
          assert.equal(
            sessions.rowCount,
            1,
            "a session was made without CAPTCHA",
          );
        },
      );

      await context.test(
        "a token Cloudflare refuses makes no session",
        async () => {
          jar.clear();
          verified.length = 0;
          const result = await signIn("refused-token");
          assert.equal(result.error?.status, 403);
          assert.equal(codeOf(result.error), "VERIFICATION_FAILED");
          assert.deepEqual(verified, ["refused-token"]);
          const sessions = await admin.query(
            "select 1 from uloggd_auth.session where user_id = $1",
            [userId],
          );
          assert.equal(
            sessions.rowCount,
            1,
            "a refused CAPTCHA made a session",
          );
        },
      );
    } finally {
      if (hadCredentials)
        Object.defineProperty(
          navigatorWithCredentials,
          "credentials",
          hadCredentials,
        );
      else Reflect.deleteProperty(navigatorWithCredentials, "credentials");
      if (!hadPublicKeyCredential) delete globals.PublicKeyCredential;
      await admin.query('delete from uloggd_auth."user" where id = $1', [
        userId,
      ]);
      await pool.end();
      await admin.end();
    }
  },
);
