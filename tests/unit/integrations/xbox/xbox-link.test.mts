import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * The Xbox link, from the connect redirect to the stored sealed grant and
 * back again on a sync, with Microsoft and Xbox answered by a fake fetch (see
 * the probe). No real credential and no network: the certificate is made
 * when the probe runs and registered nowhere.
 *
 * What these hold still: the app authenticates to Microsoft with a PS256
 * certificate assertion and never a secret; the code needs this browser's
 * state and PKCE verifier and is spent once; the player is the XUID Xbox
 * names, agreed between XSTS and the profile service; only the refresh token
 * is kept, sealed to the account; and every failure says which kind it is.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/integrations/xbox/fixtures/xbox-link-probe.mts",
);

type Result = { name: string; ok: boolean; error?: string };
let probed: Promise<Result[]>;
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
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

const EXPECTED = [
  "assertion: PS256 with x5t#S256 and Microsoft's claims, verifiable with the certificate",
  "assertion: refuses a short key, a key that is not the certificate's, an expired certificate",
  "config: reads PEM, one-line PEM and base64 PEM; missing pieces leave Xbox off",
  "seal: opens for its account only, refuses tampering and unknown keys, survives a key rotation",
  "microsoft: the code is redeemed with the verifier and a certificate assertion, no secret",
  "microsoft: an expired or revoked refresh token is 'expired', a 5xx or timeout 'unavailable'",
  "microsoft: mid-rotation, an unregistered certificate falls back to the previous one",
  "xbox: user token, XSTS for http://xboxlive.com, then the profile, as documented",
  "xbox: XSTS refusing the account is 'refused'",
  "xbox: answers that do not hold together are refused, outages are 'unavailable'",
  "connect: sends the person to Microsoft with S256 PKCE, both cookies httpOnly on /api/xbox",
  "callback: links the player, keeps only the sealed refresh token, clears both cookies",
  "callback: a forged or missing state is refused before Microsoft is asked",
  "callback: a replayed callback is refused, and its code never reaches Microsoft",
  "callback: another account signed in meanwhile gets 'account_changed'",
  "callback: Cancel is 'cancelled'; an XUID on another account is 'taken'; Xbox refusing is 'refused'",
  "sync: redeems the stored grant, reads the player again, seals the new refresh token",
  "sync: an expired grant marks the link 'reconnect'; an outage changes nothing",
  "sync: a sealed token no key opens, or none at all, asks for a reconnect without calling Microsoft",
  "sync: another replica holding the grant answers 'recent' without calling Microsoft",
];

for (const name of EXPECTED)
  test(name, async () => {
    const result = (await probe()).find((entry) => entry.name === name);
    assert.ok(result, "the probe did not run this check");
    assert.equal(result.ok, true, result.error);
  });
