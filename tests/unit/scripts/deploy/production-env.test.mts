import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { PRODUCTION_ENV } from "../../../../scripts/deploy/production-env.mjs";

/**
 * `ARCADE_ID_KEYS` as the deploy's env check judges it and as the running
 * replica loads it (identity-keys.ts) must agree. When they did not, a quoted
 * paste or an extra field passed the check while every replica ran with
 * identity and data events off, and the only sign was one warning per
 * worker. Both take off one layer of quotes: Square Cloud keeps this value
 * as '[...]' and its API returns it so (seen on both replicas, 2026-10-14).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/identity-keys-probe.mts",
);

function key(kid: string, state: "sign" | "verify") {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });
  return { kid, d: jwk.d!, x: jwk.x!, y: jwk.y!, state };
}

const format = PRODUCTION_ENV.find(
  (entry) => entry.name === "ARCADE_ID_KEYS",
)!.format!;

test("the env check accepts exactly the ARCADE_ID_KEYS the replicas can load", async () => {
  const sign = key("arc-2026-10", "sign");
  const verify = key("arc-2026-04", "verify");
  const plain = JSON.stringify([sign, verify]);
  const cases: Record<string, string> = {
    plain,
    // As the key script writes it, with the JWK fields at their values.
    scripted: JSON.stringify([
      { ...sign, kty: "EC", crv: "P-256", alg: "ES256", use: "sig" },
    ]),
    padded: `\n  ${plain}  \n`,
    singleQuoted: `'${plain}'`,
    doubleQuoted: `"${plain.replace(/"/g, '\\"')}"`,
    quotedTwice: `"'${plain.replace(/"/g, '\\"')}'"`,
    singleQuotedTwice: `''${plain}''`,
    quotedBadly: `"${plain}"`,
    kidInArray: JSON.stringify([{ ...sign, kid: [sign.kid] }]),
    dInArray: JSON.stringify([{ ...sign, d: [sign.d] }]),
    extraField: JSON.stringify([{ ...sign, note: "rotated in April" }]),
    wrongFixed: JSON.stringify([{ ...sign, crv: "P-384" }]),
    nine: JSON.stringify([
      sign,
      ...Array.from({ length: 8 }, (_, index) =>
        key(`arc-2025-0${index + 1}`, "verify"),
      ),
    ]),
    duplicateKid: JSON.stringify([sign, { ...verify, kid: sign.kid }]),
    twoSigning: JSON.stringify([sign, { ...verify, state: "sign" }]),
    noSigning: JSON.stringify([verify]),
    notAnArray: JSON.stringify(sign),
    arrayEntry: JSON.stringify([sign, [verify]]),
  };
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    {
      env: {
        ...process.env,
        ULOGGD_E2E: "",
        PROBE_CASES: JSON.stringify(
          Object.entries(cases).map(([name, value]) => ({
            name,
            env: { ARCADE_ID_KEYS: value },
            calls: [{ op: "available" }],
          })),
        ),
      },
    },
  );
  const answers = JSON.parse(stdout.trim().split("\n").pop()!) as Record<
    string,
    { results: { value?: boolean }[] }
  >;
  const verdicts = Object.fromEntries(
    Object.entries(cases).map(([name, value]) => [
      name,
      { check: format(value), runtime: answers[name].results[0].value },
    ]),
  );
  for (const [name, { check, runtime }] of Object.entries(verdicts))
    assert.equal(check, runtime, `${name}: check ${check}, runtime ${runtime}`);
  // And the cases mean what they say.
  assert.equal(verdicts.plain.check, true);
  assert.equal(verdicts.scripted.check, true);
  assert.equal(verdicts.padded.check, true);
  assert.equal(verdicts.singleQuoted.check, true);
  assert.equal(verdicts.doubleQuoted.check, true);
  assert.equal(verdicts.quotedTwice.check, false);
  assert.equal(verdicts.singleQuotedTwice.check, false);
  assert.equal(verdicts.quotedBadly.check, false);
  assert.equal(verdicts.kidInArray.check, false);
  assert.equal(verdicts.dInArray.check, false);
  assert.equal(verdicts.extraField.check, false);
  assert.equal(verdicts.nine.check, false);
  assert.equal(verdicts.duplicateKid.check, false);
});
