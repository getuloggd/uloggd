import assert from "node:assert/strict";
import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
} from "node:crypto";
import test from "node:test";
import {
  ArcadeTokenError,
  verifyEventToken,
  verifyIdentityToken,
  type FetchLike,
} from "@arcade-sdk/server/index.ts";

/**
 * What a game's server accepts as "this is player X of my game".
 *
 * The verifier is the only thing between a forged token and a login on the
 * developer's side, so each classic JWT mistake gets its own refusal here:
 * algorithm confusion, keys named by the token itself, DER signatures,
 * audience, issuer, type, time and nonce. Tokens are signed with node:crypto
 * exactly as `identity-keys.ts` signs them from `ARCADE_ID_KEYS` (ES256,
 * `dsaEncoding: "ieee-p1363"`), so the signer and the verifier are proved to
 * agree.
 */

const APP = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
const NONCE = "server-nonce-0123456789";
const ID_TYPE = "uloggd-arcade-id+jwt";
const EVENT_TYPE = "uloggd-arcade-event+jwt";

type KeyEntry = {
  kid: string;
  d: string;
  x: string;
  y: string;
  state: "sign" | "verify";
};

/** A key as `scripts/arcade/generate-identity-key.mjs` writes it into `ARCADE_ID_KEYS`. */
function makeKey(kid = "arc-2026-10"): KeyEntry {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });
  return { kid, d: jwk.d!, x: jwk.x!, y: jwk.y!, state: "sign" };
}

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** Signs the way identity-keys.ts will. */
function signToken(
  key: KeyEntry,
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  dsaEncoding: "ieee-p1363" | "der" = "ieee-p1363",
): string {
  const privateKey = createPrivateKey({
    key: { kty: "EC", crv: "P-256", x: key.x, y: key.y, d: key.d },
    format: "jwk",
  });
  const input = `${encode(header)}.${encode(claims)}`;
  const signature = sign("sha256", Buffer.from(input), {
    key: privateKey,
    dsaEncoding,
  });
  return `${input}.${signature.toString("base64url")}`;
}

/** The JWKS shape `arcadeJwks()` serves. */
function jwks(...keys: KeyEntry[]) {
  return {
    keys: keys.map((key) => ({
      kty: "EC",
      crv: "P-256",
      x: key.x,
      y: key.y,
      kid: key.kid,
      alg: "ES256",
      use: "sig",
    })),
  };
}

function fakeFetch(
  body: () => unknown,
  options: { cacheControl?: string; status?: number } = {},
) {
  const calls: string[] = [];
  const fetch: FetchLike = async (url) => {
    calls.push(url);
    return {
      status: options.status ?? 200,
      headers: new Headers({
        "cache-control":
          options.cacheControl ??
          "public, max-age=300, stale-while-revalidate=60",
      }),
      text: async () => JSON.stringify(body()),
    };
  };
  return { fetch, calls };
}

// The verifier caches per JWKS URL for the life of the process, so each case
// gets its own loopback URL and never sees another case's keys.
let urls = 0;
function site() {
  const jwksUrl = `http://127.0.0.1:9/case-${++urls}/jwks`;
  return { jwksUrl, iss: "http://127.0.0.1:9" };
}

function identityClaims(iss: string, overrides: Record<string, unknown> = {}) {
  const iat = Math.floor(Date.now() / 1000);
  return {
    iss,
    aud: APP,
    sub: randomUUID(),
    nickname: "Brisa Veloz 42",
    scope: "identify",
    iid: randomUUID(),
    mode: "live",
    nonce: NONCE,
    iat,
    exp: iat + 300,
    jti: randomUUID(),
    ...overrides,
  };
}

function eventClaims(iss: string, overrides: Record<string, unknown> = {}) {
  const iat = Math.floor(Date.now() / 1000);
  return {
    iss,
    aud: APP,
    sub: randomUUID(),
    event: "grant_revoked",
    iat,
    exp: iat + 604800,
    jti: randomUUID(),
    ...overrides,
  };
}

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    assert.ok(
      error instanceof ArcadeTokenError,
      `not an ArcadeTokenError: ${String(error)}`,
    );
    return error.code;
  }
  assert.fail("the token was accepted");
}

test("a token signed like identity-keys.ts signs it verifies, with every field mapped", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch, calls } = fakeFetch(() => jwks(key));
  const claims = identityClaims(iss);
  const token = signToken(
    key,
    { alg: "ES256", typ: ID_TYPE, kid: key.kid },
    claims,
  );
  const verified = await verifyIdentityToken(token, {
    appId: APP,
    nonce: NONCE,
    jwksUrl,
    fetch,
  });
  assert.deepEqual(verified, {
    subject: claims.sub,
    nickname: "Brisa Veloz 42",
    scopes: ["identify"],
    instanceId: claims.iid,
    mode: "live",
    id: claims.jti,
    issuedAt: new Date(claims.iat * 1000),
    expiresAt: new Date(claims.exp * 1000),
  });
  assert.deepEqual(calls, [jwksUrl]);
});

test("the header must be exactly alg, typ and kid: none, HMAC and key-pointing headers are refused", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch, calls } = fakeFetch(() => jwks(key));
  const claims = identityClaims(iss);
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch };

  const none = `${encode({ alg: "none", typ: ID_TYPE, kid: key.kid })}.${encode(claims)}.`;
  assert.equal(
    await refusal(verifyIdentityToken(none, options)),
    "unsupported_header",
  );

  // The classic confusion: HS256 with the public key as the HMAC secret,
  // which anyone can read from the JWKS.
  const hsInput = `${encode({ alg: "HS256", typ: ID_TYPE, kid: key.kid })}.${encode(claims)}`;
  const publicPem = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: key.x, y: key.y },
    format: "jwk",
  })
    .export({ format: "pem", type: "spki" })
    .toString();
  const hs = `${hsInput}.${createHmac("sha256", publicPem).update(hsInput).digest("base64url")}`;
  assert.equal(
    await refusal(verifyIdentityToken(hs, options)),
    "unsupported_header",
  );

  for (const extra of [
    { jku: "https://evil.example/jwks" },
    { jwk: { kty: "EC", crv: "P-256", x: key.x, y: key.y } },
    { x5u: "https://evil.example/cert" },
    { x5c: ["MIIB"] },
    { crit: ["exp"] },
  ]) {
    const token = signToken(
      key,
      { alg: "ES256", typ: ID_TYPE, kid: key.kid, ...extra },
      claims,
    );
    assert.equal(
      await refusal(verifyIdentityToken(token, options)),
      "unsupported_header",
      Object.keys(extra)[0],
    );
  }
  // Refused before any key was looked up.
  assert.equal(calls.length, 0);
});

test("only raw 64-byte signatures are accepted: DER and a tampered payload are refused", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch } = fakeFetch(() => jwks(key));
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch };
  const header = { alg: "ES256", typ: ID_TYPE, kid: key.kid };

  const der = signToken(key, header, identityClaims(iss), "der");
  assert.equal(
    await refusal(verifyIdentityToken(der, options)),
    "bad_signature",
  );

  const good = signToken(key, header, identityClaims(iss));
  const [h, , s] = good.split(".");
  const forged = `${h}.${encode(identityClaims(iss, { sub: randomUUID() }))}.${s}`;
  assert.equal(
    await refusal(verifyIdentityToken(forged, options)),
    "bad_signature",
  );

  const otherKey = makeKey(key.kid);
  const wrongKey = signToken(otherKey, header, identityClaims(iss));
  assert.equal(
    await refusal(verifyIdentityToken(wrongKey, options)),
    "bad_signature",
  );

  assert.equal(
    await refusal(verifyIdentityToken("not.a.token!", options)),
    "malformed",
  );
  assert.equal(
    await refusal(verifyIdentityToken("two.parts", options)),
    "malformed",
  );
});

test("audience, type, issuer and nonce must all be this app's, and the scope must include identify", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch } = fakeFetch(() => jwks(key));
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch };
  const header = { alg: "ES256", typ: ID_TYPE, kid: key.kid };

  const otherApp = signToken(
    key,
    header,
    identityClaims(iss, { aud: randomUUID() }),
  );
  assert.equal(
    await refusal(verifyIdentityToken(otherApp, options)),
    "wrong_audience",
  );

  const eventAsIdentity = signToken(
    key,
    { ...header, typ: EVENT_TYPE },
    identityClaims(iss),
  );
  assert.equal(
    await refusal(verifyIdentityToken(eventAsIdentity, options)),
    "wrong_type",
  );

  const otherIssuer = signToken(
    key,
    header,
    identityClaims("https://uloggd.example"),
  );
  assert.equal(
    await refusal(verifyIdentityToken(otherIssuer, options)),
    "wrong_issuer",
  );

  const otherNonce = signToken(
    key,
    header,
    identityClaims(iss, { nonce: "another-nonce-0123456789" }),
  );
  assert.equal(
    await refusal(verifyIdentityToken(otherNonce, options)),
    "nonce_mismatch",
  );

  // An identity token without the identify scope is not one (identity docs,
  // rule 9), whatever else it carries.
  for (const scope of ["", "profile", "identifyx"]) {
    const unscoped = signToken(key, header, identityClaims(iss, { scope }));
    assert.equal(
      await refusal(verifyIdentityToken(unscoped, options)),
      "malformed",
      scope,
    );
  }
  const wider = signToken(
    key,
    header,
    identityClaims(iss, { scope: "identify profile" }),
  );
  assert.deepEqual((await verifyIdentityToken(wider, options)).scopes, [
    "identify",
    "profile",
  ]);
});

test("expired, not yet valid and issued too long ago are refused, within 60 s of skew", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch } = fakeFetch(() => jwks(key));
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch };
  const header = { alg: "ES256", typ: ID_TYPE, kid: key.kid };
  const now = Math.floor(Date.now() / 1000);

  const expired = signToken(
    key,
    header,
    identityClaims(iss, { iat: now - 400, exp: now - 100 }),
  );
  assert.equal(await refusal(verifyIdentityToken(expired, options)), "expired");

  // Within the skew it still passes.
  const justExpired = signToken(
    key,
    header,
    identityClaims(iss, { iat: now - 330, exp: now - 30 }),
  );
  assert.equal(
    (await verifyIdentityToken(justExpired, options)).nickname,
    "Brisa Veloz 42",
  );

  const future = signToken(
    key,
    header,
    identityClaims(iss, { iat: now + 120, exp: now + 420 }),
  );
  assert.equal(
    await refusal(verifyIdentityToken(future, options)),
    "not_yet_valid",
  );

  // A long-lived token (a signer bug, or a stolen key) is still capped by age.
  const old = signToken(
    key,
    header,
    identityClaims(iss, { iat: now - 400, exp: now + 3600 }),
  );
  assert.equal(await refusal(verifyIdentityToken(old, options)), "too_old");
});

test("an unknown kid is refused, mock tokens need allowMock, and test mode can be refused", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch } = fakeFetch(() => jwks(key));
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch };

  const unknown = signToken(
    key,
    { alg: "ES256", typ: ID_TYPE, kid: "arc-1999-01" },
    identityClaims(iss),
  );
  assert.equal(
    await refusal(verifyIdentityToken(unknown, options)),
    "unknown_key",
  );

  const mock = signToken(
    key,
    { alg: "ES256", typ: ID_TYPE, kid: key.kid },
    identityClaims("mock"),
  );
  assert.equal(
    await refusal(verifyIdentityToken(mock, options)),
    "mock_refused",
  );
  // allowMock takes the key only from a mock kid, never from the JWKS.
  assert.equal(
    await refusal(verifyIdentityToken(mock, { ...options, allowMock: true })),
    "unknown_key",
  );

  const test = signToken(
    key,
    { alg: "ES256", typ: ID_TYPE, kid: key.kid },
    identityClaims(iss, { mode: "test" }),
  );
  assert.equal((await verifyIdentityToken(test, options)).mode, "test");
  assert.equal(
    await refusal(
      verifyIdentityToken(test, { ...options, allowTestMode: false }),
    ),
    "test_refused",
  );
});

test("keys come only from uloggd.com or a loopback test server", async () => {
  const key = makeKey();
  const claims = identityClaims("https://uloggd.com");
  const token = signToken(
    key,
    { alg: "ES256", typ: ID_TYPE, kid: key.kid },
    claims,
  );
  const { fetch, calls } = fakeFetch(() => jwks(key));
  for (const jwksUrl of [
    "https://evil.example/api/v1/arcade/jwks",
    "http://uloggd.com/api/v1/arcade/jwks",
    "https://uloggd-atlas.squareweb.app/api/v1/arcade/jwks",
    "https://uloggd.com.evil.example/jwks",
    "https://user:pass@uloggd.com/api/v1/arcade/jwks",
    "not a url",
  ])
    assert.equal(
      await refusal(
        verifyIdentityToken(token, {
          appId: APP,
          nonce: NONCE,
          jwksUrl,
          fetch,
        }),
      ),
      "jwks_unavailable",
      jwksUrl,
    );
  assert.equal(
    await refusal(
      verifyIdentityToken(token, {
        appId: APP,
        nonce: NONCE,
        jwksUrl: "http://localhost:3100/api/v1/arcade/jwks",
        issuer: "https://evil.example",
        fetch,
      }),
    ),
    "jwks_unavailable",
  );
  assert.equal(calls.length, 0);
});

test("a JWKS that cannot be read gives jwks_unavailable, and an expired one is never reused", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-10-13T12:00:00Z"),
  });
  const key = makeKey();
  const { jwksUrl, iss } = site();
  let status = 200;
  const { fetch, calls } = fakeFetch(() => jwks(key));
  const failing: FetchLike = async (url, init) => {
    const response = await fetch(url, init);
    return { ...response, status };
  };
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch: failing };
  const header = { alg: "ES256", typ: ID_TYPE, kid: key.kid };

  await verifyIdentityToken(
    signToken(key, header, identityClaims(iss)),
    options,
  );
  status = 503;
  t.mock.timers.tick(301_000);
  assert.equal(
    await refusal(
      verifyIdentityToken(signToken(key, header, identityClaims(iss)), options),
    ),
    "jwks_unavailable",
  );
  assert.equal(calls.length, 2);
});

test("a failing JWKS is asked again only after a pause, so forged tokens cannot each cost a request", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-10-13T12:00:00Z"),
  });
  const key = makeKey();
  const { jwksUrl, iss } = site();
  let status = 503;
  const { fetch, calls } = fakeFetch(() => jwks(key));
  const failing: FetchLike = async (url, init) => ({
    ...(await fetch(url, init)),
    status,
  });
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch: failing };
  // A made-up kid: the header and iss are unsigned, so anyone can send these.
  const forged = () =>
    signToken(
      key,
      { alg: "ES256", typ: ID_TYPE, kid: `arc-2026-10-${calls.length}x` },
      identityClaims(iss),
    );

  for (let i = 0; i < 5; i++)
    assert.equal(
      await refusal(verifyIdentityToken(forged(), options)),
      "jwks_unavailable",
    );
  assert.equal(calls.length, 1, "one request while the JWKS is failing");

  t.mock.timers.tick(10_000);
  status = 200;
  const real = signToken(
    key,
    { alg: "ES256", typ: ID_TYPE, kid: key.kid },
    identityClaims(iss),
  );
  await verifyIdentityToken(real, options);
  assert.equal(calls.length, 2, "asked again after the pause, and recovered");
});

test("the JWKS cache lasts the response's max-age, capped at 5 minutes whatever the headers say", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-10-13T12:00:00Z"),
  });
  const key = makeKey();
  const header = { alg: "ES256", typ: ID_TYPE, kid: key.kid };

  const long = site();
  const year = fakeFetch(() => jwks(key), {
    cacheControl: "public, max-age=31536000",
  });
  const longOptions = {
    appId: APP,
    nonce: NONCE,
    jwksUrl: long.jwksUrl,
    fetch: year.fetch,
  };
  await verifyIdentityToken(
    signToken(key, header, identityClaims(long.iss)),
    longOptions,
  );
  t.mock.timers.tick(299_000);
  await verifyIdentityToken(
    signToken(key, header, identityClaims(long.iss)),
    longOptions,
  );
  assert.equal(year.calls.length, 1, "fresh within 5 minutes");
  t.mock.timers.tick(2_000);
  await verifyIdentityToken(
    signToken(key, header, identityClaims(long.iss)),
    longOptions,
  );
  assert.equal(
    year.calls.length,
    2,
    "refetched after 5 minutes despite max-age of a year",
  );

  const short = site();
  const minute = fakeFetch(() => jwks(key), { cacheControl: "max-age=60" });
  const shortOptions = {
    appId: APP,
    nonce: NONCE,
    jwksUrl: short.jwksUrl,
    fetch: minute.fetch,
  };
  await verifyIdentityToken(
    signToken(key, header, identityClaims(short.iss)),
    shortOptions,
  );
  t.mock.timers.tick(61_000);
  await verifyIdentityToken(
    signToken(key, header, identityClaims(short.iss)),
    shortOptions,
  );
  assert.equal(minute.calls.length, 2, "a shorter max-age is honoured");
});

test("an unknown kid refetches the JWKS at most once a minute, which picks up a rotated key", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-10-13T12:00:00Z"),
  });
  const current = makeKey("arc-2026-10");
  const next = makeKey("arc-2027-04");
  const { jwksUrl, iss } = site();
  let published = [current];
  const { fetch, calls } = fakeFetch(() => jwks(...published));
  const options = { appId: APP, nonce: NONCE, jwksUrl, fetch };
  const sign = (key: KeyEntry, kid = key.kid) =>
    signToken(key, { alg: "ES256", typ: ID_TYPE, kid }, identityClaims(iss));

  await verifyIdentityToken(sign(current), options);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(61_000);

  // The new key is published; the first token signed with it refetches.
  published = [current, next];
  await verifyIdentityToken(sign(next), options);
  assert.equal(calls.length, 2);

  // Made-up kids do not each cost a request.
  assert.equal(
    await refusal(verifyIdentityToken(sign(next, "arc-made-up-1"), options)),
    "unknown_key",
  );
  assert.equal(
    await refusal(verifyIdentityToken(sign(next, "arc-made-up-2"), options)),
    "unknown_key",
  );
  assert.equal(calls.length, 2);
  t.mock.timers.tick(60_000);
  assert.equal(
    await refusal(verifyIdentityToken(sign(next, "arc-made-up-3"), options)),
    "unknown_key",
  );
  assert.equal(calls.length, 3);
});

test("event tokens verify, carry a nickname only when it changed, and never come from the mock", async () => {
  const key = makeKey();
  const { jwksUrl, iss } = site();
  const { fetch } = fakeFetch(() => jwks(key));
  const options = { appId: APP, jwksUrl, fetch };
  const header = { alg: "ES256", typ: EVENT_TYPE, kid: key.kid };

  const revoked = eventClaims(iss);
  assert.deepEqual(
    await verifyEventToken(signToken(key, header, revoked), options),
    {
      subject: revoked.sub,
      event: "grant_revoked",
      id: revoked.jti,
      issuedAt: new Date(revoked.iat * 1000),
    },
  );

  const renamed = eventClaims(iss, {
    event: "nickname_changed",
    nickname: "Novo Nome",
  });
  assert.equal(
    (await verifyEventToken(signToken(key, header, renamed), options)).nickname,
    "Novo Nome",
  );

  const stray = eventClaims(iss, {
    event: "account_deleted",
    nickname: "Leaked",
  });
  assert.equal(
    await refusal(verifyEventToken(signToken(key, header, stray), options)),
    "malformed",
  );

  const unknownEvent = eventClaims(iss, { event: "profile_viewed" });
  assert.equal(
    await refusal(
      verifyEventToken(signToken(key, header, unknownEvent), options),
    ),
    "malformed",
  );

  const identity = signToken(
    key,
    { ...header, typ: ID_TYPE },
    identityClaims(iss),
  );
  assert.equal(
    await refusal(verifyEventToken(identity, options)),
    "wrong_type",
  );

  const mock = signToken(key, header, eventClaims("mock"));
  assert.equal(await refusal(verifyEventToken(mock, options)), "mock_refused");

  const otherApp = signToken(
    key,
    header,
    eventClaims(iss, { aud: randomUUID() }),
  );
  assert.equal(
    await refusal(verifyEventToken(otherApp, options)),
    "wrong_audience",
  );
});
