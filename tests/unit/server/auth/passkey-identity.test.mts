import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * The passkey flag on its way from the session to the database (arcade.md
 * 9.4, "Request identity"). The modules run for real in a child process (see
 * the probe), with Better Auth's session lookup, the key lookup and the pool
 * replaced, so what the probe prints is what a request carries.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/auth/fixtures/passkey-identity-probe.mts",
);

type Probed = {
  identities: Record<string, Record<string, unknown> | null>;
  opened: Record<string, string>;
  pages: Record<string, { user: string | null; session: string | null }>;
};

let probed: Promise<Probed>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

test("a session says whether it signed in with a passkey, and a key never does", async () => {
  const { identities } = await probe();
  assert.equal(identities.passkey?.kind, "session");
  assert.equal(identities.passkey?.passkeyVerified, true);
  assert.equal(identities.password?.passkeyVerified, false);
  // A session the previous build wrote has no flag, which reads false.
  assert.equal(identities.older?.passkeyVerified, false);
  assert.equal(identities.key?.kind, "key");
  assert.equal("passkeyVerified" in (identities.key ?? {}), false);
});

test("the transaction carries the flag only when the caller passes it", async () => {
  const { opened } = await probe();
  assert.match(
    opened.passkey,
    /set_config\('uloggd.passkey_verified', 'true', true\)/,
  );
  assert.match(opened["mfa only"], /'uloggd.mfa_verified', 'true'/);
  assert.match(
    opened["mfa only"],
    /set_config\('uloggd.passkey_verified', 'false', true\)/,
  );
  assert.match(opened.anonymous, /set local role uloggd_anon/);
  assert.match(
    opened.anonymous,
    /set_config\('uloggd.passkey_verified', 'false', true\)/,
  );
});

test("ownedDatabase passes an AuthUser's flag on, and an owner without one is false", async () => {
  const { opened } = await probe();
  assert.match(opened["owned passkey"], /set local role uloggd_authenticated/);
  assert.match(
    opened["owned passkey"],
    /set_config\('uloggd.passkey_verified', 'true', true\)/,
  );
  assert.match(
    opened["owned without flag"],
    /set_config\('uloggd.passkey_verified', 'false', true\)/,
  );
  assert.match(opened["backend passkey"], /set local role uloggd_backend/);
  assert.match(
    opened["backend passkey"],
    /set_config\('uloggd.passkey_verified', 'true', true\)/,
  );
});

test("a session owing its second factor is nobody to a page or a route, until the code", async () => {
  // "Mudar de conta" clears the factor on every switch into a two-factor
  // account. Until the code is given, nothing acts as that account:
  // `getAuthUser` (pages and the routes outside apiRoute) answers nobody,
  // and `identifyRequest` says so for apiRoute to refuse. The code step and
  // the routes that check the factor themselves still see the session.
  const { identities, pages } = await probe();
  const profile = "00000000-0000-4000-8000-0000000000aa";
  assert.equal(pages.owing.user, null);
  assert.equal(pages.owing.session, profile);
  assert.equal(identities.owing?.kind, "session");
  assert.equal(identities.owing?.secondFactorOwed, true);
  // Given, never had, or one that cannot be given here: the account acts.
  for (const token of [
    "passkey",
    "password",
    "older",
    "plain",
    "reenrolling",
  ]) {
    assert.equal(pages[token].user, profile, token);
    assert.equal(identities[token]?.secondFactorOwed, false, token);
  }
  assert.equal("secondFactorOwed" in (identities.key ?? {}), false);
});
