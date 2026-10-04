import assert from "node:assert/strict";
import test from "node:test";
import {
  migrateCredentialRecord,
  migrateIdentityRecord,
  migrateUserRecord,
  type LegacyUser,
  type LegacyIdentity,
} from "../../../../scripts/auth/legacy-user-records.ts";

const created = new Date("2025-01-01T00:00:00Z");
const user: LegacyUser = {
  id: "39d6db82-58f5-44b9-9605-a2e3792dabda",
  email: "Member@Example.com",
  encrypted_password: "$2b$04$" + "a".repeat(53),
  email_confirmed_at: created,
  created_at: created,
  updated_at: null,
  last_sign_in_at: created,
  has_mfa: false,
  has_passkey: false,
};

test("the migration keeps UUIDs, bcrypt hashes, verified status and credential ownership", () => {
  const migrated = migrateUserRecord(user);
  assert.equal(migrated.id, user.id);
  assert.equal(migrated.email, "member@example.com");
  assert.equal(migrated.emailVerified, true);
  const credential = migrateCredentialRecord(user)!;
  assert.equal(credential.userId, user.id);
  assert.equal(credential.accountId, user.id);
  assert.equal(credential.password, user.encrypted_password);
  assert.equal(credential.providerId, "credential");
});

test("unverified accounts stay unverified and unsupported factors require reenrollment", () => {
  const migrated = migrateUserRecord({
    ...user,
    email_confirmed_at: null,
    has_mfa: true,
    has_passkey: true,
  });
  assert.equal(migrated.emailVerified, false);
  assert.equal(migrated.twoFactorEnabled, false);
  assert.equal(migrated.legacyMfaReenrollment, true);
  assert.equal(migrated.legacyPasskeyReenrollment, true);
  assert.equal(
    migrateCredentialRecord({ ...user, encrypted_password: null }),
    null,
  );
});

test("incomplete identities or unknown hash algorithms cannot enter the new schema", () => {
  assert.throws(
    () => migrateUserRecord({ ...user, encrypted_password: "plaintext" }),
    /Unsupported/,
  );
  assert.throws(() => migrateUserRecord({ ...user, email: "" }), /missing/);
});

test("provider identity keys remain attached to the original user without copying OAuth tokens", () => {
  const identity: LegacyIdentity = {
    id: "5dd15b1c-565d-4c39-a30a-d7de725e5533",
    user_id: user.id,
    provider: "discord",
    provider_id: "123456789",
    email: user.email,
    identity_data: { name: "Provider name", access_token: "must-not-copy" },
    created_at: created,
    updated_at: created,
    last_sign_in_at: created,
  };
  const migrated = migrateIdentityRecord(identity)!;
  assert.equal(migrated.id, identity.id);
  assert.equal(migrated.userId, user.id);
  assert.equal(migrated.accountId, identity.provider_id);
  assert.equal(migrated.providerUsername, "Provider name");
  assert.equal("accessToken" in migrated, false);
  assert.equal("image" in migrated, false);
  assert.equal(migrateIdentityRecord({ ...identity, provider: "email" }), null);
  assert.throws(
    () => migrateIdentityRecord({ ...identity, provider: "unknown" }),
    /Unsupported/,
  );
});
