import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import { createUloggdAuth } from "../../src/integrations/better-auth/config.ts";
import * as schema from "../../src/server/db/schema/auth.ts";
import type { AuthEmail } from "../../src/server/auth/email-contract.ts";

config({ path: ".env.local", quiet: true });
const databaseUrl =
  process.env.AUTH_TEST_DATABASE_URL ?? process.env.DIRECT_URL;

test(
  "self-hosted auth verifies email, revocation, MFA challenges, trust and provider-independent sensitive gates",
  { skip: !databaseUrl },
  async (context) => {
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 2,
      onConnect: async (client) => {
        await client.query("set role uloggd_backend; set time zone 'UTC'");
      },
    });
    const emails: AuthEmail[] = [];
    const auth = createUloggdAuth(
      drizzle(pool, { schema }),
      {
        async send(email) {
          emails.push(email);
        },
      },
      {
        BETTER_AUTH_URL: "http://localhost:3117",
        BETTER_AUTH_SECRET: "auth-test-secret-" + randomUUID(),
        GOOGLE_CLIENT_ID: "test",
        GOOGLE_CLIENT_SECRET: "test",
        DISCORD_CLIENT_ID: "test",
        DISCORD_CLIENT_SECRET: "test",
        TWITCH_CLIENT_ID: "test",
        TWITCH_CLIENT_SECRET: "test",
        TURNSTILE_SECRET_KEY: "test",
      },
    );
    const originalFetch = globalThis.fetch;
    context.mock.method(
      globalThis,
      "fetch",
      async (
        input: Parameters<typeof fetch>[0],
        init: Parameters<typeof fetch>[1],
      ) => {
        if (
          String(input).startsWith(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
          )
        )
          return Response.json({ success: true });
        return originalFetch(input, init);
      },
    );
    const email = `auth-migration-${randomUUID()}@example.test`;
    const password = "FixtureAccess123!";
    const cookies = new Map<string, string>();
    let userId: string | null = null;
    const clientIP = `192.0.2.${Math.floor(Math.random() * 200) + 1}`;
    async function request(
      endpoint: string,
      body?: Record<string, unknown>,
      options: {
        captcha?: boolean;
        origin?: string;
        sendCookies?: boolean;
        clientIP?: string;
      } = {},
    ) {
      const headers = new Headers({
        origin: options.origin ?? "http://localhost:3117",
        "x-forwarded-for": options.clientIP ?? clientIP,
      });
      if (body) headers.set("content-type", "application/json");
      if (options.captcha !== false)
        headers.set("x-captcha-response", "test-token");
      if (options.sendCookies !== false)
        headers.set(
          "cookie",
          [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        );
      const response = await auth.handler(
        new Request(`http://localhost:3117/api/auth${endpoint}`, {
          method: body ? "POST" : "GET",
          headers,
          body: body ? JSON.stringify(body) : undefined,
        }),
      );
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";", 1)[0];
        const equals = pair.indexOf("=");
        const name = pair.slice(0, equals),
          value = pair.slice(equals + 1);
        if (!value) cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    }
    async function session() {
      const response = await request("/get-session");
      assert.equal(response.status, 200);
      return response.json();
    }
    try {
      await context.test(
        "CAPTCHA and same-origin checks apply before signup",
        async () => {
          assert.equal(
            (
              await request(
                "/sign-up/email",
                { name: "", email, password },
                { captcha: false },
              )
            ).status,
            400,
          );
          assert.equal(
            (
              await request(
                "/sign-up/email",
                { name: "", email, password },
                { origin: "https://attacker.example" },
              )
            ).status,
            403,
          );
        },
      );
      await context.test(
        "signup creates no authenticated session before email verification",
        async () => {
          const response = await request("/sign-up/email", {
            name: "Fixture",
            email,
            password,
            callbackURL: "/pt-BR",
            mfaVerified: true,
          });
          assert.equal(response.status, 200);
          userId = (await response.json()).user.id;
          assert.match(
            (
              await pool.query(
                "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
                [userId],
              )
            ).rows[0].password,
            /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/,
          );
          assert.equal(await session(), null);
          assert.equal(emails.length, 1);
          assert.equal(emails[0].kind, "verify-email");
          const confirmation = new URL(emails[0].url);
          assert.equal(
            (
              await request(
                confirmation.pathname.replace("/api/auth", "") +
                  confirmation.search,
              )
            ).status,
            302,
          );
          const verified = await session();
          assert.equal(verified.user.id, userId);
          assert.equal(verified.user.emailVerified, true);
          assert.equal(verified.session.mfaVerified, false);
        },
      );
      let backupCodes: string[] = [];
      let totpSecret = "";
      await context.test(
        "TOTP enrollment verifies a real code and upgrades only that session",
        async () => {
          const response = await request("/two-factor/enable", { password });
          assert.equal(response.status, 200);
          const enrollment = await response.json();
          backupCodes = enrollment.backupCodes;
          totpSecret = new TextDecoder().decode(
            base32.decode(
              new URL(enrollment.totpURI).searchParams.get("secret")!,
            ),
          );
          const code = await createOTP(totpSecret, {
            digits: 6,
            period: 30,
          }).totp();
          assert.equal(
            (await request("/two-factor/verify-totp", { code })).status,
            200,
          );
          const current = await session();
          assert.equal(current.user.twoFactorEnabled, true);
          assert.equal(current.session.mfaVerified, true);
        },
      );
      await context.test(
        "a new password login pauses at MFA and invalid codes cannot grant assurance",
        async () => {
          assert.equal((await request("/sign-out", {})).status, 200);
          assert.equal(await session(), null);
          const signin = await request("/sign-in/email", { email, password });
          assert.equal(signin.status, 200);
          assert.equal((await signin.json()).twoFactorRedirect, true);
          assert.equal(await session(), null);
          const invalid = await request("/two-factor/verify-totp", {
            code: "000000",
          });
          assert.equal(invalid.status, 401);
          assert.equal(await session(), null);
          const recovery = await request("/two-factor/verify-backup-code", {
            code: backupCodes[0],
            trustDevice: true,
          });
          assert.equal(recovery.status, 200);
          assert.equal((await session()).session.mfaVerified, true);
        },
      );
      await context.test(
        "native trusted devices are validated before granting the next session assurance",
        async () => {
          assert.equal((await request("/sign-out", {})).status, 200);
          const signin = await request("/sign-in/email", { email, password });
          assert.equal(signin.status, 200);
          assert.equal((await signin.json()).twoFactorRedirect, undefined);
          assert.equal((await session()).session.mfaVerified, true);
        },
      );
      await context.test(
        "OAuth and passkey sessions cannot change credentials until MFA is verified",
        async () => {
          const current = await session();
          // Both methods use the native session model with its default false assurance.
          await pool.query(
            "update uloggd_auth.session set mfa_verified=false where id=$1",
            [current.session.id],
          );
          const denied = await request("/change-password", {
            currentPassword: password,
            newPassword: "AnotherAccess123!",
          });
          assert.equal(denied.status, 403);
          assert.equal((await denied.json()).code, "MFA_REQUIRED");
          const code = await createOTP(totpSecret, {
            digits: 6,
            period: 30,
          }).totp();
          assert.equal(
            (await request("/two-factor/verify-totp", { code })).status,
            200,
          );
          assert.equal((await session()).session.mfaVerified, true);
        },
      );
      await context.test(
        "regenerated recovery codes invalidate the previous set and each works only once",
        async () => {
          const response = await request(
            "/two-factor/generate-backup-codes",
            { password },
            { clientIP: "192.0.2.220" },
          );
          assert.equal(response.status, 200);
          const replacement = (await response.json()).backupCodes as string[];
          assert.ok(replacement.length > 0);
          assert.equal(
            (
              await request(
                "/two-factor/verify-backup-code",
                { code: backupCodes[1] },
                { clientIP: "192.0.2.221" },
              )
            ).status,
            401,
          );
          assert.equal(
            (
              await request(
                "/two-factor/verify-backup-code",
                { code: replacement[0] },
                { clientIP: "192.0.2.222" },
              )
            ).status,
            200,
          );
          assert.equal(
            (
              await request(
                "/two-factor/verify-backup-code",
                { code: replacement[0] },
                { clientIP: "192.0.2.223" },
              )
            ).status,
            401,
          );
        },
      );
      await context.test(
        "password reset tokens are one-use and invalidate existing sessions",
        async () => {
          assert.equal(
            (
              await request("/request-password-reset", {
                email,
                redirectTo: "/pt-BR/auth/reset-password",
              })
            ).status,
            200,
          );
          const reset = emails.findLast(
            (message) => message.kind === "reset-password",
          )!;
          assert.ok(reset);
          const resetUrl = new URL(reset.url);
          const token = resetUrl.pathname.split("/").at(-1)!;
          const body = { token, newPassword: "ResetAccess123!" };
          assert.equal((await request("/reset-password", body)).status, 200);
          assert.match(
            (
              await pool.query(
                "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
                [userId],
              )
            ).rows[0].password,
            /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/,
          );
          assert.equal(await session(), null);
          assert.equal((await request("/reset-password", body)).status, 400);
        },
      );
    } finally {
      if (userId)
        await pool.query('delete from uloggd_auth."user" where id=$1', [
          userId,
        ]);
      await pool.end();
    }
  },
);
