import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * Passkey sessions (db/drizzle/0002_passkey_sessions.sql and
 * db/migrations/0126_passkey_sessions.sql): the session row records whether
 * it signed in with a passkey, and private.current_passkey_verified() answers
 * it for the transaction, from the setting the server copies out of the
 * verified session and from nothing else.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const ROLES = ["uloggd_anon", "uloggd_authenticated", "uloggd_backend"];

test(
  "each request role reads the flag from the transaction setting",
  skip,
  async () => {
    await withRollback(async (tx) => {
      for (const role of ROLES) {
        for (const [setting, expected] of [
          [null, false],
          ["", false],
          ["false", false],
          ["TRUE", false],
          ["yes", false],
          ["true", true],
        ] as const) {
          await tx.query("reset role");
          await tx.query(`set local role ${role}`);
          await tx.query(
            "select set_config('uloggd.passkey_verified', $1, true)",
            [setting ?? ""],
          );
          if (setting === null) await tx.query("reset uloggd.passkey_verified");
          const [row] = await tx.query<{ verified: boolean }>(
            "select private.current_passkey_verified() as verified",
          );
          assert.equal(
            row.verified,
            expected,
            `${role} with ${JSON.stringify(setting)}`,
          );
        }
      }
    });
  },
);

test(
  "the flag is its own: MFA does not imply it, nor it MFA",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const profile = await makeProfile(tx);
      await tx.become("authenticated", profile);
      await tx.query("select set_config('uloggd.mfa_verified', 'true', true)");
      const [mfaOnly] = await tx.query<{ mfa: boolean; passkey: boolean }>(
        "select private.current_mfa_verified() as mfa, private.current_passkey_verified() as passkey",
      );
      assert.deepEqual(mfaOnly, { mfa: true, passkey: false });
      await tx.query(
        "select set_config('uloggd.mfa_verified', 'false', true), set_config('uloggd.passkey_verified', 'true', true)",
      );
      const [passkeyOnly] = await tx.query<{ mfa: boolean; passkey: boolean }>(
        "select private.current_mfa_verified() as mfa, private.current_passkey_verified() as passkey",
      );
      assert.deepEqual(passkeyOnly, { mfa: false, passkey: true });
    });
  },
);

test("the setting ends with the transaction", skip, async () => {
  await withRollback(async (tx) => {
    await tx.query("savepoint inner_identity");
    await tx.query(
      "select set_config('uloggd.passkey_verified', 'true', true)",
    );
    await tx.query("rollback to savepoint inner_identity");
    const [row] = await tx.query<{ verified: boolean }>(
      "select private.current_passkey_verified() as verified",
    );
    assert.equal(row.verified, false);
  });
});

test(
  "nobody but the server's roles may call it, and it is not a definer",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const [fn] = await tx.query<{
        definer: boolean;
        volatility: string;
        config: string[] | null;
        public_execute: boolean;
      }>(
        `select p.prosecdef as definer, p.provolatile as volatility, p.proconfig as config,
              has_function_privilege('public', p.oid, 'execute') as public_execute
         from pg_proc p
        where p.oid = 'private.current_passkey_verified()'::regprocedure`,
      );
      assert.equal(fn.definer, false);
      assert.equal(fn.volatility, "s");
      assert.deepEqual(fn.config, ['search_path=""']);
      assert.equal(fn.public_execute, false);
      for (const role of ROLES) {
        const [granted] = await tx.query<{ ok: boolean }>(
          "select has_function_privilege($1, 'private.current_passkey_verified()', 'execute') as ok",
          [role],
        );
        assert.equal(granted.ok, true, role);
      }
    });
  },
);

test(
  "a session row starts without the flag, as the previous build writes it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const profile = await makeProfile(tx);
      // Exactly the columns a build that does not know the flag inserts.
      const [session] = await tx.query<{
        passkey_verified: boolean;
        mfa_verified: boolean;
      }>(
        `insert into uloggd_auth.session (expires_at, token, updated_at, user_id, mfa_verified)
       values (now() + interval '1 day', 'passkey-' || gen_random_uuid(), now(), $1, true)
       returning passkey_verified, mfa_verified`,
        [profile],
      );
      assert.equal(session.passkey_verified, false);
      assert.equal(session.mfa_verified, true);
      // Nothing on the request side can read or set the auth schema.
      await tx.become("authenticated", profile);
      assert.equal(
        await tx.attempt(
          "update uloggd_auth.session set passkey_verified = true where user_id = $1",
          [profile],
        ),
        "42501",
      );
    });
  },
);
