import assert from "node:assert/strict";
import test from "node:test";
import { identityTransactionSql } from "../../../../src/server/db/transaction-context.ts";

test("anonymous transactions clear both identity and MFA with transaction-local settings", () => {
  const sql = identityTransactionSql(null);
  assert.match(sql, /set local role uloggd_anon/);
  assert.match(sql, /set_config\('uloggd.profile_id', '', true\)/);
  assert.match(sql, /set_config\('uloggd.mfa_verified', 'false', true\)/);
  assert.match(sql, /set local statement_timeout='8s'/);
  assert.match(sql, /set local lock_timeout='8s'/);
});

test("MFA is granted only by an explicit verified server value", () => {
  const profileId = "39d6db82-58f5-44b9-9605-a2e3792dabda";
  assert.match(
    identityTransactionSql({ profileId, mfaVerified: true }),
    /mfa_verified', 'true', true/,
  );
  assert.match(
    identityTransactionSql({ profileId, mfaVerified: false }),
    /mfa_verified', 'false', true/,
  );
  assert.throws(
    () =>
      identityTransactionSql({
        profileId: "' ); reset role; --",
        mfaVerified: true,
      }),
    /Invalid database identity/,
  );
});

test("a passkey sign-in reaches the database only from the verified session", () => {
  const profileId = "39d6db82-58f5-44b9-9605-a2e3792dabda";
  assert.match(
    identityTransactionSql(null),
    /set_config\('uloggd.passkey_verified', 'false', true\)/,
  );
  assert.match(
    identityTransactionSql({
      profileId,
      mfaVerified: true,
      passkeyVerified: true,
    }),
    /passkey_verified', 'true', true/,
  );
  // Saying nothing (an API key, a background job) is false.
  assert.match(
    identityTransactionSql({ profileId, mfaVerified: true }),
    /passkey_verified', 'false', true/,
  );
  // Only a real boolean true counts.
  assert.match(
    identityTransactionSql({
      profileId,
      mfaVerified: true,
      passkeyVerified: "true" as unknown as boolean,
    }),
    /passkey_verified', 'false', true/,
  );
});
