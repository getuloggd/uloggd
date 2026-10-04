import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcrypt";
import {
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
} from "../../../../src/integrations/better-auth/password.ts";

test("existing bcrypt hashes remain usable and reject a wrong password", async () => {
  const hash = await bcrypt.hash("LegacyAccess123!", 4);
  assert.equal(
    await verifyPassword({ hash, password: "LegacyAccess123!" }),
    true,
  );
  assert.equal(
    await verifyPassword({ hash, password: "WrongAccess123!" }),
    false,
  );
  assert.equal(
    await verifyPassword({
      hash: hash.replace("$2b$", "$2y$"),
      password: "LegacyAccess123!",
    }),
    true,
  );
});

test("new passwords use Argon2id and never silently truncate UTF-8 bytes", async () => {
  const hash = await hashPassword("NewAccess123!");
  assert.match(hash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal(needsPasswordRehash(hash), false);
  assert.equal(await verifyPassword({ hash, password: "NewAccess123!" }), true);
  await assert.rejects(hashPassword("é".repeat(37)), /byte limit/);
  const truncatedHash = await bcrypt.hash("a".repeat(72), 4);
  assert.equal(needsPasswordRehash(truncatedHash), true);
  assert.equal(
    await verifyPassword({ hash: truncatedHash, password: "a".repeat(73) }),
    false,
  );
});

test("unsupported or malformed password hashes fail closed", async () => {
  assert.equal(
    await verifyPassword({ hash: "plaintext", password: "plaintext" }),
    false,
  );
  assert.equal(
    await verifyPassword({ hash: "$argon2id$v=19$", password: "Access123!" }),
    false,
  );
});
