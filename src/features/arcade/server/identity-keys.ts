import "server-only";
import {
  createECDH,
  createPrivateKey,
  randomUUID,
  sign,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";

/**
 * The keys that sign Arcade identity and data event tokens (arcade.md 5.2 to
 * 5.5), and the JWKS game servers verify them with.
 *
 * `ARCADE_ID_KEYS` is a JSON array of `{kid, d, x, y, state}` P-256 keys with
 * exactly one `state: "sign"`; the others are `verify`, published so tokens
 * signed before a rotation keep verifying. It is a runtime secret set on every
 * replica (never in `.env.local`); without it identity and data events are
 * off, and the routes answer `identity_unavailable`. The owner makes a key
 * with `scripts/arcade/generate-identity-key.mjs`.
 *
 * ES256 through `node:crypto`, with `dsaEncoding: "ieee-p1363"` so the
 * signature is the raw 64 bytes JWS wants, not DER. No JOSE library: the
 * header is fixed, and the verifier in `@uloggd/arcade-sdk/server` refuses
 * anything but exactly `{alg, typ, kid}`.
 *
 * Every replica reads the same variable, so any replica signs and any
 * replica's JWKS lists the same keys. Nothing here is state.
 */

export type ArcadeTokenType =
  "uloggd-arcade-id+jwt" | "uloggd-arcade-event+jwt";

/** How long each kind of token lives, in seconds (arcade-contract.md 5). */
const LIFETIME: Record<ArcadeTokenType, number> = {
  "uloggd-arcade-id+jwt": 300,
  "uloggd-arcade-event+jwt": 7 * 24 * 60 * 60,
};

const PRODUCTION_ISSUER = "https://uloggd.com";
/** The site under test; game servers in E2E fetch the JWKS from it. */
const E2E_ISSUER = "http://localhost:3100";

type LoadedKey = {
  kid: string;
  state: "sign" | "verify";
  x: string;
  y: string;
  privateKey: KeyObject;
};
type KeySet =
  | { ok: true; signing: LoadedKey; keys: LoadedKey[] }
  | { ok: false; reason: string | null };

const KID = /^arc-[0-9]{4}-(?:0[1-9]|1[0-2])(?:-[a-z0-9]{1,16})?$/;
const COORDINATE = /^[A-Za-z0-9_-]{43}$/;
const FIELDS = new Set([
  "kid",
  "d",
  "x",
  "y",
  "state",
  "kty",
  "crv",
  "alg",
  "use",
]);
/** Fields of a JWK the owner may paste as the key script wrote it, with their only valid values. */
const FIXED: Record<string, string> = {
  kty: "EC",
  crv: "P-256",
  alg: "ES256",
  use: "sig",
};

/** Why `ARCADE_ID_KEYS` was refused. Names fields and positions, never values. */
export class ArcadeKeysError extends Error {
  constructor(readonly reason: string) {
    super(`ARCADE_ID_KEYS is not usable: ${reason}.`);
    this.name = "ArcadeKeysError";
  }
}

/**
 * The array without one layer of quotes around it. Square Cloud's API returns
 * this value as '[...]', and the process may receive it so; the PostgreSQL
 * certificates are read the same way (postgres-tls.js). One layer only: a
 * value quoted twice is still refused. scripts/deploy/production-env.mjs
 * checks the replicas' value by the same rule.
 */
function unquoted(raw: string): string {
  if (raw.length > 1 && raw.startsWith("'") && raw.endsWith("'"))
    return raw.slice(1, -1).trim();
  if (raw.length > 1 && raw.startsWith('"') && raw.endsWith('"')) {
    let inner: unknown;
    try {
      inner = JSON.parse(raw);
    } catch {
      throw new ArcadeKeysError("it is quoted, but not as one string");
    }
    if (typeof inner === "string") return inner.trim();
  }
  return raw;
}

function parseKeys(raw: string): LoadedKey[] {
  const text = unquoted(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ArcadeKeysError("it is not JSON");
  }
  if (!Array.isArray(parsed) || parsed.length === 0)
    throw new ArcadeKeysError("it must be a non-empty JSON array");
  if (parsed.length > 8) throw new ArcadeKeysError("it holds more than 8 keys");
  const keys = parsed.map((entry, index): LoadedKey => {
    const at = `key ${index}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new ArcadeKeysError(`${at} is not an object`);
    const record = entry as Record<string, unknown>;
    for (const name of Object.keys(record))
      if (!FIELDS.has(name))
        throw new ArcadeKeysError(`${at} has an unknown field "${name}"`);
    for (const [name, value] of Object.entries(FIXED))
      if (name in record && record[name] !== value)
        throw new ArcadeKeysError(`${at} has ${name} other than ${value}`);
    const { kid, d, x, y, state } = record;
    if (typeof kid !== "string" || !KID.test(kid))
      throw new ArcadeKeysError(`${at} has no kid of the form arc-YYYY-MM`);
    for (const [name, value] of [
      ["d", d],
      ["x", x],
      ["y", y],
    ] as const)
      if (typeof value !== "string" || !COORDINATE.test(value))
        throw new ArcadeKeysError(
          `${kid}: ${name} is not a 32-byte base64url value`,
        );
    if (state !== "sign" && state !== "verify")
      throw new ArcadeKeysError(`${kid}: state must be "sign" or "verify"`);
    let privateKey: KeyObject;
    try {
      privateKey = createPrivateKey({
        key: { kty: "EC", crv: "P-256", d, x, y } as JsonWebKey,
        format: "jwk",
      });
    } catch {
      throw new ArcadeKeysError(`${kid}: not a valid P-256 key`);
    }
    // The public half is published from x and y, and an imported JWK keeps
    // them as given, so the point is derived again from d alone: a mismatch
    // would publish a key nobody signs with.
    const point = createECDH("prime256v1");
    point.setPrivateKey(Buffer.from(d as string, "base64url"));
    const derived = point.getPublicKey();
    if (
      derived.subarray(1, 33).toString("base64url") !== x ||
      derived.subarray(33).toString("base64url") !== y
    )
      throw new ArcadeKeysError(`${kid}: x and y do not belong to d`);
    return { kid, state, x: x as string, y: y as string, privateKey };
  });
  if (new Set(keys.map((key) => key.kid)).size !== keys.length)
    throw new ArcadeKeysError("two keys share a kid");
  const signing = keys.filter((key) => key.state === "sign");
  if (signing.length !== 1)
    throw new ArcadeKeysError(
      `exactly one key must have state "sign" (found ${signing.length})`,
    );
  return keys;
}

/**
 * Parsed once per value: every signature would otherwise re-parse the JSON
 * and re-import the keys. Keyed by the raw text so a test can switch it.
 */
let cached: { raw: string; set: KeySet } | null = null;
let reported: string | null = null;

function keySet(): KeySet {
  const raw = process.env.ARCADE_ID_KEYS?.trim() ?? "";
  if (cached?.raw === raw) return cached.set;
  let set: KeySet;
  if (!raw) set = { ok: false, reason: null };
  else
    try {
      const keys = parseKeys(raw);
      set = {
        ok: true,
        keys,
        signing: keys.find((key) => key.state === "sign")!,
      };
    } catch (error) {
      set = {
        ok: false,
        reason:
          error instanceof ArcadeKeysError
            ? error.reason
            : "it could not be read",
      };
    }
  cached = { raw, set };
  // Once per value: a malformed key set is a deploy mistake the owner has to
  // see in the replica's log, not a line on every request.
  if (!set.ok && set.reason && reported !== raw) {
    reported = raw;
    console.error(
      `[arcade] identity is off: ${new ArcadeKeysError(set.reason).message}`,
    );
  }
  return set;
}

/** Whether tokens can be signed: `ARCADE_ID_KEYS` is set and valid. */
export function arcadeSigningAvailable(): boolean {
  return keySet().ok;
}

/** `https://uloggd.com`, or the site under test when `ULOGGD_E2E=1`. */
export function arcadeIssuer(): string {
  return process.env.ULOGGD_E2E === "1" ? E2E_ISSUER : PRODUCTION_ISSUER;
}

const base64url = (value: string | Buffer) =>
  Buffer.from(value).toString("base64url");

/**
 * Signs one token with the current `sign` key.
 *
 * Adds `iss`, `iat` and `jti` when the claims leave them out, and `exp` from
 * the type's lifetime (300 s for identity, 7 days for data events). Refuses
 * an `iss` other than the site's and an `exp` beyond the lifetime, so a route
 * can shorten a token but never widen what one is worth. Throws when signing
 * is off; callers check `arcadeSigningAvailable()` first and answer
 * `identity_unavailable`.
 */
export function signArcadeToken(
  typ: ArcadeTokenType,
  claims: Record<string, unknown>,
): string {
  const set = keySet();
  if (!set.ok) throw new ArcadeKeysError(set.reason ?? "it is not set");
  if (!(typ in LIFETIME)) throw new Error(`Unknown Arcade token type: ${typ}`);
  const issuer = arcadeIssuer();
  if (claims.iss !== undefined && claims.iss !== issuer)
    throw new Error("An Arcade token's iss is always the site's own.");
  const iat =
    claims.iat === undefined ? Math.floor(Date.now() / 1000) : claims.iat;
  if (!Number.isSafeInteger(iat))
    throw new Error("An Arcade token's iat must be whole seconds.");
  const exp =
    claims.exp === undefined ? (iat as number) + LIFETIME[typ] : claims.exp;
  if (
    !Number.isSafeInteger(exp) ||
    (exp as number) <= (iat as number) ||
    (exp as number) > (iat as number) + LIFETIME[typ]
  )
    throw new Error(
      `An Arcade token's exp must fall within ${LIFETIME[typ]} s of its iat.`,
    );
  const payload = {
    ...claims,
    iss: issuer,
    iat,
    exp,
    jti: claims.jti === undefined ? randomUUID() : claims.jti,
  };
  const header = { alg: "ES256", typ, kid: set.signing.kid };
  const input = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = sign("sha256", Buffer.from(input), {
    key: set.signing.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${input}.${signature.toString("base64url")}`;
}

export type ArcadeJwk = {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
  kid: string;
  alg: "ES256";
  use: "sig";
};

/**
 * Every `sign` and `verify` key's public half, signing key first. Empty when
 * signing is off (unset or refused), which verifiers read as "no keys".
 */
export function arcadeJwks(): { keys: ArcadeJwk[] } {
  const set = keySet();
  if (!set.ok) return { keys: [] };
  return {
    keys: [set.signing, ...set.keys.filter((key) => key !== set.signing)].map(
      ({ kid, x, y }) => ({
        kty: "EC",
        crv: "P-256",
        x,
        y,
        kid,
        alg: "ES256",
        use: "sig",
      }),
    ),
  };
}
