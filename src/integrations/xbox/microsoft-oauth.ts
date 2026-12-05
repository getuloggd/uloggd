import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { clientAssertion } from "./client-assertion";
import type { XboxConfig } from "./xbox-config";
import {
  failed,
  logXboxStatus,
  readJson,
  xboxRequest,
  type XboxResult,
} from "./xbox-http";

/**
 * Microsoft's half: the OAuth 2.0 authorization code flow on the Microsoft
 * identity platform, for personal accounts (`consumers`), as the Xbox guide
 * "XBOX services sign-in for title websites" gives it.
 *
 * The scopes are the guide's two and nothing else: `XboxLive.signin` to
 * exchange for Xbox tokens, `XboxLive.offline_access` for the refresh token a
 * later sync needs. The guide says other scopes cannot be added to this
 * request, so there is no `openid` and no ID token: who the player is comes
 * from Xbox's own answers, server to server, never from a token decoded here.
 */
export const MICROSOFT_AUTHORIZE =
  "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";
export const MICROSOFT_TOKEN =
  "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
export const XBOX_SCOPES = "XboxLive.signin XboxLive.offline_access";

const CLIENT_ASSERTION_TYPE =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
/**
 * Microsoft's code for an assertion signed with a certificate the app does
 * not have registered: the one answer that makes trying the previous
 * certificate worthwhile (a rotation half done).
 */
const UNREGISTERED_CERTIFICATE = 700027;

/** PKCE (RFC 7636): a verifier kept by the server, its S256 challenge sent. */
export function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function microsoftAuthorizeUrl(options: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): URL {
  const url = new URL(MICROSOFT_AUTHORIZE);
  url.searchParams.set("client_id", options.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", options.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", XBOX_SCOPES);
  url.searchParams.set("state", options.state);
  url.searchParams.set("code_challenge", options.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  // Microsoft remembers the last account; asking lets somebody link a
  // different one, and shows which account is being linked.
  url.searchParams.set("prompt", "select_account");
  return url;
}

const TokenAnswer = z.object({
  token_type: z.string().regex(/^bearer$/i),
  access_token: z.string().min(1),
  expires_in: z.coerce.number().int().positive(),
  scope: z.string(),
  refresh_token: z.string().min(1).optional(),
});

const ErrorAnswer = z.object({
  error: z.string(),
  error_codes: z.array(z.number()).optional(),
});

export type MicrosoftTokens = {
  accessToken: string;
  /** Present when `XboxLive.offline_access` was granted. */
  refreshToken: string | null;
  expiresAt: number;
};

type Grant =
  | { kind: "code"; code: string; verifier: string; redirectUri: string }
  | { kind: "refresh"; refreshToken: string };

/**
 * Redeems a code or a refresh token, authenticating the app with a
 * certificate assertion. `expired` is Microsoft's `invalid_grant`: a code
 * already used or too old, or a refresh token revoked or expired.
 */
export async function redeemMicrosoftGrant(
  config: XboxConfig,
  grant: Grant,
  now = Date.now,
): Promise<XboxResult<MicrosoftTokens>> {
  for (const [index, credential] of config.credentials.entries()) {
    const body = new URLSearchParams({
      client_id: config.clientId,
      scope: XBOX_SCOPES,
      client_assertion_type: CLIENT_ASSERTION_TYPE,
      client_assertion: clientAssertion(
        credential,
        config.clientId,
        MICROSOFT_TOKEN,
        now(),
      ),
      ...(grant.kind === "code"
        ? {
            grant_type: "authorization_code",
            code: grant.code,
            redirect_uri: grant.redirectUri,
            code_verifier: grant.verifier,
          }
        : { grant_type: "refresh_token", refresh_token: grant.refreshToken }),
    });
    const response = await xboxRequest(
      "xbox/microsoft-token",
      MICROSOFT_TOKEN,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body,
      },
    );
    if (!response) return failed("unavailable");
    const payload = await readJson(response);

    if (response.ok) {
      const answer = TokenAnswer.safeParse(payload);
      if (!answer.success || !/\bxboxlive\.signin\b/i.test(answer.data.scope)) {
        logXboxStatus(
          "xbox/microsoft-token",
          response.status,
          "unexpected answer",
        );
        return failed("invalid");
      }
      return {
        ok: true,
        value: {
          accessToken: answer.data.access_token,
          refreshToken: answer.data.refresh_token ?? null,
          expiresAt: now() + answer.data.expires_in * 1000,
        },
      };
    }

    const error = ErrorAnswer.safeParse(payload);
    const codes = error.success ? (error.data.error_codes ?? []) : [];
    logXboxStatus(
      "xbox/microsoft-token",
      response.status,
      error.success
        ? `${error.data.error} ${codes.join(",")}`.trim()
        : undefined,
    );
    if (
      codes.includes(UNREGISTERED_CERTIFICATE) &&
      index < config.credentials.length - 1
    )
      continue;
    if (response.status >= 500) return failed("unavailable");
    if (error.success && error.data.error === "invalid_grant")
      return failed("expired");
    return failed("invalid");
  }
  return failed("invalid");
}
