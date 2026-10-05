import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import bcrypt from "bcrypt";
import { hash } from "@node-rs/argon2";
import { config } from "dotenv";
import * as schema from "../../src/server/db/schema/auth";
import { createUloggdAuth } from "../../src/integrations/better-auth/config";
config({ path: ".env.local", quiet: true });
const url = process.env.AUTH_TEST_DATABASE_URL;
test(
  "verified credential login promotes legacy passwords without touching failed logins or OAuth accounts",
  { skip: !url },
  async (context) => {
    assert(
      ["localhost", "127.0.0.1"].includes(new URL(url!).hostname),
      "password promotion fixtures require an isolated local database",
    );
    const pool = new Pool({
      connectionString: url,
      max: 2,
      onConnect: async (client) => {
        await client.query("set role uloggd_backend");
      },
    });
    const admin = new Pool({ connectionString: url, max: 2 });
    const origin = "http://localhost:3117";
    const auth = createUloggdAuth(
      drizzle(pool, { schema }),
      { send: async () => {} },
      {
        BETTER_AUTH_URL: origin,
        BETTER_AUTH_SECRET: "password-promotion-test-" + randomUUID(),
        GOOGLE_CLIENT_ID: "test",
        GOOGLE_CLIENT_SECRET: "test",
        DISCORD_CLIENT_ID: "test",
        DISCORD_CLIENT_SECRET: "test",
        TWITCH_CLIENT_ID: "test",
        TWITCH_CLIENT_SECRET: "test",
        TURNSTILE_SECRET_KEY: "test",
      },
    );
    const realFetch = globalThis.fetch;
    context.mock.method(
      globalThis,
      "fetch",
      (
        input: Parameters<typeof fetch>[0],
        init: Parameters<typeof fetch>[1],
      ) =>
        String(input).startsWith(
          "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        )
          ? Promise.resolve(Response.json({ success: true }))
          : realFetch(input, init),
    );
    const password = "PromotionFixture123!";
    const credential = await bcrypt.hash(password, 4);
    const hashes = [
      credential.replace(/^\$2b/, "$2a"),
      credential,
      credential.replace(/^\$2b/, "$2y"),
      await hash(password, {
        algorithm: 2,
        memoryCost: 8192,
        timeCost: 1,
        parallelism: 1,
        outputLen: 32,
      }),
    ];
    const ids: string[] = [];
    const request = (path: string, body: unknown) =>
      auth.handler(
        new Request(origin + "/api/auth" + path, {
          method: "POST",
          headers: {
            origin,
            "Content-Type": "application/json",
            "x-captcha-response": "test",
            "x-forwarded-for": "192.0.2." + (10 + ids.length),
          },
          body: JSON.stringify(body),
        }),
      );
    try {
      for (const legacy of hashes) {
        const email = "promotion-" + randomUUID() + "@example.test";
        const signup = await request("/sign-up/email", {
          email,
          password,
          name: "Promotion Fixture",
        });
        assert.equal(signup.status, 200);
        const id = (
          await admin.query(
            'select id from uloggd_auth."user" where email=$1',
            [email],
          )
        ).rows[0].id;
        ids.push(id);
        await admin.query(
          'update uloggd_auth."user" set email_verified=true where id=$1',
          [id],
        );
        await admin.query(
          "update uloggd_auth.account set password=$1 where user_id=$2 and provider_id='credential'",
          [legacy, id],
        );
        const oauthId = randomUUID();
        await admin.query(
          "insert into uloggd_auth.account(id,user_id,account_id,provider_id,password,created_at,updated_at) values($1,$2,$3,'google',null,now(),now())",
          [oauthId, id, oauthId],
        );
        assert.equal(
          (
            await request("/sign-in/email", {
              email,
              password: "Incorrect123!",
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await admin.query(
              "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
              [id],
            )
          ).rows[0].password,
          legacy,
        );
        assert.equal(
          (await request("/sign-in/email", { email, password })).status,
          200,
        );
        const promoted = (
          await admin.query(
            "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
            [id],
          )
        ).rows[0].password;
        assert.match(promoted, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
        assert.equal(
          (
            await admin.query(
              "select password from uloggd_auth.account where id=$1",
              [oauthId],
            )
          ).rows[0].password,
          null,
        );
        assert.equal(
          (await request("/sign-in/email", { email, password })).status,
          200,
        );
        assert.equal(
          (
            await admin.query(
              "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
              [id],
            )
          ).rows[0].password,
          promoted,
          "current Argon hash is not rewritten",
        );
      }
      // Keep the old row locked while a verified login reaches its CAS update.
      // A concurrent password rotation must survive when that login resumes.
      const id = ids[0];
      const email = (
        await admin.query('select email from uloggd_auth."user" where id=$1', [
          id,
        ])
      ).rows[0].email;
      await admin.query(
        "update uloggd_auth.account set password=$1 where user_id=$2 and provider_id='credential'",
        [credential, id],
      );
      const lock = await admin.connect();
      let pending: Promise<Response> | undefined;
      try {
        await lock.query("begin");
        await lock.query(
          "select id from uloggd_auth.account where user_id=$1 and provider_id='credential' for update",
          [id],
        );
        pending = request("/sign-in/email", { email, password });
        const deadline = Date.now() + 10000;
        let waiting = false;
        while (Date.now() < deadline) {
          waiting = Boolean(
            (
              await admin.query(
                "select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like 'update%account%' and pid<>pg_backend_pid()",
              )
            ).rowCount,
          );
          if (waiting) break;
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        assert(
          waiting,
          "successful login reached its conditional credential update",
        );
        const replacement = await hash("RotatedFixture123!", {
          algorithm: 2,
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 1,
          outputLen: 32,
        });
        await lock.query(
          "update uloggd_auth.account set password=$1 where user_id=$2 and provider_id='credential'",
          [replacement, id],
        );
        await lock.query("commit");
        assert.equal((await pending).status, 200);
        assert.equal(
          (
            await admin.query(
              "select password from uloggd_auth.account where user_id=$1 and provider_id='credential'",
              [id],
            )
          ).rows[0].password,
          replacement,
        );
      } finally {
        await lock.query("rollback");
        lock.release();
        await pending;
      }
    } finally {
      for (const id of ids)
        await admin.query('delete from uloggd_auth."user" where id=$1', [id]);
      await pool.end();
      await admin.end();
    }
  },
);
