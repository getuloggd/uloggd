import "server-only";
import {
  constants,
  createHash,
  createPrivateKey,
  randomUUID,
  sign,
  X509Certificate,
  type KeyObject,
} from "node:crypto";

/**
 * The application proving who it is to Microsoft with a certificate instead
 * of a client secret: a short JWT signed with the private key whose
 * certificate is registered on the app in Microsoft Entra ID ("private_key_jwt"
 * in OpenID Connect).
 *
 * The format follows Microsoft's current "certificate credentials" page: PS256
 * (RSA with PSS padding over SHA-256), the certificate named by `x5t#S256`
 * (the base64url SHA-256 of its DER encoding), and `aud`, `iss`, `sub`,
 * `jti`, `nbf`, `iat` and `exp` claims. Only Microsoft's token endpoint
 * takes it; the Xbox endpoints after it are called with the user's tokens.
 */

/** A certificate with its private key, ready to sign assertions. */
export type AssertionCredential = {
  /** `x5t#S256`: what Microsoft looks the registered certificate up by. */
  thumbprint: string;
  key: KeyObject;
  /** When the certificate stops being valid (ISO), for the operator. */
  notAfter: string;
};

/** Five minutes, the longest Microsoft recommends. */
const ASSERTION_LIFETIME_SECONDS = 300;
const MINIMUM_RSA_BITS = 2048;

const base64url = (value: Buffer | string) =>
  Buffer.from(value).toString("base64url");

/**
 * A PEM block from an environment variable: as it is, with its line breaks
 * written as `\n` (one-line `.env` values), or base64 of the whole PEM (a
 * host whose variables cannot hold line breaks).
 */
export function readPem(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const text = raw.includes("-----BEGIN")
    ? raw
    : Buffer.from(raw, "base64").toString("utf8");
  if (!text.includes("-----BEGIN")) return null;
  return text.replace(/\\n/g, "\n");
}

/**
 * Checks the pair before anything is signed with it, so a wrong variable
 * fails at start with a reason instead of as an opaque refusal at the end of
 * somebody's sign-in. Throws with a message that names no secret.
 */
export function loadAssertionCredential(
  certificatePem: string,
  privateKeyPem: string,
  now = Date.now(),
): AssertionCredential {
  const certificate = new X509Certificate(certificatePem);
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== "rsa")
    throw new Error("the Xbox certificate key must be RSA");
  const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  if (bits < MINIMUM_RSA_BITS)
    throw new Error(
      `the Xbox certificate key has ${bits} bits; at least ${MINIMUM_RSA_BITS} are required`,
    );
  if (!certificate.checkPrivateKey(key))
    throw new Error("the Xbox private key does not belong to its certificate");
  const notAfter = new Date(certificate.validTo);
  if (!(notAfter.getTime() > now))
    throw new Error("the Xbox certificate has expired");
  return {
    thumbprint: base64url(
      createHash("sha256").update(certificate.raw).digest(),
    ),
    key,
    notAfter: notAfter.toISOString(),
  };
}

/** One signed assertion, for one request to `audience` (the token URL). */
export function clientAssertion(
  credential: AssertionCredential,
  clientId: string,
  audience: string,
  now = Date.now(),
): string {
  const issuedAt = Math.floor(now / 1000);
  const header = {
    alg: "PS256",
    typ: "JWT",
    "x5t#S256": credential.thumbprint,
  };
  const payload = {
    aud: audience,
    iss: clientId,
    sub: clientId,
    jti: randomUUID(),
    nbf: issuedAt,
    iat: issuedAt,
    exp: issuedAt + ASSERTION_LIFETIME_SECONDS,
  };
  const input = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = sign("sha256", Buffer.from(input), {
    key: credential.key,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    // RFC 7518: PS256 salts with as many bytes as the hash has.
    saltLength: 32,
  });
  return `${input}.${base64url(signature)}`;
}
