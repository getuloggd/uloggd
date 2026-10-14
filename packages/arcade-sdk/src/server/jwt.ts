/**
 * Verifies uloggd's Arcade tokens with WebCrypto alone, so the same code runs
 * on Node 20.19+, Deno, Bun and Workers.
 *
 * Deliberately narrow, against the classic JWT mistakes:
 *
 * - the header must be exactly `{alg: "ES256", typ, kid}`. `alg: none`, HMAC
 *   keyed with the public key, and every header that points somewhere else
 *   for a key (`jku`, `jwk`, `x5u`, `x5c`) or changes the rules (`crit`) are
 *   refused before any key is looked at;
 * - only raw 64-byte (r||s) signatures; DER is refused;
 * - keys come only from the JWKS at `https://uloggd.com` (or loopback, for
 *   tests), cached for at most 5 minutes whatever the headers say, so a
 *   dropped key stops verifying within that time.
 */
import { ArcadeTokenError } from "../errors.ts";

export const DEFAULT_JWKS_URL = "https://uloggd.com/api/v1/arcade/jwks";
export const IDENTITY_TOKEN_TYPE = "uloggd-arcade-id+jwt";
export const EVENT_TOKEN_TYPE = "uloggd-arcade-event+jwt";
export const DATA_EVENTS = [
  "grant_revoked",
  "grant_forgotten",
  "nickname_changed",
  "account_deleted",
] as const;
export type DataEvent = (typeof DATA_EVENTS)[number];

const MOCK_ISSUER = "mock";
const MOCK_KID_PREFIX = "mock-";
const IDENTITY_MAX_AGE_S = 300;
const EVENT_MAX_AGE_S = 7 * 24 * 60 * 60;
const DEFAULT_SKEW_S = 60;
const MAX_SKEW_S = 300;
const MAX_TOKEN_LENGTH = 8192;
const MAX_JWKS_BYTES = 64 * 1024;
const MAX_JWKS_KEYS = 20;
/** However long the JWKS response says it may be cached. */
export const JWKS_MAX_AGE_MS = 300_000;
/** An unknown `kid` refetches the JWKS at most this often. */
export const JWKS_REFETCH_MS = 60_000;
/**
 * After a failed fetch, the JWKS is not asked again for this long. Any
 * forged token reaches the fetch (its header and `iss` are unsigned), so
 * without a pause each one would cost a request while the JWKS is down; 10 s
 * rather than a minute, so a blip does not refuse a minute of logins.
 */
const JWKS_RETRY_MS = 10_000;

/** The part of `fetch` the verifier uses, so any runtime's (or a test's) fits. */
export type FetchLike = (
  input: string,
  init: { headers: Record<string, string>; redirect: "error" },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface VerifyIdentityOptions {
  /** Your app's id: the token's audience. */
  appId: string;
  /** The nonce your server issued for this login and has not accepted before. */
  nonce: string;
  /** Defaults to https://uloggd.com/api/v1/arcade/jwks. Only uloggd.com or loopback (tests). */
  jwksUrl?: string;
  /** Defaults to the JWKS URL's origin. */
  issuer?: string;
  /** Accepts tokens from the SDK's mock (`iss: "mock"`). Never in production. */
  allowMock?: boolean;
  /**
   * Tokens from the owner's test mode (`mode: "test"`) are accepted by
   * default: uloggd issues them only to the app's owner, testing a release
   * before review. `false` refuses them (`test_refused`), for a server that
   * must count only reviewed play.
   */
  allowTestMode?: boolean;
  /** Leeway for clock differences, 0 to 300 seconds. Default 60. */
  clockSkewSeconds?: number;
  fetch?: FetchLike;
}

export interface VerifiedIdentity {
  /** The player's id for your app alone (pairwise). */
  subject: string;
  nickname: string;
  scopes: string[];
  instanceId: string;
  mode: "live" | "test";
  /** The token's `jti`: deduplicate by it (and the nonce), never by the token string. */
  id: string;
  issuedAt: Date;
  expiresAt: Date;
}

export interface VerifyEventOptions {
  appId: string;
  jwksUrl?: string;
  issuer?: string;
  fetch?: FetchLike;
}

export interface VerifiedEvent {
  subject: string;
  event: DataEvent;
  /** Present only with `nickname_changed`. */
  nickname?: string;
  id: string;
  issuedAt: Date;
}

type Claims = Record<string, unknown>;

interface JwksEntry {
  keys: Map<string, CryptoKey>;
  expiresAt: number;
  attemptedAt: number;
}

const jwksCache = new Map<string, JwksEntry>();
const jwksInflight = new Map<string, Promise<JwksEntry>>();
const jwksFailedAt = new Map<string, number>();

function fail(code: ArcadeTokenError["code"], message?: string): never {
  throw new ArcadeTokenError(code, message);
}

const isRecord = (value: unknown): value is Claims =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const BASE64URL = /^[A-Za-z0-9_-]*$/;

function decodeBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!BASE64URL.test(text) || text.length % 4 === 1)
    fail("malformed", "not base64url");
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "===".slice((base64.length + 3) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson(text: string): Claims {
  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64url(text)),
    );
  } catch (error) {
    if (error instanceof ArcadeTokenError) throw error;
    fail("malformed", "not JSON");
  }
  return isRecord(value) ? value : fail("malformed", "not a JSON object");
}

function isLoopback(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname) ||
    hostname === "[::1]"
  );
}

/** uloggd.com over https, or a loopback origin for tests; anything else is refused. */
function trustedOrigin(input: string, what: string): URL {
  let url: URL | null = null;
  try {
    url = new URL(input);
  } catch {
    // reported below
  }
  if (
    !url ||
    url.username ||
    url.password ||
    !(
      url.origin === "https://uloggd.com" ||
      ((url.protocol === "https:" || url.protocol === "http:") &&
        isLoopback(url.hostname))
    )
  )
    fail("jwks_unavailable", `${what} must be on https://uloggd.com`);
  return url as URL;
}

function maxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return JWKS_MAX_AGE_MS;
  if (/(?:^|,)\s*(?:no-store|no-cache)\s*(?:,|$)/i.test(cacheControl)) return 0;
  const match = /(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/i.exec(cacheControl);
  return match
    ? Math.min(Number(match[1]) * 1000, JWKS_MAX_AGE_MS)
    : JWKS_MAX_AGE_MS;
}

const EC_PARAMS = { name: "ECDSA", namedCurve: "P-256" } as const;
const COORDINATE = /^[A-Za-z0-9_-]{43}$/;

async function importJwk(jwk: Claims): Promise<CryptoKey | null> {
  if (
    jwk.kty !== "EC" ||
    jwk.crv !== "P-256" ||
    typeof jwk.x !== "string" ||
    typeof jwk.y !== "string" ||
    !COORDINATE.test(jwk.x) ||
    !COORDINATE.test(jwk.y) ||
    (jwk.alg !== undefined && jwk.alg !== "ES256") ||
    (jwk.use !== undefined && jwk.use !== "sig")
  )
    return null;
  try {
    // Only the public coordinates are imported, whatever else the entry holds.
    return await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, ext: true },
      EC_PARAMS,
      false,
      ["verify"],
    );
  } catch {
    return null;
  }
}

async function fetchJwks(
  url: string,
  fetchImpl: FetchLike | undefined,
): Promise<JwksEntry> {
  const attemptedAt = Date.now();
  const run =
    fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (!run)
    fail("jwks_unavailable", "no fetch in this runtime; pass options.fetch");
  let status = 0;
  let body = "";
  let cacheControl: string | null = null;
  try {
    const response = await (run as FetchLike)(url, {
      headers: { accept: "application/json" },
      redirect: "error",
    });
    status = response.status;
    cacheControl = response.headers.get("cache-control");
    body = await response.text();
  } catch {
    fail("jwks_unavailable", "the JWKS could not be fetched");
  }
  if (status !== 200 || body.length > MAX_JWKS_BYTES)
    fail("jwks_unavailable", `the JWKS answered ${status}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    fail("jwks_unavailable", "the JWKS is not JSON");
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.keys))
    fail("jwks_unavailable", "the JWKS has no keys array");
  const keys = new Map<string, CryptoKey>();
  for (const jwk of ((parsed as Claims).keys as unknown[]).slice(
    0,
    MAX_JWKS_KEYS,
  )) {
    if (!isRecord(jwk) || typeof jwk.kid !== "string" || keys.has(jwk.kid))
      continue;
    const key = await importJwk(jwk);
    if (key) keys.set(jwk.kid, key);
  }
  return { keys, expiresAt: attemptedAt + maxAgeMs(cacheControl), attemptedAt };
}

/** One fetch per URL at a time; concurrent verifications share it. */
function refresh(
  url: string,
  fetchImpl: FetchLike | undefined,
): Promise<JwksEntry> {
  let inflight = jwksInflight.get(url);
  if (!inflight) {
    inflight = fetchJwks(url, fetchImpl)
      .then(
        (entry) => {
          jwksFailedAt.delete(url);
          jwksCache.set(url, entry);
          return entry;
        },
        (error: unknown) => {
          jwksFailedAt.set(url, Date.now());
          throw error;
        },
      )
      .finally(() => jwksInflight.delete(url));
    jwksInflight.set(url, inflight);
  }
  return inflight;
}

async function jwksKey(
  url: string,
  kid: string,
  fetchImpl: FetchLike | undefined,
): Promise<CryptoKey> {
  let entry = jwksCache.get(url);
  if (!entry || Date.now() >= entry.expiresAt) {
    // An expired set is never used, even when the refetch fails: a dropped
    // key must stop verifying.
    jwksCache.delete(url);
    if (Date.now() - (jwksFailedAt.get(url) ?? -Infinity) < JWKS_RETRY_MS)
      fail("jwks_unavailable", "the JWKS failed moments ago");
    entry = await refresh(url, fetchImpl);
  }
  let key = entry.keys.get(kid);
  if (!key && Date.now() - entry.attemptedAt >= JWKS_REFETCH_MS) {
    // A new kid after a rotation: refetch, but at most once a minute, so
    // tokens with made-up kids cannot turn into a flood of requests.
    entry.attemptedAt = Date.now();
    entry = await refresh(url, fetchImpl);
    key = entry.keys.get(kid);
  }
  return key ?? fail("unknown_key", `no key ${kid} in the JWKS`);
}

async function mockKey(kid: string): Promise<CryptoKey> {
  const raw = kid.startsWith(MOCK_KID_PREFIX)
    ? decodeBase64url(kid.slice(MOCK_KID_PREFIX.length))
    : null;
  if (!raw || raw.length !== 65 || raw[0] !== 4)
    fail("unknown_key", "not a mock key");
  try {
    return await crypto.subtle.importKey("raw", raw, EC_PARAMS, false, [
      "verify",
    ]);
  } catch {
    return fail("unknown_key", "not a mock key");
  }
}

interface VerifyInput {
  typ: string;
  appId: string;
  jwksUrl?: string;
  issuer?: string;
  allowMock: boolean;
  skew: number;
  maxAge: number;
  fetch?: FetchLike;
}

async function verifyToken(
  token: unknown,
  input: VerifyInput,
): Promise<Claims> {
  if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH)
    fail("malformed", "not a token");
  const parts = (token as string).split(".");
  if (parts.length !== 3) fail("malformed", "a JWT has three parts");
  const header = decodeJson(parts[0]);
  const fields = Object.keys(header).sort().join(",");
  if (
    fields !== "alg,kid,typ" ||
    header.alg !== "ES256" ||
    typeof header.kid !== "string"
  )
    fail(
      "unsupported_header",
      "the header must be exactly {alg: ES256, typ, kid}",
    );
  if (header.typ !== input.typ) fail("wrong_type", `typ must be ${input.typ}`);
  const claims = decodeJson(parts[1]);
  const signature = decodeBase64url(parts[2]);
  if (signature.length !== 64)
    fail("bad_signature", "the signature must be raw r||s (64 bytes)");

  const jwksUrl = trustedOrigin(input.jwksUrl ?? DEFAULT_JWKS_URL, "jwksUrl");
  const issuer =
    input.issuer === undefined
      ? jwksUrl.origin
      : trustedOrigin(input.issuer, "issuer").origin;
  let key: CryptoKey;
  if (claims.iss === MOCK_ISSUER) {
    if (!input.allowMock) fail("mock_refused", "a token from the SDK's mock");
    key = await mockKey(header.kid as string);
  } else {
    if (claims.iss !== issuer) fail("wrong_issuer", `iss must be ${issuer}`);
    key = await jwksKey(jwksUrl.href, header.kid as string, input.fetch);
  }
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    signature,
    signed,
  );
  if (!valid) fail("bad_signature");

  if (claims.aud !== input.appId) fail("wrong_audience", "aud is not this app");
  const { iat, exp } = claims;
  if (
    typeof iat !== "number" ||
    typeof exp !== "number" ||
    !Number.isInteger(iat) ||
    !Number.isInteger(exp) ||
    exp <= iat ||
    typeof claims.sub !== "string" ||
    typeof claims.jti !== "string"
  )
    fail("malformed", "iat, exp, sub and jti are required");
  const now = Date.now() / 1000;
  if ((iat as number) > now + input.skew) fail("not_yet_valid");
  if (now >= (exp as number) + input.skew) fail("expired");
  if (now - (iat as number) > input.maxAge + input.skew) fail("too_old");
  return claims;
}

function skewOf(seconds: number | undefined): number {
  if (seconds === undefined) return DEFAULT_SKEW_S;
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_SKEW_S)
    throw new RangeError(
      `clockSkewSeconds must be between 0 and ${MAX_SKEW_S}`,
    );
  return seconds;
}

/**
 * Verifies an identity token from `getIdentityToken`, on your game's server.
 * Accept each nonce once, bind it to the session asking for it, and
 * deduplicate by the returned `id`.
 */
export async function verifyIdentityToken(
  token: string,
  options: VerifyIdentityOptions,
): Promise<VerifiedIdentity> {
  const claims = await verifyToken(token, {
    typ: IDENTITY_TOKEN_TYPE,
    appId: options.appId,
    jwksUrl: options.jwksUrl,
    issuer: options.issuer,
    allowMock: options.allowMock === true,
    skew: skewOf(options.clockSkewSeconds),
    maxAge: IDENTITY_MAX_AGE_S,
    fetch: options.fetch,
  });
  if (
    typeof claims.nickname !== "string" ||
    typeof claims.scope !== "string" ||
    !claims.scope.split(" ").includes("identify") ||
    typeof claims.iid !== "string" ||
    (claims.mode !== "live" && claims.mode !== "test")
  )
    fail(
      "malformed",
      "nickname, scope with identify, iid and mode are required",
    );
  if (
    typeof options.nonce !== "string" ||
    options.nonce.length === 0 ||
    claims.nonce !== options.nonce
  )
    fail("nonce_mismatch");
  if (claims.mode === "test" && options.allowTestMode === false)
    fail("test_refused", "a token from the owner's test mode");
  return {
    subject: claims.sub as string,
    nickname: claims.nickname as string,
    scopes: (claims.scope as string).split(" ").filter(Boolean),
    instanceId: claims.iid as string,
    mode: claims.mode as "live" | "test",
    id: claims.jti as string,
    issuedAt: new Date((claims.iat as number) * 1000),
    expiresAt: new Date((claims.exp as number) * 1000),
  };
}

/**
 * Verifies a data event token posted to your data events URL as
 * `{"event_token": "<jwt>"}`. Deduplicate by the returned `id`; act on the
 * event within 15 days.
 */
export async function verifyEventToken(
  token: string,
  options: VerifyEventOptions,
): Promise<VerifiedEvent> {
  const claims = await verifyToken(token, {
    typ: EVENT_TOKEN_TYPE,
    appId: options.appId,
    jwksUrl: options.jwksUrl,
    issuer: options.issuer,
    allowMock: false,
    skew: DEFAULT_SKEW_S,
    maxAge: EVENT_MAX_AGE_S,
    fetch: options.fetch,
  });
  const event = claims.event;
  if (!(DATA_EVENTS as readonly unknown[]).includes(event))
    fail("malformed", "unknown event");
  const renamed = event === "nickname_changed";
  if (
    renamed
      ? typeof claims.nickname !== "string"
      : claims.nickname !== undefined
  )
    fail("malformed", "nickname comes only with nickname_changed");
  const result: VerifiedEvent = {
    subject: claims.sub as string,
    event: event as DataEvent,
    id: claims.jti as string,
    issuedAt: new Date((claims.iat as number) * 1000),
  };
  if (renamed) result.nickname = claims.nickname as string;
  return result;
}
