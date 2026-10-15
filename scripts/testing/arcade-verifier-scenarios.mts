import { isDeepStrictEqual } from "node:util";

/**
 * The cases an Arcade token verifier must answer exactly as the Node one in
 * packages/arcade-sdk/src/server/jwt.ts answers them. The Python, Go and C#
 * examples in packages/arcade-sdk/examples run them through
 * arcade-verifier-conformance.mts; Node itself runs them in
 * tests/unit/packages/arcade-sdk/verifier-scenarios.test.mts, which is what
 * makes every expectation below Node's behaviour rather than a guess.
 *
 * Pure on purpose: nothing here imports the SDK or anything server-only.
 * Tokens come from the signer the caller passes in, uloggd's own
 * signArcadeToken in the harness and a copy of it in the unit test, and the
 * JWKS from whatever serves it there (a loopback server, or a fake fetch).
 *
 * A scenario is one verifier with a fake clock, driven step by step. Each
 * token is built when its step runs, from that clock, and each step that
 * verifies also says how many times the scenario's JWKS must have been
 * requested by then, so caching is held to the same rules as the answers.
 * A scenario that fetches has a single verifier: Node keeps its key sets per
 * URL for the life of the process, and each scenario has its own URL.
 */

export const ID_TYP = "uloggd-arcade-id+jwt";
export const EVENT_TYP = "uloggd-arcade-event+jwt";
export type TokenType = typeof ID_TYP | typeof EVENT_TYP;
export const ISSUER = "https://uloggd.com";
export const APP_ID = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
/** Where every scenario's clock starts: 2026-10-13, in Unix seconds. */
export const NOW = 1_791_860_000;
export const NONCE = "server-nonce-0123456789";
export const DATA_EVENTS = [
  "grant_revoked",
  "grant_forgotten",
  "nickname_changed",
  "account_deleted",
] as const;

/** The refusal codes of errors.ts; the unit test checks this list against it. */
export const TOKEN_ERROR_CODES = [
  "malformed",
  "unsupported_header",
  "unknown_key",
  "bad_signature",
  "wrong_type",
  "wrong_issuer",
  "wrong_audience",
  "expired",
  "not_yet_valid",
  "too_old",
  "nonce_mismatch",
  "mock_refused",
  "test_refused",
  "jwks_unavailable",
] as const;
export type TokenErrorCode = (typeof TOKEN_ERROR_CODES)[number];

/** What uloggd serves today for its JWKS. */
export const DEFAULT_CACHE_CONTROL =
  "public, max-age=300, stale-while-revalidate=60";

/**
 * The keys a scenario signs with: `a` and `b` are uloggd's (in its signer
 * and its JWKS), `x` is a stranger's that claims `a`'s kid, `m` is the
 * SDK mock's, named by its own kid.
 */
export type KeyName = "a" | "b" | "x" | "m";
export type UloggdKey = "a" | "b";
export const KIDS: Record<UloggdKey, string> = {
  a: "arc-2026-10-a",
  b: "arc-2026-10-b",
};

export interface ScenarioSigner {
  /** Signs as signArcadeToken does, with the key `useKeys` made the signing one. */
  issue(typ: TokenType, claims: Record<string, unknown>): string;
  /** Gives uloggd's signer its keys: the one that signs, and those only published. */
  useKeys(sign: UloggdKey, verify: UloggdKey[]): void;
  /** ES256 over the input's bytes with a named key: raw r||s, or DER. */
  es256(
    key: KeyName,
    input: string,
    encoding?: "ieee-p1363" | "der",
  ): Uint8Array;
  /** ES384 with a P-384 key of the signer's own, raw r||s. */
  es384(input: string): Uint8Array;
  /** HMAC-SHA256 of the input, keyed with the text. */
  hs256(secret: string, input: string): Uint8Array;
  /** A named key's public half: base64url coordinates and the SPKI PEM. */
  publicKey(key: KeyName): { x: string; y: string; pem: string };
  /** The P-384 key's public coordinates, for a JWKS entry on the wrong curve. */
  p384PublicKey(): { x: string; y: string };
}

export interface StepContext {
  signer: ScenarioSigner;
  /** The scenario's fake clock, in seconds; it may carry a fraction. */
  now: number;
  /** This scenario's JWKS URL, and the origin it is served from. */
  jwksUrl: string;
  origin: string;
}

export type Outcome =
  { ok: Record<string, unknown> } | { error: TokenErrorCode | "config" };
export type Expectation = Outcome | ((ctx: StepContext) => Outcome);

export interface ConfigOverrides {
  appId?: string;
  /** Another JWKS URL than the scenario's own; null leaves the verifier's default. */
  jwksUrl?: string | null;
  /** https://uloggd.com unless given; null leaves the verifier's default, the JWKS origin. */
  issuer?: string | null;
  allowMock?: boolean;
  allowTestMode?: boolean;
  /** null leaves the verifier's default of 60. */
  clockSkewSeconds?: number | null;
}

export interface JwksState {
  /** Published as uloggd's arcadeJwks() publishes them. Default ["a"]. */
  keys?: KeyName[];
  /** Entries of the caller's own instead of `keys`. */
  entries?: (ctx: StepContext) => unknown[];
  /** A raw body instead of a key set. */
  body?: (ctx: StepContext) => string;
  status?: number;
  /** One header, several, or none at all (null). */
  cacheControl?: string | string[] | null;
  /** Answer 302 to another path of the scenario, which must never be asked. */
  redirect?: boolean;
}

/** What the JWKS answers, resolved from a JwksState. */
export interface JwksResponse {
  status: number;
  cacheControl: string[];
  body: string;
  redirect: boolean;
}

export type Step =
  | { op: "new"; config?: ConfigOverrides; expect?: "config" }
  | { op: "advance"; seconds: number }
  | { op: "jwks-state"; state: JwksState }
  | { op: "key-set"; sign: UloggdKey; verify?: UloggdKey[] }
  | {
      op: "identity";
      label: string;
      token: (ctx: StepContext) => string;
      nonce?: string;
      expect: Expectation;
      requests: number;
    }
  | {
      op: "event";
      label: string;
      token: (ctx: StepContext) => string;
      expect: Expectation;
      requests: number;
    };

export interface Scenario {
  /** Lowercase letters, digits and dashes: it is part of the JWKS URL. */
  name: string;
  steps: Step[];
}

/** The JSON lines a conformance runner reads, one per line. */
export type RunnerRequest =
  | {
      op: "new";
      appId: string;
      jwksUrl: string | null;
      issuer: string | null;
      allowMock: boolean;
      allowTestMode: boolean;
      clockSkewSeconds: number | null;
      now: number;
    }
  | { op: "advance"; seconds: number }
  | { op: "identity"; token: string; nonce: string }
  | { op: "event"; token: string };

/** And what it answers, one line each. */
export type RunnerReply =
  | { ok: true | Record<string, unknown> }
  | { error: string }
  | { crash: string };

export interface RunnerTarget {
  send(request: RunnerRequest): Promise<RunnerReply>;
}

export interface JwksControl {
  locate(scenario: string): { jwksUrl: string; origin: string };
  serve(scenario: string, response: JwksResponse): void;
  /** Requests for the scenario's JWKS so far. */
  requests(scenario: string): number;
  /** Requests for anything else under the scenario, such as a redirect's target. */
  strays(scenario: string): number;
}

export type ScenarioResult =
  | { passed: true; steps: number; codes: string[] }
  | {
      passed: false;
      step: number;
      label: string;
      expected: unknown;
      received: unknown;
    };

// ---------------------------------------------------------------------------
// Tokens

const B64U = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** The order of P-256, for signatures with r or s out of range and the malleated twin. */
const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const b64 = (value: Uint8Array | string) =>
  Buffer.from(value).toString("base64url");
const toBytes32 = (value: bigint) =>
  Uint8Array.from(Buffer.from(value.toString(16).padStart(64, "0"), "hex"));
const fromBytes = (bytes: Uint8Array) =>
  BigInt(`0x${Buffer.from(bytes).toString("hex") || "0"}`);
const concat = (...parts: Uint8Array[]) =>
  Uint8Array.from(Buffer.concat(parts));

const SUB = "4f1c2b7e-8a9d-4c3b-b1e2-0f9a8b7c6d5e";
const IID = "0b7e9a31-2c4d-4e5f-8a6b-7c8d9e0f1a2b";
const JTI = "9d2e5f60-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const EVENT_JTI = "5a0b13c4-6d7e-4f80-9a1b-2c3d4e5f6a7b";
const NICKNAME = "Brisa Veloz 42";

const whole = (ctx: StepContext) => Math.floor(ctx.now);

function idClaims(ctx: StepContext, overrides: Record<string, unknown> = {}) {
  const iat = whole(ctx);
  return {
    aud: APP_ID,
    sub: SUB,
    nickname: NICKNAME,
    scope: "identify",
    iid: IID,
    mode: "live",
    nonce: NONCE,
    iat,
    exp: iat + 300,
    jti: JTI,
    ...overrides,
  };
}

function eventClaims(
  ctx: StepContext,
  overrides: Record<string, unknown> = {},
) {
  const iat = whole(ctx);
  return {
    aud: APP_ID,
    sub: SUB,
    event: "grant_revoked",
    iat,
    exp: iat + 604_800,
    jti: EVENT_JTI,
    ...overrides,
  };
}

function mockKid(ctx: StepContext, key: KeyName = "m"): string {
  const { x, y } = ctx.signer.publicKey(key);
  return `mock-${b64(concat(Uint8Array.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")))}`;
}

function kidOf(ctx: StepContext, key: KeyName): string {
  if (key === "m") return mockKid(ctx);
  return key === "b" ? KIDS.b : KIDS.a;
}

/** uloggd's own signer, with identity claims and these changes. */
const issuedId =
  (overrides: Record<string, unknown> = {}) =>
  (ctx: StepContext) =>
    ctx.signer.issue(ID_TYP, idClaims(ctx, overrides));

/** uloggd's own signer, with event claims and these changes. */
const issuedEvent =
  (overrides: Record<string, unknown> = {}) =>
  (ctx: StepContext) =>
    ctx.signer.issue(EVENT_TYP, eventClaims(ctx, overrides));

/**
 * A token made by hand, for everything uloggd's signer refuses to make. The
 * header and payload are built the way identity-keys.ts builds them unless
 * the case replaces them; an `undefined` claim is left out.
 */
interface Hand {
  typ?: string;
  header?: Record<string, unknown>;
  headerText?: string;
  headerBytes?: Uint8Array;
  claims?: Record<string, unknown>;
  /** Rewrites the payload's JSON text before it is encoded. */
  claimsText?: (text: string) => string;
  key?: KeyName;
  kid?: string;
  /** Replaces the ES256 signature. */
  sign?: (input: string, ctx: StepContext) => Uint8Array;
  /** Rewrites the finished token. */
  mangle?: (token: string) => string;
}

function handMade(ctx: StepContext, hand: Hand): string {
  const typ = hand.typ ?? ID_TYP;
  const key = hand.key ?? "a";
  const kid = hand.kid ?? kidOf(ctx, key);
  const header = hand.headerBytes
    ? b64(hand.headerBytes)
    : b64(
        hand.headerText ??
          JSON.stringify(hand.header ?? { alg: "ES256", typ, kid }),
      );
  const base =
    typ === EVENT_TYP
      ? { ...eventClaims(ctx), iss: ISSUER }
      : { ...idClaims(ctx), iss: ISSUER };
  let text = JSON.stringify({ ...base, ...hand.claims });
  if (hand.claimsText) text = hand.claimsText(text);
  const input = `${header}.${b64(text)}`;
  const signature = hand.sign
    ? hand.sign(input, ctx)
    : ctx.signer.es256(key, input);
  const token = `${input}.${b64(signature)}`;
  return hand.mangle ? hand.mangle(token) : token;
}

const hand = (spec: Hand) => (ctx: StepContext) => handMade(ctx, spec);
const handEvent = (spec: Hand) => hand({ typ: EVENT_TYP, ...spec });

/** Replaces one of the token's three segments. */
const segment =
  (index: 0 | 1 | 2, change: (part: string) => string) => (token: string) => {
    const parts = token.split(".");
    parts[index] = change(parts[index]);
    return parts.join(".");
  };

/** A signature of the right key, with its r and s rewritten. */
const rewrite =
  (change: (r: bigint, s: bigint) => [bigint, bigint]) =>
  (input: string, ctx: StepContext) => {
    const good = ctx.signer.es256("a", input);
    const [r, s] = change(
      fromBytes(good.subarray(0, 32)),
      fromBytes(good.subarray(32)),
    );
    return concat(toBytes32(r), toBytes32(s));
  };

/** An identity token of exactly `length` characters, padded by an unused claim. */
function tokenOfLength(ctx: StepContext, length: number): string {
  for (let spaces = 0; spaces < 3; spaces++) {
    const headerText = JSON.stringify({
      alg: "ES256",
      typ: ID_TYP,
      kid: KIDS.a,
    }).replace(/}$/, `${" ".repeat(spaces)}}`);
    const header = b64(headerText);
    const base = { ...idClaims(ctx), iss: ISSUER };
    const fixed = header.length + 2 + 86;
    const unpadded = Buffer.byteLength(JSON.stringify({ ...base, pad: "" }));
    // The payload grows by 4 characters for every 3 bytes, so the right pad
    // is near this; a few either side cover the rounding.
    const guess = Math.floor(((length - fixed) * 3) / 4) - unpadded;
    for (let pad = Math.max(0, guess - 4); pad <= guess + 4; pad++) {
      const payload = b64(JSON.stringify({ ...base, pad: "p".repeat(pad) }));
      if (fixed + payload.length === length) {
        const input = `${header}.${payload}`;
        return `${input}.${b64(ctx.signer.es256("a", input))}`;
      }
    }
  }
  throw new Error(`no token of exactly ${length} characters`);
}

/**
 * A forged token whose payload is astral characters, each one code point,
 * two UTF-16 units and four UTF-8 bytes: where a verifier counts other units
 * than JavaScript's, its length refusal moves. Its header (alg none) is
 * refused as soon as it is read.
 */
function astralToken(characters: number): string {
  const header = b64(JSON.stringify({ alg: "none", typ: ID_TYP, kid: KIDS.a }));
  return `${header}.${"\u{1F600}".repeat(characters)}.${"A".repeat(86)}`;
}

// ---------------------------------------------------------------------------
// Expected answers

function identityResult(
  iat: number,
  changes: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    subject: SUB,
    nickname: NICKNAME,
    scopes: ["identify"],
    instanceId: IID,
    mode: "live",
    id: JTI,
    issuedAt: iat,
    expiresAt: iat + 300,
    ...changes,
  };
}

function eventResult(
  iat: number,
  event: string,
  nickname?: string,
): Record<string, unknown> {
  return {
    subject: SUB,
    event,
    ...(nickname === undefined ? {} : { nickname }),
    id: EVENT_JTI,
    issuedAt: iat,
  };
}

/** Accepted, with the default claims at the step's clock, and these changes. */
const accepted =
  (changes: Record<string, unknown> = {}, offset = 0) =>
  (ctx: StepContext): Outcome => ({
    ok: identityResult(whole(ctx) + offset, changes),
  });

const acceptedEvent =
  (event: string, nickname?: string, offset = 0) =>
  (ctx: StepContext): Outcome => ({
    ok: eventResult(whole(ctx) + offset, event, nickname),
  });

const refused = (code: TokenErrorCode): Outcome => ({ error: code });

function id(
  label: string,
  token: (ctx: StepContext) => string,
  expect: Expectation,
  requests: number,
  nonce = NONCE,
): Step {
  return { op: "identity", label, token, expect, requests, nonce };
}

function ev(
  label: string,
  token: (ctx: StepContext) => string,
  expect: Expectation,
  requests: number,
): Step {
  return { op: "event", label, token, expect, requests };
}

const fresh = (config?: ConfigOverrides): Step => ({ op: "new", config });
const configError = (config: ConfigOverrides): Step => ({
  op: "new",
  config,
  expect: "config",
});
const advance = (seconds: number): Step => ({ op: "advance", seconds });
const jwks = (state: JwksState): Step => ({ op: "jwks-state", state });

// ---------------------------------------------------------------------------
// JWKS bodies

function publishedEntry(ctx: StepContext, key: KeyName) {
  const { x, y } = ctx.signer.publicKey(key);
  return {
    kty: "EC",
    crv: "P-256",
    x,
    y,
    kid: kidOf(ctx, key),
    alg: "ES256",
    use: "sig",
  };
}

/** The scenario's JWKS answer for a state, defaults filled in. */
export function resolveJwks(state: JwksState, ctx: StepContext): JwksResponse {
  const body = state.body
    ? state.body(ctx)
    : JSON.stringify({
        keys: state.entries
          ? state.entries(ctx)
          : (state.keys ?? ["a"]).map((key) => publishedEntry(ctx, key)),
      });
  const header =
    state.cacheControl === undefined
      ? [DEFAULT_CACHE_CONTROL]
      : state.cacheControl === null
        ? []
        : typeof state.cacheControl === "string"
          ? [state.cacheControl]
          : state.cacheControl;
  return {
    status: state.status ?? 200,
    cacheControl: header,
    body,
    redirect: state.redirect === true,
  };
}

function paddedJwks(ctx: StepContext, size: number): string {
  const text = JSON.stringify({ keys: [publishedEntry(ctx, "a")] });
  return text + " ".repeat(size - Buffer.byteLength(text));
}

/** A key whose coordinates do not lie on P-256: (0, 1). */
const OFF_CURVE = {
  x: b64(new Uint8Array(32)),
  y: b64(concat(new Uint8Array(31), Uint8Array.of(1))),
};
/** An x of 2^256 - 1, beyond the field. */
const BEYOND_FIELD = b64(new Uint8Array(32).fill(0xff));

function filteredEntries(ctx: StepContext): unknown[] {
  const a = ctx.signer.publicKey("a");
  const b = ctx.signer.publicKey("b");
  const x = ctx.signer.publicKey("x");
  const p384 = ctx.signer.p384PublicKey();
  const ec = (kid: unknown, point: { x: string; y: string }) => ({
    kty: "EC",
    crv: "P-256",
    x: point.x,
    y: point.y,
    kid,
  });
  const entries: unknown[] = [
    // An invalid entry first does not take the kid from the valid one after it.
    { ...ec(KIDS.a, a), alg: "ES384" },
    { ...ec(KIDS.a, a), alg: "ES256", use: "sig" },
    { kty: "RSA", kid: "rsa", alg: "RS256", n: "sXch", e: "AQAB" },
    { ...ec("rs256", b), alg: "RS256" },
    { ...ec("enc", b), use: "enc" },
    { kty: "EC", crv: "P-384", x: p384.x, y: p384.y, kid: "p384" },
    ec("short-x", { x: b.x.slice(0, 42), y: b.y }),
    ec("off-curve", OFF_CURVE),
    ec("beyond-field", { x: BEYOND_FIELD, y: b.y }),
    { ...ec("null-alg", b), alg: null },
    // Neither alg nor use: both are optional.
    ec("bare", b),
    "not an entry",
    ec(7, b),
    // The first valid entry for a kid wins.
    ec("dup", x),
    ec("dup", b),
    { ...ec("lower-kty", b), kty: "ec" },
  ];
  while (entries.length < 20)
    entries.push({ kty: "oct", kid: `filler-${entries.length}` });
  // The 21st entry is never read.
  entries.push({ ...ec(KIDS.b, b), alg: "ES256", use: "sig" });
  return entries;
}

// ---------------------------------------------------------------------------
// The scenarios

const ID_HEADER = (kid: string = KIDS.a) => ({
  alg: "ES256",
  typ: ID_TYP,
  kid,
});

export const SCENARIOS: Scenario[] = [
  {
    name: "issued-identity",
    steps: [
      fresh(),
      id("a live token from uloggd's signer", issuedId(), accepted(), 1),
      id("the same again, from the cached key set", issuedId(), accepted(), 1),
      id(
        "a test-mode token",
        issuedId({ mode: "test" }),
        accepted({ mode: "test" }),
        1,
      ),
      id(
        "scope 'identify profile'",
        issuedId({ scope: "identify profile" }),
        accepted({ scopes: ["identify", "profile"] }),
        1,
      ),
      id(
        "a trailing space in the scope",
        issuedId({ scope: "identify " }),
        accepted(),
        1,
      ),
      id(
        "a leading space and a double space",
        issuedId({ scope: " identify  profile" }),
        accepted({ scopes: ["identify", "profile"] }),
        1,
      ),
      id(
        "a nickname beyond ASCII",
        issuedId({ nickname: "Brisa Veloz \u00e7\u00e3o \u{1f3ae}" }),
        accepted({ nickname: "Brisa Veloz \u00e7\u00e3o \u{1f3ae}" }),
        1,
      ),
      id(
        "unknown claims are ignored",
        issuedId({ extra: { nested: [1, 2, 3] } }),
        accepted(),
        1,
      ),
    ],
  },
  {
    name: "issued-events",
    steps: [
      fresh(),
      ev("grant_revoked", issuedEvent(), acceptedEvent("grant_revoked"), 1),
      ev(
        "grant_forgotten",
        issuedEvent({ event: "grant_forgotten" }),
        acceptedEvent("grant_forgotten"),
        1,
      ),
      ev(
        "nickname_changed",
        issuedEvent({ event: "nickname_changed", nickname: "Novo Nome" }),
        acceptedEvent("nickname_changed", "Novo Nome"),
        1,
      ),
      ev(
        "nickname_changed to an empty nickname",
        issuedEvent({ event: "nickname_changed", nickname: "" }),
        acceptedEvent("nickname_changed", ""),
        1,
      ),
      ev(
        "account_deleted",
        issuedEvent({ event: "account_deleted" }),
        acceptedEvent("account_deleted"),
        1,
      ),
      ev(
        "nonce, scope and mode mean nothing to an event",
        issuedEvent({ nonce: NONCE, scope: "identify", mode: "test" }),
        acceptedEvent("grant_revoked"),
        1,
      ),
    ],
  },
  {
    name: "forged-algorithms",
    steps: [
      fresh(),
      id(
        "alg none with an empty signature",
        hand({
          header: { alg: "none", typ: ID_TYP, kid: KIDS.a },
          mangle: segment(2, () => ""),
        }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "HS256 keyed with the public key's PEM",
        hand({
          header: { alg: "HS256", typ: ID_TYP, kid: KIDS.a },
          sign: (input, ctx) =>
            ctx.signer.hs256(ctx.signer.publicKey("a").pem, input),
        }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "ES384",
        hand({
          header: { alg: "ES384", typ: ID_TYP, kid: KIDS.a },
          sign: (input, ctx) => ctx.signer.es384(input),
        }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "es256 in lowercase",
        hand({ header: { alg: "es256", typ: ID_TYP, kid: KIDS.a } }),
        refused("unsupported_header"),
        0,
      ),
      ev(
        "alg none on an event",
        handEvent({
          header: { alg: "none", typ: EVENT_TYP, kid: KIDS.a },
          mangle: segment(2, () => ""),
        }),
        refused("unsupported_header"),
        0,
      ),
    ],
  },
  {
    name: "extra-header-members",
    steps: [
      fresh(),
      ...(
        [
          ["jku", "https://evil.example/jwks"],
          ["jwk", { kty: "EC", crv: "P-256", x: "x", y: "y" }],
          ["x5u", "https://evil.example/cert"],
          ["x5c", ["MIIB"]],
          ["crit", ["exp"]],
          ["cty", "JWT"],
        ] as const
      ).map(([member, value]) =>
        id(
          `a ${member} member`,
          hand({ header: { ...ID_HEADER(), [member]: value } }),
          refused("unsupported_header"),
          0,
        ),
      ),
    ],
  },
  {
    name: "header-shape",
    steps: [
      fresh(),
      id(
        "ALG instead of alg",
        hand({ header: { ALG: "ES256", typ: ID_TYP, kid: KIDS.a } }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "kid as a number",
        hand({ header: { alg: "ES256", typ: ID_TYP, kid: 1 } }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "kid null",
        hand({ header: { alg: "ES256", typ: ID_TYP, kid: null } }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "no typ",
        hand({ header: { alg: "ES256", kid: KIDS.a } }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "no kid",
        hand({ header: { alg: "ES256", typ: ID_TYP } }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "an empty header object",
        hand({ header: {} }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "typ as a number",
        hand({ header: { alg: "ES256", typ: 1, kid: KIDS.a } }),
        refused("wrong_type"),
        0,
      ),
      id(
        "a header that is an array",
        hand({ headerText: "[]" }),
        refused("malformed"),
        0,
      ),
      id(
        "a header that is null",
        hand({ headerText: "null" }),
        refused("malformed"),
        0,
      ),
      id(
        "a header that is a string",
        hand({ headerText: '"ES256"' }),
        refused("malformed"),
        0,
      ),
      id(
        "a header that is not JSON",
        hand({ headerText: '{"alg":"ES256",' }),
        refused("malformed"),
        0,
      ),
      id(
        "an empty header segment",
        hand({ mangle: segment(0, () => "") }),
        refused("malformed"),
        0,
      ),
      id(
        "a header that is not UTF-8",
        hand({
          headerBytes: concat(
            Buffer.from(`{"alg":"ES256","typ":"${ID_TYP}","kid":"`),
            Uint8Array.of(0xff, 0xfe),
            Buffer.from('"}'),
          ),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "an encoded surrogate in the header",
        hand({
          headerBytes: concat(
            Buffer.from(`{"alg":"ES256","typ":"${ID_TYP}","kid":"`),
            Uint8Array.of(0xed, 0xa0, 0x80),
            Buffer.from('"}'),
          ),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "NaN in the header",
        hand({ headerText: `{"alg":"ES256","typ":"${ID_TYP}","kid":NaN}` }),
        refused("malformed"),
        0,
      ),
      id(
        "a duplicate alg: the last one, none, counts",
        hand({
          headerText: `{"alg":"ES256","typ":"${ID_TYP}","kid":"${KIDS.a}","alg":"none"}`,
        }),
        refused("unsupported_header"),
        0,
      ),
      id(
        "a duplicate alg: the last one, ES256, counts",
        hand({
          headerText: `{"alg":"none","typ":"${ID_TYP}","kid":"${KIDS.a}","alg":"ES256"}`,
        }),
        accepted(),
        1,
      ),
      id(
        "a UTF-8 byte order mark before the header, which TextDecoder drops",
        hand({
          headerBytes: concat(
            Uint8Array.of(0xef, 0xbb, 0xbf),
            Buffer.from(JSON.stringify(ID_HEADER())),
          ),
        }),
        accepted(),
        1,
      ),
      id(
        "whitespace and escapes in the header JSON",
        hand({
          headerText: `{ "alg" : "ES\\u0032\\u00356" ,\n\t"typ":"${ID_TYP}", "kid":"${KIDS.a}" }\r\n`,
        }),
        accepted(),
        1,
      ),
    ],
  },
  {
    name: "segment-encoding",
    steps: [
      fresh(),
      id(
        "padding on the header",
        hand({ mangle: segment(0, (part) => `${part}=`) }),
        refused("malformed"),
        0,
      ),
      id(
        "a + in the payload",
        hand({ mangle: segment(1, (part) => `+${part.slice(1)}`) }),
        refused("malformed"),
        0,
      ),
      id(
        "a / in the signature",
        hand({ mangle: segment(2, (part) => `/${part.slice(1)}`) }),
        refused("malformed"),
        0,
      ),
      id(
        "a space inside the header",
        hand({
          mangle: segment(0, (part) => `${part.slice(0, 4)} ${part.slice(4)}`),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "a newline inside the payload",
        hand({
          mangle: segment(1, (part) => `${part.slice(0, 8)}\n${part.slice(8)}`),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "a carriage return inside the signature",
        hand({
          mangle: segment(2, (part) => `${part.slice(0, 8)}\r${part.slice(8)}`),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "a header of length 1 modulo 4",
        hand({
          mangle: segment(
            0,
            (part) => part + "A".repeat((1 - (part.length % 4) + 4) % 4 || 4),
          ),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "a signature of length 1 modulo 4",
        hand({ mangle: segment(2, (part) => `${part}AAA`) }),
        refused("malformed"),
        0,
      ),
      id(
        "two parts",
        hand({ mangle: (token) => token.split(".").slice(0, 2).join(".") }),
        refused("malformed"),
        0,
      ),
      id(
        "four parts",
        hand({ mangle: (token) => `${token}.` }),
        refused("malformed"),
        0,
      ),
      id("an empty token", () => "", refused("malformed"), 0),
      id(
        "whitespace around the token",
        hand({ mangle: (token) => ` ${token}\n` }),
        refused("malformed"),
        0,
      ),
      // A regular expression's $ also matches before a final newline in
      // Python and .NET; JavaScript's does not.
      id(
        "a newline after the token",
        hand({ mangle: (token) => `${token}\n` }),
        refused("malformed"),
        0,
      ),
      id(
        "NaN in the payload",
        hand({ claimsText: (text) => text.replace(/}$/, ',"x":NaN}') }),
        refused("malformed"),
        0,
      ),
      id(
        "Infinity in the payload",
        hand({ claimsText: (text) => text.replace(/}$/, ',"x":-Infinity}') }),
        refused("malformed"),
        0,
      ),
      id(
        "a payload that is an array",
        hand({ claimsText: () => "[]" }),
        refused("malformed"),
        0,
      ),
      id(
        "a payload that is not UTF-8",
        hand({
          mangle: segment(1, () => b64(Uint8Array.of(0x7b, 0xc3, 0x28, 0x7d))),
        }),
        refused("malformed"),
        0,
      ),
      id(
        "a token of 8193 characters",
        (ctx) => tokenOfLength(ctx, 8193),
        refused("malformed"),
        0,
      ),
      id(
        "a token of 8192 characters",
        (ctx) => tokenOfLength(ctx, 8192),
        accepted(),
        1,
      ),
      // The limit counts UTF-16 units, as JavaScript's length does: 4500
      // astral characters are 9000 units, too long, though 4500 code points.
      id(
        "4500 astral characters: 9000 UTF-16 units",
        () => astralToken(4500),
        refused("malformed"),
        1,
      ),
      // 3000 are 6000 units, within the limit though 12000 UTF-8 bytes, so
      // the refusal is the header's.
      id(
        "3000 astral characters: 6000 UTF-16 units",
        () => astralToken(3000),
        refused("unsupported_header"),
        1,
      ),
      id(
        "non-zero padding bits in the signature's last character, which base64 ignores",
        hand({
          mangle: segment(2, (part) => {
            const last = B64U.indexOf(part[part.length - 1]);
            return part.slice(0, -1) + B64U[last + 1];
          }),
        }),
        accepted(),
        1,
      ),
      id(
        "an unused number too large for a double",
        hand({ claimsText: (text) => text.replace(/}$/, ',"x":1e400}') }),
        accepted(),
        1,
      ),
      id(
        "an unused 5000-digit integer",
        hand({
          claimsText: (text) => text.replace(/}$/, `,"x":${"9".repeat(5000)}}`),
        }),
        accepted(),
        1,
      ),
      id(
        "a duplicate claim: the last one counts",
        hand({
          claimsText: (text) => text.replace(/^{/, `{"aud":"another-app",`),
        }),
        accepted(),
        1,
      ),
    ],
  },
  {
    name: "signatures",
    steps: [
      fresh(),
      id(
        "a DER signature",
        hand({ sign: (input, ctx) => ctx.signer.es256("a", input, "der") }),
        refused("bad_signature"),
        0,
      ),
      id(
        "63 bytes",
        hand({
          sign: (input, ctx) => ctx.signer.es256("a", input).subarray(0, 63),
        }),
        refused("bad_signature"),
        0,
      ),
      id(
        "65 bytes",
        hand({
          sign: (input, ctx) =>
            concat(ctx.signer.es256("a", input), Uint8Array.of(0)),
        }),
        refused("bad_signature"),
        0,
      ),
      id(
        "an empty signature",
        hand({ mangle: segment(2, () => "") }),
        refused("bad_signature"),
        0,
      ),
      id(
        "64 zero bytes",
        hand({ sign: () => new Uint8Array(64) }),
        refused("bad_signature"),
        1,
      ),
      id(
        "r equal to the curve order",
        hand({ sign: rewrite((_r, s) => [P256_N, s]) }),
        refused("bad_signature"),
        1,
      ),
      id(
        "r of 2^256 - 1",
        hand({ sign: rewrite((_r, s) => [2n ** 256n - 1n, s]) }),
        refused("bad_signature"),
        1,
      ),
      id(
        "s of zero",
        hand({ sign: rewrite((r) => [r, 0n]) }),
        refused("bad_signature"),
        1,
      ),
      id(
        "s equal to the curve order",
        hand({ sign: rewrite((r) => [r, P256_N]) }),
        refused("bad_signature"),
        1,
      ),
      id(
        "r and s swapped",
        hand({ sign: rewrite((r, s) => [s, r]) }),
        refused("bad_signature"),
        1,
      ),
      id(
        "the malleated twin (r, n - s), which ECDSA accepts as Node does",
        hand({ sign: rewrite((r, s) => [r, P256_N - s]) }),
        accepted(),
        1,
      ),
      id(
        "a payload changed after signing",
        (ctx) => {
          const good = issuedId()(ctx).split(".");
          const other = issuedId({ sub: "someone-else" })(ctx).split(".");
          return [good[0], other[1], good[2]].join(".");
        },
        refused("bad_signature"),
        1,
      ),
      id(
        "the same kid, signed by another key",
        hand({ key: "x" }),
        refused("bad_signature"),
        1,
      ),
    ],
  },
  {
    name: "issuers",
    steps: [
      fresh(),
      id(
        "a trailing slash",
        hand({ claims: { iss: "https://uloggd.com/" } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "an uppercase host",
        hand({ claims: { iss: "https://ULOGGD.com" } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "http",
        hand({ claims: { iss: "http://uloggd.com" } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "an explicit port",
        hand({ claims: { iss: "https://uloggd.com:443" } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "no iss",
        hand({ claims: { iss: undefined } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "iss as a number",
        hand({ claims: { iss: 7 } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "iss 'mock ' with a space",
        hand({ claims: { iss: "mock " } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "the JWKS origin, when the issuer is set to uloggd.com",
        (ctx) => handMade(ctx, { claims: { iss: ctx.origin } }),
        refused("wrong_issuer"),
        0,
      ),
      id(
        "a wrong issuer is refused before the key is looked up",
        hand({ claims: { iss: "https://uloggd.example" }, kid: "arc-1999-01" }),
        refused("wrong_issuer"),
        0,
      ),
      ev(
        "a trailing slash on an event",
        handEvent({ claims: { iss: "https://uloggd.com/" } }),
        refused("wrong_issuer"),
        0,
      ),
    ],
  },
  {
    name: "issuer-from-jwks-origin",
    steps: [
      fresh({ issuer: null }),
      id(
        "iss equal to the JWKS URL's origin",
        (ctx) => handMade(ctx, { claims: { iss: ctx.origin } }),
        accepted(),
        1,
      ),
      id(
        "uloggd.com is not that origin",
        issuedId(),
        refused("wrong_issuer"),
        1,
      ),
    ],
  },
  {
    name: "audience",
    steps: [
      fresh(),
      id(
        "aud as an array",
        hand({ claims: { aud: [APP_ID] } }),
        refused("wrong_audience"),
        1,
      ),
      id(
        "another app",
        issuedId({ aud: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d" }),
        refused("wrong_audience"),
        1,
      ),
      id(
        "no aud",
        hand({ claims: { aud: undefined } }),
        refused("wrong_audience"),
        1,
      ),
      id(
        "the app id in uppercase",
        hand({ claims: { aud: APP_ID.toUpperCase() } }),
        refused("wrong_audience"),
        1,
      ),
      id(
        "the audience is checked before the claims' types",
        hand({ claims: { aud: "another-app", iat: true } }),
        refused("wrong_audience"),
        1,
      ),
      ev(
        "aud as an array on an event",
        handEvent({ claims: { aud: [APP_ID] } }),
        refused("wrong_audience"),
        1,
      ),
    ],
  },
  {
    name: "claim-types",
    steps: [
      fresh(),
      id("iat true", hand({ claims: { iat: true } }), refused("malformed"), 1),
      id("iat 1.5", hand({ claims: { iat: 1.5 } }), refused("malformed"), 1),
      id(
        "iat with half a second",
        (ctx) => handMade(ctx, { claims: { iat: whole(ctx) + 0.5 } }),
        refused("malformed"),
        1,
      ),
      id(
        "iat written as 1791860000.0",
        hand({
          claimsText: (text) => text.replace(/"iat":(\d+)/, '"iat":$1.0'),
        }),
        accepted(),
        1,
      ),
      id(
        "iat written with an exponent",
        hand({
          claimsText: (text) => text.replace(/"iat":(\d+)/, '"iat":$1e0'),
        }),
        accepted(),
        1,
      ),
      id(
        "iat as a string",
        (ctx) => handMade(ctx, { claims: { iat: String(whole(ctx)) } }),
        refused("malformed"),
        1,
      ),
      id(
        "exp equal to iat",
        (ctx) => handMade(ctx, { claims: { exp: whole(ctx) } }),
        refused("malformed"),
        1,
      ),
      id(
        "exp before iat",
        (ctx) => handMade(ctx, { claims: { exp: whole(ctx) - 1 } }),
        refused("malformed"),
        1,
      ),
      id(
        "no exp",
        hand({ claims: { exp: undefined } }),
        refused("malformed"),
        1,
      ),
      id(
        "exp too large for a double",
        hand({
          claimsText: (text) => text.replace(/"exp":(\d+)/, '"exp":1e400'),
        }),
        refused("malformed"),
        1,
      ),
      id("exp null", hand({ claims: { exp: null } }), refused("malformed"), 1),
      id(
        "sub as a number",
        hand({ claims: { sub: 42 } }),
        refused("malformed"),
        1,
      ),
      id(
        "no sub",
        hand({ claims: { sub: undefined } }),
        refused("malformed"),
        1,
      ),
      id(
        "jti as a number",
        hand({ claims: { jti: 42 } }),
        refused("malformed"),
        1,
      ),
      id(
        "no jti",
        hand({ claims: { jti: undefined } }),
        refused("malformed"),
        1,
      ),
      id(
        "no nickname",
        hand({ claims: { nickname: undefined } }),
        refused("malformed"),
        1,
      ),
      id(
        "nickname null",
        hand({ claims: { nickname: null } }),
        refused("malformed"),
        1,
      ),
      id(
        "iid as a number",
        hand({ claims: { iid: 1 } }),
        refused("malformed"),
        1,
      ),
      id(
        "mode LIVE",
        hand({ claims: { mode: "LIVE" } }),
        refused("malformed"),
        1,
      ),
      id(
        "no mode",
        hand({ claims: { mode: undefined } }),
        refused("malformed"),
        1,
      ),
      id(
        "scope as an array",
        hand({ claims: { scope: ["identify"] } }),
        refused("malformed"),
        1,
      ),
      id(
        "a tab is not a scope separator",
        issuedId({ scope: "identify\tprofile" }),
        refused("malformed"),
        1,
      ),
      id("an empty scope", issuedId({ scope: "" }), refused("malformed"), 1),
      id(
        "scope 'profile'",
        issuedId({ scope: "profile" }),
        refused("malformed"),
        1,
      ),
      id(
        "scope 'identifyx'",
        issuedId({ scope: "identifyx" }),
        refused("malformed"),
        1,
      ),
      id(
        "a malformed claim is reported before a wrong nonce",
        hand({ claims: { nickname: undefined, nonce: "another" } }),
        refused("malformed"),
        1,
      ),
      ev(
        "iat true on an event",
        handEvent({ claims: { iat: true } }),
        refused("malformed"),
        1,
      ),
    ],
  },
  {
    name: "times-default-skew",
    steps: [
      fresh(),
      id(
        "expired 30 s ago, within the skew",
        (ctx) => issuedId({ iat: whole(ctx) - 330, exp: whole(ctx) - 30 })(ctx),
        accepted({}, -330),
        1,
      ),
      id(
        "expired 60 s ago",
        (ctx) => issuedId({ iat: whole(ctx) - 360, exp: whole(ctx) - 60 })(ctx),
        refused("expired"),
        1,
      ),
      id(
        "expired 59 s ago",
        (ctx) => issuedId({ iat: whole(ctx) - 359, exp: whole(ctx) - 59 })(ctx),
        accepted({}, -359),
        1,
      ),
      id(
        "issued 60 s ahead",
        (ctx) => issuedId({ iat: whole(ctx) + 60, exp: whole(ctx) + 360 })(ctx),
        accepted({}, 60),
        1,
      ),
      id(
        "issued 61 s ahead",
        (ctx) => issuedId({ iat: whole(ctx) + 61, exp: whole(ctx) + 361 })(ctx),
        refused("not_yet_valid"),
        1,
      ),
      id(
        "issued 361 s ago with a long exp",
        (ctx) =>
          handMade(ctx, {
            claims: { iat: whole(ctx) - 361, exp: whole(ctx) + 3600 },
          }),
        refused("too_old"),
        1,
      ),
      id(
        "issued 360 s ago with a long exp",
        (ctx) =>
          handMade(ctx, {
            claims: { iat: whole(ctx) - 360, exp: whole(ctx) + 3600 },
          }),
        (ctx) => ({
          ok: identityResult(whole(ctx) - 360, {
            expiresAt: whole(ctx) + 3600,
          }),
        }),
        1,
      ),
      id(
        "the time is checked before the identity claims",
        (ctx) =>
          handMade(ctx, {
            claims: {
              iat: whole(ctx) - 400,
              exp: whole(ctx) - 100,
              nickname: undefined,
            },
          }),
        refused("expired"),
        1,
      ),
      // Half a second on: the clock is compared with its fraction.
      advance(0.5),
      id(
        "exp 60 s before the whole second",
        (ctx) => issuedId({ iat: whole(ctx) - 360, exp: whole(ctx) - 60 })(ctx),
        refused("expired"),
        1,
      ),
      id(
        "exp 59 s before the whole second",
        (ctx) => issuedId({ iat: whole(ctx) - 359, exp: whole(ctx) - 59 })(ctx),
        accepted({}, -359),
        1,
      ),
      id(
        "iat 61 s after the whole second",
        (ctx) => issuedId({ iat: whole(ctx) + 61, exp: whole(ctx) + 361 })(ctx),
        refused("not_yet_valid"),
        1,
      ),
      id(
        "iat 60 s after the whole second",
        (ctx) => issuedId({ iat: whole(ctx) + 60, exp: whole(ctx) + 360 })(ctx),
        accepted({}, 60),
        1,
      ),
      id(
        "iat 360 s before the whole second",
        (ctx) =>
          handMade(ctx, {
            claims: { iat: whole(ctx) - 360, exp: whole(ctx) + 3600 },
          }),
        refused("too_old"),
        1,
      ),
      ev(
        "an event expired 60 s ago",
        (ctx) =>
          handMade(ctx, {
            typ: EVENT_TYP,
            claims: { iat: whole(ctx) - 1000, exp: whole(ctx) - 60 },
          }),
        refused("expired"),
        1,
      ),
      ev(
        "an event issued 61 s ahead",
        (ctx) =>
          issuedEvent({ iat: whole(ctx) + 61, exp: whole(ctx) + 1000 })(ctx),
        refused("not_yet_valid"),
        1,
      ),
      ev(
        "an event issued a week and 61 s ago",
        (ctx) =>
          handMade(ctx, {
            typ: EVENT_TYP,
            claims: { iat: whole(ctx) - 604_861, exp: whole(ctx) + 100 },
          }),
        refused("too_old"),
        1,
      ),
      ev(
        "an event issued a week and 59 s ago",
        (ctx) =>
          handMade(ctx, {
            typ: EVENT_TYP,
            claims: { iat: whole(ctx) - 604_859, exp: whole(ctx) + 100 },
          }),
        acceptedEvent("grant_revoked", undefined, -604_859),
        1,
      ),
    ],
  },
  {
    name: "times-no-skew",
    steps: [
      fresh({ clockSkewSeconds: 0 }),
      id(
        "expired 30 s ago",
        (ctx) => issuedId({ iat: whole(ctx) - 330, exp: whole(ctx) - 30 })(ctx),
        refused("expired"),
        1,
      ),
      id(
        "issued 1 s ahead",
        (ctx) => issuedId({ iat: whole(ctx) + 1, exp: whole(ctx) + 301 })(ctx),
        refused("not_yet_valid"),
        1,
      ),
      id("issued now", issuedId(), accepted(), 1),
      ev(
        "an event expired 30 s ago still has its 60 s",
        (ctx) =>
          issuedEvent({ iat: whole(ctx) - 1000, exp: whole(ctx) - 30 })(ctx),
        acceptedEvent("grant_revoked", undefined, -1000),
        1,
      ),
    ],
  },
  {
    name: "times-max-skew",
    steps: [
      fresh({ clockSkewSeconds: 300 }),
      id(
        "expired 299 s ago",
        (ctx) =>
          issuedId({ iat: whole(ctx) - 599, exp: whole(ctx) - 299 })(ctx),
        accepted({}, -599),
        1,
      ),
      id(
        "expired 300 s ago",
        (ctx) =>
          issuedId({ iat: whole(ctx) - 600, exp: whole(ctx) - 300 })(ctx),
        refused("expired"),
        1,
      ),
      id(
        "issued 301 s ahead",
        (ctx) =>
          issuedId({ iat: whole(ctx) + 301, exp: whole(ctx) + 601 })(ctx),
        refused("not_yet_valid"),
        1,
      ),
      id(
        "issued 601 s ago with a long exp",
        (ctx) =>
          handMade(ctx, {
            claims: { iat: whole(ctx) - 601, exp: whole(ctx) + 10 },
          }),
        refused("too_old"),
        1,
      ),
    ],
  },
  {
    name: "configuration",
    steps: [
      configError({ jwksUrl: "https://evil.example/api/v1/arcade/jwks" }),
      configError({ jwksUrl: "http://uloggd.com/api/v1/arcade/jwks" }),
      configError({ jwksUrl: "https://uloggd.com:8443/api/v1/arcade/jwks" }),
      configError({
        jwksUrl: "https://user:pass@uloggd.com/api/v1/arcade/jwks",
      }),
      configError({ jwksUrl: "https://uloggd.com.evil.example/jwks" }),
      configError({ jwksUrl: "https://uloggd.example/api/v1/arcade/jwks" }),
      configError({ jwksUrl: "ftp://127.0.0.1/jwks" }),
      configError({ jwksUrl: "not a url" }),
      configError({ issuer: "https://evil.example" }),
      configError({ issuer: "http://uloggd.com" }),
      configError({ clockSkewSeconds: 301 }),
      configError({ clockSkewSeconds: -1 }),
      configError({ appId: "" }),
      fresh({ jwksUrl: null, issuer: null }),
      fresh({ jwksUrl: "https://uloggd.com:443/api/v1/arcade/jwks" }),
      fresh({ jwksUrl: "HTTPS://ULOGGD.COM/api/v1/arcade/jwks" }),
      fresh({ jwksUrl: "http://localhost:3100/api/v1/arcade/jwks" }),
      fresh({ jwksUrl: "http://game.localhost:3100/jwks" }),
      fresh({ jwksUrl: "http://[::1]:3100/api/v1/arcade/jwks" }),
      fresh({ jwksUrl: "https://127.0.0.2/jwks" }),
      fresh({ issuer: "https://uloggd.com/any/path" }),
      fresh({ clockSkewSeconds: 0 }),
      fresh({ clockSkewSeconds: 300 }),
      // Last, the scenario's own loopback JWKS: only this verifier sees a token.
      fresh(),
      id(
        "a token of the other type, refused without a request",
        issuedEvent(),
        refused("wrong_type"),
        0,
      ),
    ],
  },
  {
    name: "nonces",
    steps: [
      fresh(),
      id(
        "no nonce claim",
        issuedId({ nonce: undefined }),
        refused("nonce_mismatch"),
        1,
      ),
      id(
        "a numeric nonce claim",
        issuedId({ nonce: 12345 }),
        refused("nonce_mismatch"),
        1,
        "12345",
      ),
      id(
        "an empty nonce, on both sides",
        issuedId({ nonce: "" }),
        refused("nonce_mismatch"),
        1,
        "",
      ),
      id(
        "a null nonce claim",
        issuedId({ nonce: null }),
        refused("nonce_mismatch"),
        1,
      ),
      id(
        "another session's nonce",
        issuedId(),
        refused("nonce_mismatch"),
        1,
        "another-nonce-0123456789",
      ),
      id(
        "the nonce in another case",
        issuedId(),
        refused("nonce_mismatch"),
        1,
        NONCE.toUpperCase(),
      ),
      id("the right nonce", issuedId(), accepted(), 1),
    ],
  },
  {
    name: "test-mode-refused",
    steps: [
      fresh({ allowTestMode: false }),
      id("a live token", issuedId(), accepted(), 1),
      id(
        "a test-mode token",
        issuedId({ mode: "test" }),
        refused("test_refused"),
        1,
      ),
      id(
        "a test-mode token with another nonce: the nonce first",
        issuedId({ mode: "test" }),
        refused("nonce_mismatch"),
        1,
        "another-nonce-0123456789",
      ),
      id("mode TEST", issuedId({ mode: "TEST" }), refused("malformed"), 1),
    ],
  },
  {
    name: "mock-allowed",
    steps: [
      fresh({ allowMock: true }),
      id(
        "a token from the SDK's mock",
        hand({ key: "m", claims: { iss: "mock" } }),
        accepted(),
        0,
      ),
      id(
        "a test-mode token from the mock",
        hand({ key: "m", claims: { iss: "mock", mode: "test" } }),
        accepted({ mode: "test" }),
        0,
      ),
      id(
        "a mock kid of 64 bytes",
        (ctx) =>
          handMade(ctx, {
            key: "m",
            kid: `mock-${b64(Buffer.from(mockKid(ctx).slice(5), "base64url").subarray(1))}`,
            claims: { iss: "mock" },
          }),
        refused("unknown_key"),
        0,
      ),
      id(
        "a mock kid that is a compressed point",
        (ctx) => {
          const raw = Buffer.from(mockKid(ctx).slice(5), "base64url");
          raw[0] = 2;
          return handMade(ctx, {
            key: "m",
            kid: `mock-${b64(raw)}`,
            claims: { iss: "mock" },
          });
        },
        refused("unknown_key"),
        0,
      ),
      id(
        "a mock kid off the curve",
        hand({
          key: "m",
          kid: `mock-${b64(concat(Uint8Array.of(4), new Uint8Array(64)))}`,
          claims: { iss: "mock" },
        }),
        refused("unknown_key"),
        0,
      ),
      id(
        "a mock token naming a JWKS kid",
        hand({ key: "a", kid: KIDS.a, claims: { iss: "mock" } }),
        refused("unknown_key"),
        0,
      ),
      id(
        "MOCK- in capitals",
        (ctx) =>
          handMade(ctx, {
            key: "m",
            kid: mockKid(ctx).replace("mock-", "MOCK-"),
            claims: { iss: "mock" },
          }),
        refused("unknown_key"),
        0,
      ),
      id(
        "a mock kid that is not base64url, which Node reports as malformed",
        hand({ key: "m", kid: "mock-!!!!", claims: { iss: "mock" } }),
        refused("malformed"),
        0,
      ),
      id(
        "a mock kid of length 1 modulo 4",
        hand({
          key: "m",
          kid: `mock-${"A".repeat(89)}`,
          claims: { iss: "mock" },
        }),
        refused("malformed"),
        0,
      ),
      id(
        "a mock kid signed by another key",
        (ctx) =>
          handMade(ctx, {
            key: "a",
            kid: mockKid(ctx),
            claims: { iss: "mock" },
          }),
        refused("bad_signature"),
        0,
      ),
      id(
        "any key may be a mock key",
        (ctx) =>
          handMade(ctx, {
            key: "a",
            kid: mockKid(ctx, "a"),
            claims: { iss: "mock" },
          }),
        accepted(),
        0,
      ),
      ev(
        "an event from the mock, refused even here",
        handEvent({ key: "m", claims: { iss: "mock" } }),
        refused("mock_refused"),
        0,
      ),
      id("uloggd's tokens still verify", issuedId(), accepted(), 1),
    ],
  },
  {
    name: "mock-refused",
    steps: [
      fresh(),
      id(
        "a token from the SDK's mock",
        hand({ key: "m", claims: { iss: "mock" } }),
        refused("mock_refused"),
        0,
      ),
      id(
        "refused before its kid is read",
        hand({ key: "m", kid: "mock-!!!!", claims: { iss: "mock" } }),
        refused("mock_refused"),
        0,
      ),
      ev(
        "an event from the mock",
        handEvent({ key: "m", claims: { iss: "mock" } }),
        refused("mock_refused"),
        0,
      ),
    ],
  },
  {
    name: "token-types",
    steps: [
      fresh(),
      id("an event token as identity", issuedEvent(), refused("wrong_type"), 0),
      ev("an identity token as an event", issuedId(), refused("wrong_type"), 0),
      id(
        "typ JWT",
        hand({ header: { alg: "ES256", typ: "JWT", kid: KIDS.a } }),
        refused("wrong_type"),
        0,
      ),
      id(
        "typ in another case",
        hand({
          header: { alg: "ES256", typ: "uloggd-arcade-id+JWT", kid: KIDS.a },
        }),
        refused("wrong_type"),
        0,
      ),
      id(
        "the type is checked before the payload is decoded",
        hand({
          header: { alg: "ES256", typ: EVENT_TYP, kid: KIDS.a },
          mangle: segment(1, () => "!!"),
        }),
        refused("wrong_type"),
        0,
      ),
      id(
        "the payload is decoded before the signature's length is checked",
        hand({ mangle: (token) => `${token.split(".")[0]}.!!.AAAA` }),
        refused("malformed"),
        0,
      ),
      id(
        "the signature's length is checked before the issuer",
        hand({
          claims: { iss: "https://uloggd.example" },
          sign: () => new Uint8Array(63),
        }),
        refused("bad_signature"),
        0,
      ),
    ],
  },
  {
    name: "event-shapes",
    steps: [
      fresh(),
      ev(
        "an unknown event",
        issuedEvent({ event: "profile_viewed" }),
        refused("malformed"),
        1,
      ),
      ev(
        "no event",
        issuedEvent({ event: undefined }),
        refused("malformed"),
        1,
      ),
      ev(
        "event as a number",
        issuedEvent({ event: 7 }),
        refused("malformed"),
        1,
      ),
      ev(
        "an event in another case",
        issuedEvent({ event: "Grant_Revoked" }),
        refused("malformed"),
        1,
      ),
      ev(
        "a nickname with account_deleted",
        issuedEvent({ event: "account_deleted", nickname: "Leaked" }),
        refused("malformed"),
        1,
      ),
      ev(
        "a null nickname with grant_revoked",
        issuedEvent({ nickname: null }),
        refused("malformed"),
        1,
      ),
      ev(
        "nickname_changed without a nickname",
        issuedEvent({ event: "nickname_changed" }),
        refused("malformed"),
        1,
      ),
      ev(
        "nickname_changed with a numeric nickname",
        issuedEvent({ event: "nickname_changed", nickname: 5 }),
        refused("malformed"),
        1,
      ),
      ev("no sub", issuedEvent({ sub: undefined }), refused("malformed"), 1),
      ev(
        "another app's event",
        issuedEvent({ aud: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d" }),
        refused("wrong_audience"),
        1,
      ),
    ],
  },
  {
    name: "jwks-cache-capped",
    steps: [
      jwks({ cacheControl: "public, max-age=3600" }),
      fresh(),
      id("first fetch", issuedId(), accepted(), 1),
      advance(299),
      id("cached at 299 s", issuedId(), accepted(), 1),
      advance(1),
      id(
        "refetched at 300 s, whatever max-age said",
        issuedId(),
        accepted(),
        2,
      ),
    ],
  },
  {
    name: "jwks-cache-short",
    steps: [
      jwks({ cacheControl: "max-age=30" }),
      fresh(),
      id("first fetch", issuedId(), accepted(), 1),
      advance(29),
      id("cached at 29 s", issuedId(), accepted(), 1),
      advance(1),
      id("refetched at 30 s", issuedId(), accepted(), 2),
    ],
  },
  ...(
    [
      ["jwks-no-store", "no-store"],
      ["jwks-no-cache-after-max-age", "max-age=300, no-cache"],
      ["jwks-no-store-uppercase", "NO-STORE"],
      ["jwks-max-age-zero", "max-age=0"],
      ["jwks-two-headers", ["max-age=30", "no-store"]],
    ] as const
  ).map(([name, cacheControl]): Scenario => ({
    name,
    steps: [
      jwks({
        cacheControl:
          typeof cacheControl === "string" ? cacheControl : [...cacheControl],
      }),
      fresh(),
      id("first fetch", issuedId(), accepted(), 1),
      id("fetched again at once", issuedId(), accepted(), 2),
      id("and again", issuedId(), accepted(), 3),
    ],
  })),
  ...(
    [
      ["jwks-no-header", null, 300],
      ["jwks-empty-header", "", 300],
      ["jwks-s-maxage-is-not-max-age", "s-maxage=10", 300],
      ["jwks-no-cache-field-name", 'no-cache="set-cookie", max-age=60', 60],
      ["jwks-quoted-max-age", 'MAX-AGE="45"', 45],
      ["jwks-max-age-without-spaces", "public,max-age=20", 20],
      ["jwks-huge-max-age", "max-age=99999999999999999999999", 300],
    ] as const
  ).map(([name, cacheControl, lifetime]): Scenario => ({
    name,
    steps: [
      jwks({ cacheControl }),
      fresh(),
      id("first fetch", issuedId(), accepted(), 1),
      advance(lifetime - 1),
      id(`cached at ${lifetime - 1} s`, issuedId(), accepted(), 1),
      advance(1),
      id(`refetched at ${lifetime} s`, issuedId(), accepted(), 2),
    ],
  })),
  {
    name: "jwks-rotation",
    steps: [
      fresh(),
      id("signed with the current key", issuedId(), accepted(), 1),
      { op: "key-set", sign: "b", verify: ["a"] },
      jwks({ keys: ["a", "b"] }),
      advance(30),
      id(
        "the new key within a minute of the last fetch: no refetch",
        issuedId(),
        refused("unknown_key"),
        1,
      ),
      id("the previous key still verifies", hand({ key: "a" }), accepted(), 1),
      advance(30),
      id("the new key a minute on: refetched", issuedId(), accepted(), 2),
      id(
        "a made-up kid right after",
        hand({ key: "b", kid: "arc-2026-10-z" }),
        refused("unknown_key"),
        2,
      ),
      advance(60),
      id(
        "a made-up kid a minute later: one refetch",
        hand({ key: "b", kid: "arc-2026-10-z" }),
        refused("unknown_key"),
        3,
      ),
      id(
        "another made-up kid: none",
        hand({ key: "b", kid: "arc-2026-10-y" }),
        refused("unknown_key"),
        3,
      ),
      id("the new key, cached", issuedId(), accepted(), 3),
    ],
  },
  {
    name: "jwks-dropped-key",
    steps: [
      fresh(),
      id("signed with the key", issuedId(), accepted(), 1),
      jwks({ keys: ["b"] }),
      { op: "key-set", sign: "b" },
      advance(300),
      id(
        "the dropped key, once the set has expired",
        hand({ key: "a" }),
        refused("unknown_key"),
        2,
      ),
      id("the key that replaced it", issuedId(), accepted(), 2),
    ],
  },
  {
    name: "jwks-expired-and-down",
    steps: [
      fresh(),
      id("first fetch", issuedId(), accepted(), 1),
      jwks({ status: 503 }),
      advance(300),
      id(
        "the expired set is dropped and the refetch fails",
        issuedId(),
        refused("jwks_unavailable"),
        2,
      ),
      id(
        "at once: no request during the pause",
        issuedId(),
        refused("jwks_unavailable"),
        2,
      ),
      advance(9),
      id("9 s on: still none", issuedId(), refused("jwks_unavailable"), 2),
      advance(1),
      id(
        "10 s on: asked again, still down",
        issuedId(),
        refused("jwks_unavailable"),
        3,
      ),
      jwks({}),
      advance(5),
      id(
        "5 s on, the JWKS back: still paused",
        issuedId(),
        refused("jwks_unavailable"),
        3,
      ),
      advance(5),
      id("10 s on: recovered", issuedId(), accepted(), 4),
    ],
  },
  {
    name: "jwks-refetch-fails",
    steps: [
      fresh(),
      id("first fetch", issuedId(), accepted(), 1),
      jwks({ status: 503 }),
      advance(60),
      id(
        "an unknown kid refetches, and the refetch fails",
        hand({ kid: "arc-2026-10-z" }),
        refused("jwks_unavailable"),
        2,
      ),
      id("the current set is kept", issuedId(), accepted(), 2),
      id(
        "and the failed attempt counts as the minute's refetch",
        hand({ kid: "arc-2026-10-z" }),
        refused("unknown_key"),
        2,
      ),
      advance(60),
      id(
        "a minute later, another refetch",
        hand({ kid: "arc-2026-10-z" }),
        refused("jwks_unavailable"),
        3,
      ),
      advance(180),
      id(
        "the set expires, and the JWKS is still down",
        issuedId(),
        refused("jwks_unavailable"),
        4,
      ),
    ],
  },
  {
    name: "jwks-redirect",
    steps: [
      jwks({ redirect: true }),
      fresh(),
      id(
        "a redirect is a failure, never followed",
        issuedId(),
        refused("jwks_unavailable"),
        1,
      ),
      jwks({}),
      advance(10),
      id("the JWKS itself again", issuedId(), accepted(), 2),
    ],
  },
  {
    name: "jwks-largest-body",
    steps: [
      jwks({ body: (ctx) => paddedJwks(ctx, 65_536) }),
      fresh(),
      id("a body of 65536 bytes", issuedId(), accepted(), 1),
    ],
  },
  {
    name: "jwks-oversized-body",
    steps: [
      jwks({ body: (ctx) => paddedJwks(ctx, 65_537) }),
      fresh(),
      id("a body of 65537 bytes", issuedId(), refused("jwks_unavailable"), 1),
    ],
  },
  {
    name: "jwks-bad-answers",
    steps: [
      jwks({ body: () => "<html>oops</html>" }),
      fresh(),
      id("not JSON", issuedId(), refused("jwks_unavailable"), 1),
      ...(
        [
          [{ body: () => '{"keys":{}}' }, "keys as an object"],
          [{ body: () => "{}" }, "no keys"],
          [{ body: () => "[]" }, "an array"],
          [{ body: () => "null" }, "null"],
          [{ body: () => '{"keys":null}' }, "keys null"],
          [{ body: () => '{"keys":[NaN]}' }, "NaN"],
          [{ status: 201 }, "status 201"],
          [{ status: 204 }, "status 204"],
          [{ status: 404 }, "status 404"],
        ] as const
      ).flatMap(([state, label], index): Step[] => [
        advance(10),
        jwks(state),
        id(label, issuedId(), refused("jwks_unavailable"), index + 2),
      ]),
      advance(10),
      jwks({ body: () => '{"keys":[]}' }),
      id("an empty key set", issuedId(), refused("unknown_key"), 11),
      jwks({}),
      advance(60),
      id("a minute on, the key is found", issuedId(), accepted(), 12),
    ],
  },
  {
    name: "jwks-entries",
    steps: [
      jwks({ entries: filteredEntries }),
      fresh(),
      id(
        "the valid entry after an invalid one with its kid",
        issuedId(),
        accepted(),
        1,
      ),
      ...(
        [
          "rsa",
          "rs256",
          "enc",
          "p384",
          "short-x",
          "off-curve",
          "beyond-field",
          "null-alg",
          "lower-kty",
          "filler-17",
          KIDS.b,
        ] as const
      ).map((kid) =>
        id(
          `kid ${kid} is not used`,
          hand({ key: "b", kid }),
          refused("unknown_key"),
          1,
        ),
      ),
      id(
        "an entry without alg or use",
        hand({ key: "b", kid: "bare" }),
        accepted(),
        1,
      ),
      id(
        "the first entry for a kid",
        hand({ key: "x", kid: "dup" }),
        accepted(),
        1,
      ),
      id(
        "not the second",
        hand({ key: "b", kid: "dup" }),
        refused("bad_signature"),
        1,
      ),
    ],
  },
];

// ---------------------------------------------------------------------------
// Running

function sameOutcome(received: unknown, expected: unknown): boolean {
  return isDeepStrictEqual(received, expected);
}

/**
 * Plays one scenario against a verifier, stopping at the first step whose
 * answer or JWKS request count differs from what Node gives.
 */
export async function runScenario(
  scenario: Scenario,
  target: RunnerTarget,
  signer: ScenarioSigner,
  jwksControl: JwksControl,
): Promise<ScenarioResult> {
  const { jwksUrl, origin } = jwksControl.locate(scenario.name);
  let now = NOW;
  const context = (): StepContext => ({ signer, now, jwksUrl, origin });
  signer.useKeys("a", []);
  jwksControl.serve(scenario.name, resolveJwks({}, context()));
  const codes: string[] = [];

  for (const [index, step] of scenario.steps.entries()) {
    const at = index + 1;
    const ctx = context();
    const fail = (label: string, expected: unknown, received: unknown) =>
      ({ passed: false, step: at, label, expected, received }) as const;

    if (step.op === "key-set") {
      signer.useKeys(step.sign, step.verify ?? []);
      continue;
    }
    if (step.op === "jwks-state") {
      jwksControl.serve(scenario.name, resolveJwks(step.state, ctx));
      continue;
    }
    if (step.op === "advance") {
      now += step.seconds;
      const reply = await target.send({ op: "advance", seconds: step.seconds });
      if (!sameOutcome(reply, { ok: true }))
        return fail(`advance ${step.seconds} s`, { ok: true }, reply);
      continue;
    }
    if (step.op === "new") {
      const config = step.config ?? {};
      const reply = await target.send({
        op: "new",
        appId: config.appId ?? APP_ID,
        jwksUrl: config.jwksUrl === undefined ? jwksUrl : config.jwksUrl,
        issuer: config.issuer === undefined ? ISSUER : config.issuer,
        allowMock: config.allowMock ?? false,
        allowTestMode: config.allowTestMode ?? true,
        clockSkewSeconds: config.clockSkewSeconds ?? null,
        now,
      });
      const expected =
        step.expect === "config" ? { error: "config" } : { ok: true };
      if (!sameOutcome(reply, expected))
        return fail(`new ${JSON.stringify(config)}`, expected, reply);
      continue;
    }

    const token = step.token(ctx);
    const reply = await target.send(
      step.op === "identity"
        ? { op: "identity", token, nonce: step.nonce ?? NONCE }
        : { op: "event", token },
    );
    const expected =
      typeof step.expect === "function" ? step.expect(ctx) : step.expect;
    if (!sameOutcome(reply, expected))
      return fail(`${step.op}: ${step.label}`, expected, reply);
    const requests = jwksControl.requests(scenario.name);
    if (requests !== step.requests)
      return fail(
        `${step.op}: ${step.label} (JWKS requests so far)`,
        step.requests,
        requests,
      );
    const strays = jwksControl.strays(scenario.name);
    if (strays !== 0)
      return fail(
        `${step.op}: ${step.label} (requests outside the JWKS, such as a redirect's target)`,
        0,
        strays,
      );
    if ("error" in expected) codes.push(expected.error);
  }
  return { passed: true, steps: scenario.steps.length, codes };
}

/** A one-line account of a failed scenario. */
export function describeFailure(
  scenario: Scenario,
  result: Extract<ScenarioResult, { passed: false }>,
): string {
  return `${scenario.name} step ${result.step} (${result.label}): expected ${JSON.stringify(result.expected)}, received ${JSON.stringify(result.received)}`;
}
