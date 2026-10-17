import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { serializeSignedCookie } from "better-call";
import { createUloggdAuth } from "../../src/integrations/better-auth/config.ts";
import * as schema from "../../src/server/db/schema/auth.ts";
import { DEVICE_ACCOUNT_PROFILE_SQL } from "../../src/server/auth/device-account-query.ts";
import { identityTransactionSql } from "../../src/server/db/transaction-context.ts";
import {
  DATABASE_URL,
  hasDatabase,
  makeProfile,
  withRollback,
} from "./harness.mts";

/**
 * The accounts in one browser ("Mudar de conta").
 *
 * The switcher reads each account in a transaction of that account's own,
 * with a query that names nobody (`DEVICE_ACCOUNT_PROFILE_SQL`): the
 * transaction's identity decides the row, and RLS decides what of it shows.
 * Still one identity per transaction. The second test drives the site's
 * Better Auth (createUloggdAuth) through the Drizzle adapter on uloggd_auth,
 * which is where the device accounts' sessions are found, switched and
 * deleted in production; the unit tests run the same endpoints in memory.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

type Row = {
  id: string;
  username: string | null;
  display_name: string | null;
  suspended: boolean;
};

test(
  "each account reads itself, its own suspension included, and nobody else",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const alpha = await makeProfile(tx, {
        username: "devacct_alpha",
        display_name: "Alpha",
      });
      const banned = await makeProfile(tx, { username: "devacct_banned" });
      const stranger = await makeProfile(tx, {
        username: "devacct_stranger",
      });
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
        [banned],
      );

      await tx.become("authenticated", alpha);
      const [own, ...more] = await tx.query<Row>(DEVICE_ACCOUNT_PROFILE_SQL);
      assert.equal(more.length, 0);
      assert.equal(own.id, alpha);
      assert.equal(own.username, "devacct_alpha");
      assert.equal(own.display_name, "Alpha");
      assert.equal(own.suspended, false);

      // A suspended account is still listed, and knows it is suspended.
      await tx.become("authenticated", banned);
      const [suspended] = await tx.query<Row>(DEVICE_ACCOUNT_PROFILE_SQL);
      assert.equal(suspended.id, banned);
      assert.equal(suspended.suspended, true);

      // Anybody else: the query answers its own row only, and the
      // suspension it would need is not theirs to see.
      await tx.become("authenticated", stranger);
      const seen = await tx.query<Row>(DEVICE_ACCOUNT_PROFILE_SQL);
      assert.deepEqual(
        seen.map((row) => row.id),
        [stranger],
      );
      const state = await tx.query(
        "select 1 from public.profile_moderation_state where profile_id = $1",
        [banned],
      );
      assert.equal(state.length, 0, "a stranger read another's suspension");

      // Nobody signed in: nothing.
      await tx.become("anon");
      assert.equal((await tx.query(DEVICE_ACCOUNT_PROFILE_SQL)).length, 0);
      await tx.query("reset role");
    });
  },
);

test(
  "the device accounts endpoints find, switch and sign out sessions through the Drizzle adapter",
  { skip },
  async () => {
    const pool = new pg.Pool({
      connectionString: DATABASE_URL,
      max: 2,
      onConnect: async (client) => {
        await client.query("set role uloggd_backend; set time zone 'UTC'");
      },
    });
    const secret = "device-accounts-db-secret-" + randomUUID();
    const auth = createUloggdAuth(
      drizzle(pool, { schema }),
      { async send() {} },
      {
        BETTER_AUTH_URL: "http://localhost:3117",
        BETTER_AUTH_SECRET: secret,
        GOOGLE_CLIENT_ID: "test",
        GOOGLE_CLIENT_SECRET: "test",
        DISCORD_CLIENT_ID: "test",
        DISCORD_CLIENT_SECRET: "test",
        TWITCH_CLIENT_ID: "test",
        TWITCH_CLIENT_SECRET: "test",
        TURNSTILE_SECRET_KEY: "test",
      },
    );
    const users: string[] = [];
    try {
      const context = await auth.$context;
      const person = async (twoFactor: boolean) => {
        const id = randomUUID();
        await pool.query(
          `insert into uloggd_auth."user" (id, name, email, email_verified, two_factor_enabled)
           values ($1, '', $2, true, $3)`,
          [id, `device-accounts-${id}@uloggd.invalid`, twoFactor],
        );
        users.push(id);
        return id;
      };
      const alpha = await person(false);
      const bravo = await person(true);

      let jar = "";
      const apply = (headers: Headers | null) => {
        const cookies = new Map(
          jar
            .split(/;\s*/)
            .filter(Boolean)
            .map((pair) => [pair.slice(0, pair.indexOf("=")), pair] as const),
        );
        for (const line of headers?.getSetCookie() ?? []) {
          const pair = line.split(";")[0];
          const name = pair.slice(0, pair.indexOf("="));
          if (/max-age=0/i.test(line) || pair === `${name}=`)
            cookies.delete(name);
          else cookies.set(name, pair);
        }
        jar = [...cookies.values()].join("; ");
      };
      const signIn = async (userId: string) => {
        const session = await context.internalAdapter.createSession(userId);
        apply(
          new Headers([
            [
              "set-cookie",
              await serializeSignedCookie(
                context.authCookies.sessionToken.name,
                session.token,
                secret,
                context.authCookies.sessionToken.attributes,
              ),
            ],
          ]),
        );
        // Reading the list writes its device cookie, as the menu does.
        apply(
          (
            await auth.api.listDeviceAccounts({
              headers: new Headers({ cookie: jar }),
              returnHeaders: true,
            })
          ).headers,
        );
        return session;
      };
      const alphaSession = await signIn(alpha);
      const bravoSession = await signIn(bravo);
      const row = async (id: string) =>
        (
          await pool.query<{
            mfa_verified: boolean;
            passkey_verified: boolean;
            created_at: Date;
          }>(
            "select mfa_verified, passkey_verified, created_at from uloggd_auth.session where id = $1",
            [id],
          )
        ).rows[0];

      const listed = await auth.api.listDeviceAccounts({
        headers: new Headers({ cookie: jar }),
      });
      assert.deepEqual(
        listed.accounts.map((entry) => entry.userId).sort(),
        [alpha, bravo].sort(),
      );
      assert.equal(listed.active, bravoSession.id);

      // Bravo has proved its code and a passkey; switching away and back
      // takes both away, in the row itself, and keeps its age.
      await pool.query(
        "update uloggd_auth.session set mfa_verified = true, passkey_verified = true where id = $1",
        [bravoSession.id],
      );
      const before = await row(bravoSession.id);
      const toAlpha = await auth.api.switchDeviceAccount({
        headers: new Headers({ cookie: jar }),
        body: { handle: alphaSession.id },
        returnHeaders: true,
      });
      assert.equal(toAlpha.response.status, "switched");
      apply(toAlpha.headers);
      const toBravo = await auth.api.switchDeviceAccount({
        headers: new Headers({ cookie: jar }),
        body: { handle: bravoSession.id },
        returnHeaders: true,
      });
      assert.equal(toBravo.response.status, "switched");
      assert.equal(
        toBravo.response.status === "switched" &&
          toBravo.response.account.secondFactorOwed,
        true,
      );
      apply(toBravo.headers);
      const after = await row(bravoSession.id);
      assert.equal(after.mfa_verified, false);
      assert.equal(after.passkey_verified, false);
      assert.equal(after.created_at.getTime(), before.created_at.getTime());

      // Read as each account, in the transaction the site opens for it.
      const client = await pool.connect();
      try {
        for (const id of [alpha, bravo]) {
          await client.query(
            identityTransactionSql({ profileId: id, mfaVerified: false }),
          );
          const read = await client.query<Row>(DEVICE_ACCOUNT_PROFILE_SQL);
          await client.query("commit");
          assert.deepEqual(
            read.rows.map((one) => one.id),
            [id],
          );
        }
      } finally {
        await client.query("rollback").catch(() => {});
        client.release();
      }

      // Alpha leaves the browser: its session row goes, Bravo's stays.
      const left = await auth.api.leaveDeviceAccount({
        headers: new Headers({ cookie: jar }),
        body: { handle: alphaSession.id, then: "next" },
        returnHeaders: true,
      });
      assert.equal(left.response.status, "left");
      apply(left.headers);
      assert.equal(await row(alphaSession.id), undefined);
      assert.ok(await row(bravoSession.id));
      const remaining = await auth.api.listDeviceAccounts({
        headers: new Headers({ cookie: jar }),
      });
      assert.deepEqual(
        remaining.accounts.map((entry) => entry.userId),
        [bravo],
      );
    } finally {
      if (users.length)
        await pool.query('delete from uloggd_auth."user" where id = any($1)', [
          users,
        ]);
      await pool.end();
    }
  },
);
