import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * The Microsoft refresh token, sealed before it is stored.
 *
 * AES-256-GCM under a key the database never sees, with the account it
 * belongs to as additional data: a sealed token copied onto another account's
 * row does not open. Keys carry an id, so a new key can become the one that
 * seals while the old one still opens what it sealed (rotation, in
 * docs/operations/xbox-live.md). Every sync seals again with the current key.
 *
 * Form: `v1.<key id>.<iv>.<tag>.<ciphertext>`, base64url parts.
 */

export type TokenKeyRing = {
  current: { id: string; key: Buffer };
  keys: ReadonlyMap<string, Buffer>;
};

const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const VERSION = "v1";

/**
 * `XBOX_TOKEN_KEYS`: comma-separated `<id>:<base64 of 32 bytes>`, the first
 * one sealing. Null when unset or malformed, which leaves Xbox unconfigured.
 */
export function readTokenKeys(value: string | undefined): TokenKeyRing | null {
  const entries = (value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!entries.length) return null;
  const keys = new Map<string, Buffer>();
  for (const entry of entries) {
    const separator = entry.indexOf(":");
    const id = entry.slice(0, separator);
    const key = Buffer.from(entry.slice(separator + 1), "base64");
    if (separator < 1 || !KEY_ID.test(id) || key.length !== 32 || keys.has(id))
      return null;
    keys.set(id, key);
  }
  const [id, key] = keys.entries().next().value!;
  return { current: { id, key }, keys };
}

const context = (profileId: string) => Buffer.from(`uloggd:xbox:${profileId}`);

export function sealToken(
  ring: TokenKeyRing,
  token: string,
  profileId: string,
): { sealed: string; keyId: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ring.current.key, iv);
  cipher.setAAD(context(profileId));
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), body].map((part) =>
    part.toString("base64url"),
  );
  return {
    sealed: [VERSION, ring.current.id, ...parts].join("."),
    keyId: ring.current.id,
  };
}

/** The token, or null when it does not open: unknown key, tampered, or another account's. */
export function openToken(
  ring: TokenKeyRing,
  sealed: string,
  profileId: string,
): string | null {
  const [version, id, iv, tag, body, ...rest] = sealed.split(".");
  const key = id ? ring.keys.get(id) : undefined;
  if (version !== VERSION || !key || !iv || !tag || !body || rest.length)
    return null;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(context(profileId));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(body, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
