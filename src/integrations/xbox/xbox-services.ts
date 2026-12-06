import "server-only";
import { z } from "zod";
import {
  failed,
  logXboxStatus,
  readJson,
  xboxRequest,
  type XboxResult,
} from "./xbox-http";

/**
 * Xbox's half, as the Xbox documentation gives it:
 *
 * 1. `user.auth.xboxlive.com/user/authenticate` turns the Microsoft access
 *    token (`RpsTicket: d=<token>`, the form for tokens from the Microsoft
 *    identity platform) into an Xbox User Token.
 * 2. `xsts.auth.xboxlive.com/xsts/authorize` turns the User Token into an
 *    XSTS token for the relying party `http://xboxlive.com`, the one Xbox
 *    lists for its own `*.xboxlive.com` services, with the player's display
 *    claims (`xui`: user hash, XUID, Gamertag).
 * 3. `profile.xboxlive.com/users/batch/profile/settings` (contract 2), called
 *    with that token, confirms the XUID and gives the Gamertag and picture.
 *
 * The tokens themselves are opaque here: an XSTS token is encrypted for its
 * relying party and is not ours to open. What identifies the player is what
 * Xbox answers over TLS, checked to agree between steps 2 and 3. No
 * certificate is used on these calls; Xbox does not take the app's assertion.
 */
export const XBOX_USER_AUTHENTICATE =
  "https://user.auth.xboxlive.com/user/authenticate";
export const XBOX_XSTS_AUTHORIZE =
  "https://xsts.auth.xboxlive.com/xsts/authorize";
export const XBOX_PROFILE_SETTINGS =
  "https://profile.xboxlive.com/users/batch/profile/settings";
export const XBOX_RELYING_PARTY = "http://xboxlive.com";

const XuiClaims = z.object({ uhs: z.string().min(1) }).passthrough();
const TokenAnswer = z.object({
  Token: z.string().min(1),
  NotAfter: z.string(),
  DisplayClaims: z.object({ xui: z.array(XuiClaims).min(1) }),
});
const XstsRefusal = z.object({ XErr: z.coerce.number() }).passthrough();
const ProfileAnswer = z.object({
  profileUsers: z
    .array(
      z.object({
        id: z.string(),
        settings: z.array(z.object({ id: z.string(), value: z.string() })),
      }),
    )
    .min(1),
});

/** An unsigned 64-bit number in decimal, no leading zero. */
const XUID = /^[1-9][0-9]{0,19}$/;
const validXuid = (value: string) =>
  XUID.test(value) && BigInt(value) <= 18446744073709551615n;

export type XboxToken = { token: string; userHash: string; notAfter: number };
export type XboxPlayer = {
  xuid: string;
  gamertag: string;
  gamerpicUrl: string | null;
};

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
    "x-xbl-contract-version": "1",
  },
  body: JSON.stringify(body),
});

/** A token that has already lapsed is as good as none. */
function live(notAfter: string, now: number): number | null {
  const at = Date.parse(notAfter);
  return Number.isFinite(at) && at > now ? at : null;
}

export async function requestUserToken(
  accessToken: string,
  now = Date.now(),
): Promise<XboxResult<XboxToken>> {
  const response = await xboxRequest(
    "xbox/user-token",
    XBOX_USER_AUTHENTICATE,
    json({
      RelyingParty: "http://auth.xboxlive.com",
      TokenType: "JWT",
      Properties: {
        AuthMethod: "RPS",
        SiteName: "user.auth.xboxlive.com",
        RpsTicket: `d=${accessToken}`,
      },
    }),
  );
  if (!response) return failed("unavailable");
  if (!response.ok) {
    logXboxStatus("xbox/user-token", response.status);
    return failed(response.status >= 500 ? "unavailable" : "invalid");
  }
  const answer = TokenAnswer.safeParse(await readJson(response));
  const notAfter = answer.success ? live(answer.data.NotAfter, now) : null;
  if (!answer.success || notAfter === null) {
    logXboxStatus("xbox/user-token", response.status, "unexpected answer");
    return failed("invalid");
  }
  return {
    ok: true,
    value: {
      token: answer.data.Token,
      userHash: answer.data.DisplayClaims.xui[0].uhs,
      notAfter,
    },
  };
}

export async function requestXstsToken(
  userToken: string,
  now = Date.now(),
): Promise<XboxResult<XboxToken & { xuid: string }>> {
  const response = await xboxRequest(
    "xbox/xsts",
    XBOX_XSTS_AUTHORIZE,
    json({
      RelyingParty: XBOX_RELYING_PARTY,
      TokenType: "JWT",
      Properties: { SandboxId: "RETAIL", UserTokens: [userToken] },
    }),
  );
  if (!response) return failed("unavailable");
  const payload = await readJson(response);
  if (response.status === 401) {
    // XSTS says why in `XErr`. The number is logged, the person is told that
    // Xbox refused the account; the callback does not guess which reason.
    const refusal = XstsRefusal.safeParse(payload);
    logXboxStatus(
      "xbox/xsts",
      401,
      refusal.success ? `XErr ${refusal.data.XErr}` : undefined,
    );
    return failed("refused");
  }
  if (!response.ok) {
    logXboxStatus("xbox/xsts", response.status);
    return failed(response.status >= 500 ? "unavailable" : "invalid");
  }
  const answer = TokenAnswer.safeParse(payload);
  const notAfter = answer.success ? live(answer.data.NotAfter, now) : null;
  const claims = answer.success ? answer.data.DisplayClaims.xui[0] : null;
  const xuid = typeof claims?.xid === "string" ? claims.xid : "";
  if (!answer.success || notAfter === null || !claims || !validXuid(xuid)) {
    logXboxStatus("xbox/xsts", response.status, "unexpected answer");
    return failed("invalid");
  }
  return {
    ok: true,
    value: { token: answer.data.Token, userHash: claims.uhs, notAfter, xuid },
  };
}

/** Xbox picture addresses come as http; the same host serves them over https. */
function secureGamerpic(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!/(^|\.)xboxlive\.com$/i.test(url.hostname)) return null;
    url.protocol = "https:";
    const text = url.toString();
    return text.length <= 2048 ? text : null;
  } catch {
    return null;
  }
}

export async function readXboxProfile(
  xsts: XboxToken & { xuid: string },
): Promise<XboxResult<XboxPlayer>> {
  const response = await xboxRequest("xbox/profile", XBOX_PROFILE_SETTINGS, {
    method: "POST",
    headers: {
      Authorization: `XBL3.0 x=${xsts.userHash};${xsts.token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-xbl-contract-version": "2",
    },
    body: JSON.stringify({
      userIds: [xsts.xuid],
      settings: ["Gamertag", "GameDisplayPicRaw"],
    }),
  });
  if (!response) return failed("unavailable");
  if (!response.ok) {
    logXboxStatus("xbox/profile", response.status);
    return failed(response.status >= 500 ? "unavailable" : "invalid");
  }
  const answer = ProfileAnswer.safeParse(await readJson(response));
  const user = answer.success ? answer.data.profileUsers[0] : null;
  const setting = (id: string) =>
    user?.settings.find((entry) => entry.id === id)?.value;
  const gamertag = setting("Gamertag")?.trim() ?? "";
  // The profile must be the player XSTS named. Anything else is refused
  // rather than linked.
  if (
    !user ||
    user.id !== xsts.xuid ||
    !gamertag ||
    gamertag.length > 32 ||
    /[\u0000-\u001f\u007f]/.test(gamertag)
  ) {
    logXboxStatus("xbox/profile", response.status, "unexpected answer");
    return failed("invalid");
  }
  return {
    ok: true,
    value: {
      xuid: user.id,
      gamertag,
      gamerpicUrl: secureGamerpic(setting("GameDisplayPicRaw")),
    },
  };
}

/**
 * From a Microsoft access token to the player, steps 1 to 3, keeping the XSTS
 * token for a caller that asks Xbox something more with it (presence).
 */
export async function identifyXboxSession(
  accessToken: string,
): Promise<
  XboxResult<{ player: XboxPlayer; xsts: XboxToken & { xuid: string } }>
> {
  const user = await requestUserToken(accessToken);
  if (!user.ok) return user;
  const xsts = await requestXstsToken(user.value.token);
  if (!xsts.ok) return xsts;
  const player = await readXboxProfile(xsts.value);
  if (!player.ok) return player;
  return { ok: true, value: { player: player.value, xsts: xsts.value } };
}

/** From a Microsoft access token to the player: steps 1 to 3. */
export async function identifyXboxPlayer(
  accessToken: string,
): Promise<XboxResult<XboxPlayer>> {
  const session = await identifyXboxSession(accessToken);
  return session.ok ? { ok: true, value: session.value.player } : session;
}
