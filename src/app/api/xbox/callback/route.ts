import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthSession } from "@/server/auth/session";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import {
  readConnectState,
  startedBy,
} from "@/features/connections/connect-state";
import type { XboxConnectResult } from "@/features/connections/xbox-connection";
import { connectXbox } from "@/features/connections/server/xbox-connection";
import { forgetXboxPresence } from "@/features/connections/server/xbox-presence";
import { claimXboxState } from "@/features/connections/server/xbox-state";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { redeemMicrosoftGrant } from "@/integrations/xbox/microsoft-oauth";
import { sealToken } from "@/integrations/xbox/token-seal";
import {
  XBOX_COOKIE_PATH,
  XBOX_STATE_COOKIE,
  XBOX_VERIFIER_COOKIE,
  xboxConfig,
  xboxRedirectUri,
} from "@/integrations/xbox/xbox-config";
import { identifyXboxPlayer } from "@/integrations/xbox/xbox-services";
import { logIntegrationStatus } from "@/server/logging/server-log";

export const runtime = "nodejs";

const same = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * Where Microsoft sends people back: the Redirect URI registered on the app
 * (https://uloggd.com/api/xbox/callback), matched exactly, so it has no
 * locale and no query of its own.
 *
 * In order, and refusing rather than guessing at every step: the state must
 * be this browser's and unused, the account signed in must be the one that
 * started, the code is redeemed with the PKCE verifier and the certificate
 * assertion, Xbox names the player, and the database links the XUID, refusing
 * one already linked elsewhere. The Microsoft access token is dropped here;
 * only the refresh token is kept, sealed.
 */
export async function GET(request: NextRequest) {
  const started = readConnectState(
    request.cookies.get(XBOX_STATE_COOKIE)?.value,
  );
  const verifier = request.cookies.get(XBOX_VERIFIER_COOKIE)?.value ?? "";
  const lang = started && hasLocale(started.lang) ? started.lang : "pt-BR";
  const back = publicUrl(`/${lang}/settings?tab=connections`);

  const finish = (status: XboxConnectResult) => {
    back.searchParams.set("xbox", status);
    const response = NextResponse.redirect(back);
    // Single use, whatever happened.
    response.cookies.delete({
      name: XBOX_STATE_COOKIE,
      path: XBOX_COOKIE_PATH,
    });
    response.cookies.delete({
      name: XBOX_VERIFIER_COOKIE,
      path: XBOX_COOKIE_PATH,
    });
    return response;
  };

  const params = request.nextUrl.searchParams;
  const error = params.get("error");
  if (error) {
    // Pressing Cancel is `access_denied`, a choice rather than a failure.
    if (error === "access_denied") return finish("cancelled");
    logIntegrationStatus("xbox/authorize", 400, error.slice(0, 60));
    return finish("failed");
  }
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || !started || !verifier || !same(state, started.nonce))
    return finish("failed");

  const config = xboxConfig();
  if (!config) return finish("unavailable");

  const current = await getAuthSession();
  const user = current?.user;
  if (!user || mfaChallengeRequired(current)) return finish("failed");
  if (!startedBy(started, user.id))
    return finish(started.profileId ? "account_changed" : "failed");
  // Across replicas: the first arrival of a state wins, a second is a replay.
  if (!(await claimXboxState(started.nonce))) return finish("failed");

  const tokens = await redeemMicrosoftGrant(config, {
    kind: "code",
    code,
    verifier,
    redirectUri: xboxRedirectUri(),
  });
  if (!tokens.ok)
    return finish(tokens.failure === "unavailable" ? "unavailable" : "failed");

  const player = await identifyXboxPlayer(tokens.value.accessToken);
  if (!player.ok)
    return finish(
      player.failure === "refused"
        ? "refused"
        : player.failure === "unavailable"
          ? "unavailable"
          : "failed",
    );

  const sealed = tokens.value.refreshToken
    ? sealToken(config.tokenKeys, tokens.value.refreshToken, user.id)
    : null;
  const { error: failure } = await connectXbox(user, player.value, sealed);
  if (failure) return finish(failure.code === "23505" ? "taken" : "failed");
  await forgetXboxPresence(user.id);
  return finish("connected");
}
