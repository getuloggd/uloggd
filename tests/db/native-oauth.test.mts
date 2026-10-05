import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { createUloggdAuth } from "../../src/integrations/better-auth/config.ts";
import * as schema from "../../src/server/db/schema/auth.ts";

config({ path: ".env.local", quiet: true });
const databaseUrl =
  process.env.AUTH_TEST_DATABASE_URL ?? process.env.DIRECT_URL;

test(
  "native OAuth preserves verified ownership, request binding and private provider metadata",
  { skip: !databaseUrl },
  async (context) => {
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 2,
      onConnect: async (client) => {
        await client.query("set role uloggd_backend; set time zone 'UTC'");
      },
    });
    const auth = createUloggdAuth(
      drizzle(pool, { schema }),
      { async send() {} },
      {
        BETTER_AUTH_URL: "http://localhost:3118",
        BETTER_AUTH_SECRET: "oauth-fixture-secret-" + randomUUID(),
        GOOGLE_CLIENT_ID: "test",
        GOOGLE_CLIENT_SECRET: "test",
        DISCORD_CLIENT_ID: "test",
        DISCORD_CLIENT_SECRET: "test",
        TWITCH_CLIENT_ID: "test",
        TWITCH_CLIENT_SECRET: "test",
        TURNSTILE_SECRET_KEY: "test",
      },
    );
    const fixtureEmail = `oauth-${randomUUID()}@example.test`;
    let providerEmail = fixtureEmail;
    let verified = true;
    let username = "fixture_channel";
    const subject = randomUUID();
    const cookies = new Map<string, string>();
    let clientAddress = 40;
    const authContext = await auth.$context;
    for (const provider of authContext.socialProviders) {
      context.mock.method(provider, "validateAuthorizationCode", async () => ({
        accessToken: "fixture-token",
        scopes: [],
      }));
      context.mock.method(provider, "getUserInfo", async () => ({
        user: {
          id: subject,
          email: providerEmail,
          emailVerified: verified,
          name: username,
          image: "https://example.test/avatar.png",
        },
        data: {
          sub: subject,
          id: subject,
          email: providerEmail,
          email_verified: verified,
          verified,
          preferred_username: username,
          username,
        },
      }));
    }
    async function request(endpoint: string, body?: Record<string, unknown>) {
      const headers = new Headers({
        origin: "http://localhost:3118",
        "x-forwarded-for": `192.0.2.${clientAddress}`,
        cookie: [...cookies]
          .map(([name, value]) => `${name}=${value}`)
          .join("; "),
      });
      if (body) headers.set("content-type", "application/json");
      const response = await auth.handler(
        new Request(`http://localhost:3118/api/auth${endpoint}`, {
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
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      return response;
    }
    async function start(provider: string, link = false) {
      clientAddress++;
      const response = await request(
        link ? "/link-social" : "/sign-in/social",
        {
          provider,
          callbackURL: "/pt-BR/auth/callback",
          errorCallbackURL: "/pt-BR/login",
          disableRedirect: true,
        },
      );
      assert.equal(response.status, 200);
      const authorization = new URL((await response.json()).url);
      return `/callback/${provider}?code=fixture-code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}`;
    }
    async function session() {
      return (await request("/get-session")).json();
    }
    let ownerId: string | undefined;
    try {
      await context.test(
        "unknown OAuth state never creates an account",
        async () => {
          const response = await request(
            "/callback/google?code=fixture&state=unknown-state",
          );
          assert.equal(response.status, 302);
          assert.match(response.headers.get("location")!, /error=/);
          assert.equal(await session(), null);
        },
      );
      await context.test(
        "verified provider creates a private identity and an empty public profile",
        async () => {
          const response = await request(await start("google"));
          assert.equal(response.status, 302);
          assert.doesNotMatch(response.headers.get("location")!, /error=/);
          const current = await session();
          ownerId = current.user.id;
          assert.equal(current.session.mfaVerified, false);
          const connection = await pool.connect();
          let profile;
          try {
            await connection.query(
              "begin; set local role uloggd_authenticated",
            );
            await connection.query(
              "select set_config('uloggd.profile_id',$1,true)",
              [ownerId],
            );
            profile = (
              await connection.query(
                "select display_name,avatar_url from public.profiles where id=$1",
                [ownerId],
              )
            ).rows[0];
            await connection.query("commit");
          } catch (error) {
            await connection.query("rollback");
            throw error;
          } finally {
            connection.release();
          }
          assert.equal(profile.display_name, null);
          assert.equal(profile.avatar_url, null);
          const account = (
            await pool.query(
              "select provider_email,provider_username,last_sign_in_at from uloggd_auth.account where user_id=$1 and provider_id='google'",
              [ownerId],
            )
          ).rows[0];
          assert.equal(account.provider_email, fixtureEmail);
          assert.equal(account.provider_username, username);
          assert.ok(account.last_sign_in_at);
        },
      );
      await context.test(
        "a second verified provider links to the same UUID",
        async () => {
          await request("/sign-out", {});
          const response = await request(await start("twitch"));
          assert.doesNotMatch(response.headers.get("location")!, /error=/);
          assert.equal((await session()).user.id, ownerId);
          assert.equal(
            (
              await pool.query(
                "select count(*)::int count from uloggd_auth.account where user_id=$1",
                [ownerId],
              )
            ).rows[0].count,
            2,
          );
        },
      );
      await context.test(
        "returning provider metadata updates without changing public identity",
        async () => {
          await request("/sign-out", {});
          username = "renamed_fixture_channel";
          const callback = await start("twitch");
          const response = await request(callback);
          assert.doesNotMatch(response.headers.get("location")!, /error=/);
          const account = (
            await pool.query(
              "select provider_username from uloggd_auth.account where user_id=$1 and provider_id='twitch'",
              [ownerId],
            )
          ).rows[0];
          assert.equal(account.provider_username, username);
          await request("/sign-out", {});
          const replay = await request(callback);
          assert.match(replay.headers.get("location")!, /error=/);
          assert.equal(await session(), null);
        },
      );
      await context.test(
        "an unverified provider email cannot log into or claim the existing owner",
        async () => {
          verified = false;
          const response = await request(await start("google"));
          assert.match(response.headers.get("location")!, /error=/);
          assert.equal(await session(), null);
        },
      );
      await context.test(
        "explicit linking rejects a provider with a different email",
        async () => {
          verified = true;
          await request(await start("google"));
          providerEmail = `foreign-${randomUUID()}@example.test`;
          const response = await request(await start("discord", true));
          assert.match(response.headers.get("location")!, /error=/);
          assert.equal(
            (
              await pool.query(
                "select count(*)::int count from uloggd_auth.account where user_id=$1 and provider_id='discord'",
                [ownerId],
              )
            ).rows[0].count,
            0,
          );
        },
      );
      await context.test(
        "a real OAuth session cannot bypass the sensitive MFA gate",
        async () => {
          await request("/sign-out", {});
          providerEmail = fixtureEmail;
          await pool.query(
            'update uloggd_auth."user" set two_factor_enabled=true where id=$1',
            [ownerId],
          );
          const response = await request(await start("google"));
          assert.doesNotMatch(response.headers.get("location")!, /error=/);
          assert.equal((await session()).session.mfaVerified, false);
          const denied = await request("/change-password", {
            currentPassword: "UnknownAccess123!",
            newPassword: "AnotherAccess123!",
          });
          assert.equal(denied.status, 403);
          assert.equal((await denied.json()).code, "MFA_REQUIRED");
        },
      );
    } finally {
      if (ownerId)
        await pool.query('delete from uloggd_auth."user" where id=$1', [
          ownerId,
        ]);
      await pool.end();
    }
  },
);
