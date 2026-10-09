import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge.ts";
import type { AuthSession } from "@/server/auth/session";

const current = (enabled: boolean, verified: boolean, legacy = false) =>
  ({
    user: { id: "fixture", mfaVerified: verified },
    twoFactorEnabled: enabled,
    legacyMfaReenrollment: legacy,
  }) as AuthSession;

test("native password, OAuth and passkey sessions require server verified MFA", () => {
  assert.equal(mfaChallengeRequired(null), false);
  assert.equal(mfaChallengeRequired(current(false, false)), false);
  assert.equal(mfaChallengeRequired(current(true, false)), true);
  assert.equal(mfaChallengeRequired(current(true, true)), false);
  assert.equal(mfaChallengeRequired(current(false, false, true)), true);
});

test("enrollment and assurance come from an uncached native database session", async () => {
  const session = await readFile("src/server/auth/session.ts", "utf8");
  assert.match(session, /getAuth\(\)\.api\.getSession/);
  const config = await readFile(
    "src/integrations/better-auth/config.ts",
    "utf8",
  );
  assert.match(config, /cookieCache: \{ enabled: false \}/);
  assert.match(config, /mfaVerified: \{ type: "boolean", input: false/);
});

test("account deletion checks the shared MFA gate before cascading native auth deletion", async () => {
  const source = await readFile("src/app/api/account/route.ts", "utf8");
  assert.ok(
    source.indexOf("mfaChallengeRequired(") <
      source.indexOf("deleteOwnAccount("),
  );
  for (const path of [
    "src/proxy.ts",
    "src/app/[lang]/(platform)/auth/mfa/page.tsx",
  ])
    assert.match(await readFile(path, "utf8"), /mfaChallengeRequired/);
});
