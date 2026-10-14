import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  createPublicKey,
  generateKeyPairSync,
  verify,
  type JsonWebKey,
} from "node:crypto";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * The Arcade signing keys (arcade.md 5.2 and 5.3), run for real in a child
 * process (see the probe: the module is server-only) with keys made here for
 * the test and thrown away after it. What a game server would do with a token
 * is done here too: the signature is checked against the published JWKS
 * with `node:crypto`, as raw 64-byte ES256.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/identity-keys-probe.mts",
);

type Call =
  | { op: "available" }
  | { op: "jwks" }
  | { op: "sign"; typ: string; claims: Record<string, unknown> };
type Answer = {
  results: { value?: unknown; error?: string; errorName?: string }[];
  logged: string[];
};

async function probe(
  cases: {
    name: string;
    env: Record<string, string | undefined>;
    calls: Call[];
  }[],
) {
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    {
      env: {
        ...process.env,
        ARCADE_ID_KEYS: "",
        ULOGGD_E2E: "",
        PROBE_CASES: JSON.stringify(cases),
      },
      timeout: 60_000,
    },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!) as Record<string, Answer>;
}

function ephemeralKey(kid: string, state: "sign" | "verify") {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" }) as Required<
    Pick<JsonWebKey, "d" | "x" | "y">
  >;
  return { kid, d: jwk.d, x: jwk.x, y: jwk.y, state };
}

function decode(token: string) {
  const [header, payload, signature] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(header, "base64url").toString()),
    payload: JSON.parse(Buffer.from(payload, "base64url").toString()),
    signature: Buffer.from(signature, "base64url"),
    input: `${header}.${payload}`,
  };
}

/** What a verifier does: find the kid in the JWKS, check raw ES256. */
function verifiesAgainst(token: string, jwks: { keys: JsonWebKey[] }) {
  const { header, signature, input } = decode(token);
  const jwk = jwks.keys.find((key) => key.kid === header.kid);
  if (!jwk) return false;
  return verify(
    "sha256",
    Buffer.from(input),
    {
      key: createPublicKey({ key: jwk, format: "jwk" }),
      dsaEncoding: "ieee-p1363",
    },
    signature,
  );
}

const SUBJECT = "4b8c2a8e-7c55-4c5b-9f43-0c8d3f1a2b3c";
const APP = "0b7f3c52-5c1e-4d0b-9a57-3f1e2d4c5b6a";
const identityClaims = {
  aud: APP,
  sub: SUBJECT,
  nickname: "Quiet Otter 42",
  scope: "identify",
  iid: "9a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  mode: "live",
  nonce: "n0nce-from-the-game-server",
};

test("a token signed with the sign key verifies against the JWKS, with the claims it needs", async () => {
  const current = ephemeralKey("arc-2026-10", "sign");
  const older = ephemeralKey("arc-2026-04", "verify");
  const keys = JSON.stringify([older, current]);
  const answers = await probe([
    {
      name: "live",
      env: { ARCADE_ID_KEYS: keys },
      calls: [
        { op: "available" },
        { op: "jwks" },
        { op: "sign", typ: "uloggd-arcade-id+jwt", claims: identityClaims },
        {
          op: "sign",
          typ: "uloggd-arcade-event+jwt",
          claims: { aud: APP, sub: SUBJECT, event: "grant_revoked" },
        },
      ],
    },
    {
      name: "e2e",
      env: { ARCADE_ID_KEYS: keys, ULOGGD_E2E: "1" },
      calls: [
        { op: "sign", typ: "uloggd-arcade-id+jwt", claims: identityClaims },
      ],
    },
  ]);
  const [available, jwks, identity, event] = answers.live.results;
  assert.equal(available.value, true);

  // Both keys published, the signing one first, public halves only.
  const published = jwks.value as { keys: Record<string, string>[] };
  assert.deepEqual(
    published.keys.map((key) => key.kid),
    ["arc-2026-10", "arc-2026-04"],
  );
  for (const key of published.keys) {
    assert.deepEqual(Object.keys(key).sort(), [
      "alg",
      "crv",
      "kid",
      "kty",
      "use",
      "x",
      "y",
    ]);
    assert.equal(key.kty, "EC");
    assert.equal(key.crv, "P-256");
    assert.equal(key.alg, "ES256");
    assert.equal(key.use, "sig");
  }
  assert.equal(published.keys[0].x, current.x);
  assert.equal(published.keys[0].y, current.y);
  assert.ok(!JSON.stringify(published).includes(current.d));
  assert.ok(!JSON.stringify(published).includes(older.d));

  const token = identity.value as string;
  assert.ok(verifiesAgainst(token, published as { keys: JsonWebKey[] }));
  const decoded = decode(token);
  // Exactly the header the SDK's verifier accepts, nothing else.
  assert.deepEqual(decoded.header, {
    alg: "ES256",
    typ: "uloggd-arcade-id+jwt",
    kid: "arc-2026-10",
  });
  assert.deepEqual(Object.keys(decoded.header), ["alg", "typ", "kid"]);
  assert.equal(decoded.signature.length, 64, "raw P1363, not DER");
  assert.equal(decoded.payload.iss, "https://uloggd.com");
  assert.ok(Number.isSafeInteger(decoded.payload.iat));
  assert.ok(Math.abs(decoded.payload.iat - Date.now() / 1000) < 60);
  assert.equal(decoded.payload.exp, decoded.payload.iat + 300);
  assert.match(
    decoded.payload.jti,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  for (const [name, value] of Object.entries(identityClaims))
    assert.equal(decoded.payload[name], value, name);

  const eventToken = decode(event.value as string);
  assert.equal(eventToken.header.typ, "uloggd-arcade-event+jwt");
  assert.equal(eventToken.payload.exp, eventToken.payload.iat + 604800);
  assert.ok(
    verifiesAgainst(event.value as string, published as { keys: JsonWebKey[] }),
  );
  // Two tokens never share an id.
  assert.notEqual(eventToken.payload.jti, decoded.payload.jti);

  // Under the E2E flag the issuer is the site under test, which is where the
  // fixture's verifier fetches the JWKS.
  const e2e = decode(answers.e2e.results[0].value as string);
  assert.equal(e2e.payload.iss, "http://localhost:3100");
  assert.deepEqual(answers.live.logged, []);
});

test("a route may set iat, exp and jti within the rules, and never widen a token", async () => {
  const key = ephemeralKey("arc-2026-10", "sign");
  const iat = 1_800_000_000;
  const answers = await probe([
    {
      name: "claims",
      env: { ARCADE_ID_KEYS: JSON.stringify([key]) },
      calls: [
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, iat, exp: iat + 120, jti: "fixed-id" },
        },
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, iat, exp: iat + 301 },
        },
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, iat, exp: iat },
        },
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, iss: "https://evil.example" },
        },
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, iss: "https://uloggd.com" },
        },
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, iat: "now" },
        },
        { op: "sign", typ: "none", claims: identityClaims },
      ],
    },
  ]);
  const [kept, tooLong, empty, foreign, own, textual, unknown] =
    answers.claims.results;
  const payload = decode(kept.value as string).payload;
  assert.equal(payload.iat, iat);
  assert.equal(payload.exp, iat + 120);
  assert.equal(payload.jti, "fixed-id");
  assert.match(tooLong.error!, /exp must fall within 300 s/);
  assert.match(empty.error!, /exp must fall within/);
  assert.match(foreign.error!, /iss is always the site's own/);
  assert.equal(decode(own.value as string).payload.iss, "https://uloggd.com");
  assert.match(textual.error!, /iat must be whole seconds/);
  assert.match(unknown.error!, /Unknown Arcade token type/);
});

test("without ARCADE_ID_KEYS identity is off, quietly", async () => {
  const answers = await probe([
    {
      name: "unset",
      env: { ARCADE_ID_KEYS: undefined },
      calls: [
        { op: "available" },
        { op: "jwks" },
        { op: "sign", typ: "uloggd-arcade-id+jwt", claims: identityClaims },
      ],
    },
    {
      name: "blank",
      env: { ARCADE_ID_KEYS: "  " },
      calls: [{ op: "available" }, { op: "jwks" }],
    },
  ]);
  for (const name of ["unset", "blank"]) {
    assert.equal(answers[name].results[0].value, false);
    assert.deepEqual(answers[name].results[1].value, { keys: [] });
    assert.deepEqual(answers[name].logged, []);
  }
  assert.equal(answers.unset.results[2].errorName, "ArcadeKeysError");
  assert.match(answers.unset.results[2].error!, /it is not set/);
});

test("a malformed key set is refused with a reason, once, and never echoes key material", async () => {
  const a = ephemeralKey("arc-2026-10", "sign");
  const b = ephemeralKey("arc-2026-04", "verify");
  const material = [a.d, a.x, a.y, b.d, b.x, b.y];
  const refusals: [string, string, RegExp][] = [
    ["not json", `[${JSON.stringify(a)}`, /not JSON/],
    ["object", JSON.stringify(a), /non-empty JSON array/],
    ["empty", "[]", /non-empty JSON array/],
    [
      "two signers",
      JSON.stringify([a, { ...b, state: "sign" }]),
      /exactly one key must have state "sign" \(found 2\)/,
    ],
    ["no signer", JSON.stringify([{ ...a, state: "verify" }, b]), /found 0/],
    ["shared kid", JSON.stringify([a, { ...b, kid: a.kid }]), /share a kid/],
    ["bad kid", JSON.stringify([{ ...a, kid: "2026-10" }]), /kid of the form/],
    [
      "month 13",
      JSON.stringify([{ ...a, kid: "arc-2026-13" }]),
      /kid of the form/,
    ],
    ["bad state", JSON.stringify([{ ...a, state: "active" }]), /state must be/],
    [
      "short d",
      JSON.stringify([{ ...a, d: a.d.slice(1) }]),
      /d is not a 32-byte/,
    ],
    [
      "padded x",
      JSON.stringify([{ ...a, x: `${a.x}=` }]),
      /x is not a 32-byte/,
    ],
    [
      "foreign point",
      JSON.stringify([{ ...a, x: b.x, y: b.y }]),
      /x and y do not belong to d|not a valid P-256 key/,
    ],
    [
      "unknown field",
      JSON.stringify([{ ...a, note: "x" }]),
      /unknown field "note"/,
    ],
    ["rsa", JSON.stringify([{ ...a, kty: "RSA" }]), /kty other than EC/],
    [
      "other curve",
      JSON.stringify([{ ...a, crv: "P-384" }]),
      /crv other than P-256/,
    ],
    [
      "too many",
      JSON.stringify(
        Array.from({ length: 9 }, (_, i) => ({
          ...b,
          kid: `arc-2020-0${(i % 9) + 1}`,
        })),
      ),
      /more than 8 keys/,
    ],
    ["array entry", JSON.stringify([[a]]), /key 0 is not an object/],
    // One layer of quotes comes off ('[...]' is how Square Cloud keeps it);
    // a second layer, or double quotes that are not one JSON string, stay.
    [
      "quoted badly",
      `"${JSON.stringify([a])}"`,
      /quoted, but not as one string/,
    ],
    ["quoted twice", `''${JSON.stringify([a])}''`, /not JSON/],
    ["kid in an array", JSON.stringify([{ ...a, kid: [a.kid] }]), /kid of/],
    ["d in an array", JSON.stringify([{ ...a, d: [a.d] }]), /d is not/],
  ];
  const answers = await probe(
    refusals.map(([name, value]) => ({
      name,
      env: { ARCADE_ID_KEYS: value },
      calls: [
        { op: "available" },
        { op: "available" },
        { op: "jwks" },
        { op: "sign", typ: "uloggd-arcade-id+jwt", claims: identityClaims },
      ],
    })),
  );
  for (const [name, , reason] of refusals) {
    const { results, logged } = answers[name];
    assert.equal(results[0].value, false, name);
    assert.deepEqual(results[2].value, { keys: [] }, name);
    assert.equal(results[3].errorName, "ArcadeKeysError", name);
    assert.match(results[3].error!, reason, `${name}: ${results[3].error}`);
    // One line in the replica's log per bad value, however often it is read.
    assert.equal(logged.length, 1, `${name}: ${JSON.stringify(logged)}`);
    assert.match(
      logged[0],
      /^\[arcade\] identity is off: ARCADE_ID_KEYS is not usable: /,
    );
    for (const text of [results[3].error!, ...logged])
      for (const secret of material)
        assert.ok(!text.includes(secret), `${name} printed key material`);
  }
});

test("the SDK's own verifier accepts what the site signs", async () => {
  // The signer here and the verifier games run were written apart; this is
  // where a drift between them (a header field, the signature encoding, a
  // claim) would show first.
  const { verifyIdentityToken, verifyEventToken } =
    await import("../../../../../packages/arcade-sdk/src/server/index.ts");
  const key = ephemeralKey("arc-2026-10", "sign");
  const nonce = "n0nce-from-the-game-server";
  const answers = await probe([
    {
      name: "sdk",
      env: { ARCADE_ID_KEYS: JSON.stringify([key]) },
      calls: [
        { op: "jwks" },
        {
          op: "sign",
          typ: "uloggd-arcade-id+jwt",
          claims: { ...identityClaims, nonce },
        },
        {
          op: "sign",
          typ: "uloggd-arcade-event+jwt",
          claims: {
            aud: APP,
            sub: SUBJECT,
            event: "nickname_changed",
            nickname: "Quiet Otter 42",
          },
        },
      ],
    },
  ]);
  const [jwks, identity, event] = answers.sdk.results;
  const fetch = async () => ({
    status: 200,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "cache-control"
          ? "public, max-age=300"
          : name.toLowerCase() === "content-type"
            ? "application/json"
            : null,
    },
    text: async () => JSON.stringify(jwks.value),
  });
  const verified = await verifyIdentityToken(identity.value as string, {
    appId: APP,
    nonce,
    fetch,
  });
  assert.equal(verified.subject, SUBJECT);
  assert.equal(verified.nickname, "Quiet Otter 42");
  assert.equal(verified.mode, "live");
  const delivered = await verifyEventToken(event.value as string, {
    appId: APP,
    fetch,
  });
  assert.equal(delivered.event, "nickname_changed");
  assert.equal(delivered.subject, SUBJECT);
  // And the audience binds: another app's server refuses the same token.
  await assert.rejects(
    verifyIdentityToken(identity.value as string, {
      appId: "11111111-2222-4333-8444-555555555555",
      nonce,
      fetch,
    }),
    (error: Error & { code?: string }) => error.code === "wrong_audience",
  );
});
