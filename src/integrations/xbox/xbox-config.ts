import "server-only";
import { SITE_URL } from "@/server/seo/seo";
import { logIntegrationFailure } from "@/server/logging/server-log";
import {
  loadAssertionCredential,
  readPem,
  type AssertionCredential,
} from "./client-assertion";
import { readTokenKeys, type TokenKeyRing } from "./token-seal";

/**
 * Everything the Xbox link needs from the environment, read once and checked.
 *
 * - `XBOX_CLIENT_ID`: the app's Application (client) ID in Microsoft Entra.
 * - `XBOX_CERTIFICATE` and `XBOX_PRIVATE_KEY`: the certificate registered on
 *   the app and its private key (PEM, PEM with `\n`, or base64 of the PEM).
 * - `XBOX_PREVIOUS_CERTIFICATE` and `XBOX_PREVIOUS_PRIVATE_KEY`: optional, the
 *   pair being retired during a rotation. Tried only when Microsoft says the
 *   current certificate is not registered on the app.
 * - `XBOX_TOKEN_KEYS`: the keys that seal stored refresh tokens
 *   (token-seal.ts).
 *
 * Server-only: none of these may reach a browser bundle.
 */
export type XboxConfig = {
  clientId: string;
  credentials: AssertionCredential[];
  tokenKeys: TokenKeyRing;
};

let cached: { signature: string; config: XboxConfig | null } | undefined;

function signatureOf(env: NodeJS.ProcessEnv) {
  return [
    env.XBOX_CLIENT_ID,
    env.XBOX_CERTIFICATE,
    env.XBOX_PRIVATE_KEY,
    env.XBOX_PREVIOUS_CERTIFICATE,
    env.XBOX_PREVIOUS_PRIVATE_KEY,
    env.XBOX_TOKEN_KEYS,
  ].join("\u0000");
}

function credentialFrom(
  certificate: string | undefined,
  privateKey: string | undefined,
  label: string,
): AssertionCredential | null {
  const certificatePem = readPem(certificate);
  const privateKeyPem = readPem(privateKey);
  if (!certificatePem || !privateKeyPem) return null;
  try {
    return loadAssertionCredential(certificatePem, privateKeyPem);
  } catch (error) {
    // The message names the problem (expired, too short, mismatched), never
    // the key.
    logIntegrationFailure(`xbox/config ${label}`, error);
    return null;
  }
}

/** The checked configuration, or null when the link cannot run. */
export function xboxConfig(
  env: NodeJS.ProcessEnv = process.env,
): XboxConfig | null {
  const signature = signatureOf(env);
  if (cached?.signature === signature) return cached.config;
  const clientId = env.XBOX_CLIENT_ID?.trim() ?? "";
  const current = credentialFrom(
    env.XBOX_CERTIFICATE,
    env.XBOX_PRIVATE_KEY,
    "current",
  );
  const previous = credentialFrom(
    env.XBOX_PREVIOUS_CERTIFICATE,
    env.XBOX_PREVIOUS_PRIVATE_KEY,
    "previous",
  );
  const tokenKeys = readTokenKeys(env.XBOX_TOKEN_KEYS);
  if (clientId && !tokenKeys && env.XBOX_TOKEN_KEYS)
    logIntegrationFailure("xbox/config", "XBOX_TOKEN_KEYS is malformed");
  const config =
    clientId && current && tokenKeys
      ? {
          clientId,
          credentials: previous ? [current, previous] : [current],
          tokenKeys,
        }
      : null;
  cached = { signature, config };
  return config;
}

export function xboxConfigured(): boolean {
  return xboxConfig() !== null;
}

/**
 * Where Microsoft sends people back. Built from the site's own origin, never
 * from the request, and matched exactly against the Redirect URI registered
 * on the app: localhost only in development without a site URL, like Twitch.
 *
 * `XBOX_REDIRECT_URI` overrides it for a local run of a production build
 * (the browser-test server on port 3100 is built with the public site URL):
 * only a localhost callback or an https one, ending in /api/xbox/callback, and
 * it has to be registered on the app like the production one.
 */
export function xboxRedirectUri(): string {
  const override = process.env.XBOX_REDIRECT_URI?.trim();
  if (
    override &&
    /^(https:\/\/[^/]+|http:\/\/localhost(:\d+)?)\/api\/xbox\/callback$/.test(
      override,
    )
  )
    return override;
  if (
    process.env.NODE_ENV !== "production" &&
    !process.env.NEXT_PUBLIC_SITE_URL
  )
    return "http://localhost:3000/api/xbox/callback";
  return `${SITE_URL}/api/xbox/callback`;
}

/** The anti-forgery state and the PKCE verifier, between the two halves. */
export const XBOX_STATE_COOKIE = "xbox_oauth_state";
export const XBOX_VERIFIER_COOKIE = "xbox_oauth_verifier";
/** Only the connect and callback routes need to see them. */
export const XBOX_COOKIE_PATH = "/api/xbox";
