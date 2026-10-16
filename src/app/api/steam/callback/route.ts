import { NextResponse, type NextRequest } from "next/server";
import { getAuthSession } from "@/server/auth/session";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { connectSteam } from "@/features/connections/server/connect-provider";
import {
  readConnectState,
  startedBy,
} from "@/features/connections/connect-state";
import { hasLocale } from "@/shared/i18n/dictionaries";
import {
  STEAM_STATE_COOKIE,
  verifySteamCallback,
} from "@/integrations/steam/steam-openid";
import { getSteamPlayer } from "@/integrations/steam/steam";

export const runtime = "nodejs";

/**
 * Where Steam sends people back after they sign in.
 *
 * Nothing here has to be registered anywhere: Steam's OpenID accepts any
 * return address under the realm it was given, which is why the signature
 * check below is the whole of the security rather than a formality.
 */
export async function GET(request: NextRequest) {
  const started = readConnectState(
    request.cookies.get(STEAM_STATE_COOKIE)?.value,
  );
  const lang = started && hasLocale(started.lang) ? started.lang : "pt-BR";
  const back = publicUrl(`/${lang}/settings?tab=connections`);

  const finish = (status: string) => {
    back.searchParams.set("steam", status);
    const response = NextResponse.redirect(back);
    response.cookies.delete(STEAM_STATE_COOKIE);
    return response;
  };

  // Steam sends this when somebody backs out of the sign-in page.
  if (request.nextUrl.searchParams.get("openid.mode") === "cancel")
    return finish("cancelled");
  if (!started) return finish("failed");

  const current = await getAuthSession();
  const user = current?.user;
  if (!user || mfaChallengeRequired(current)) return finish("failed");
  // Another account became active in this browser after this one started
  // the connect ("Mudar de conta"): the Steam account was offered to that
  // one, not to this.
  if (!startedBy(started, user.id))
    return finish(started.profileId ? "account_changed" : "failed");

  const steamId = await verifySteamCallback(
    request.nextUrl.searchParams,
    started.nonce,
  );
  if (!steamId) return finish("failed");

  // The display name is a convenience, not a requirement: it needs an API key
  // the deployment may not have, and a connection that refused to complete
  // over a missing nickname would be a worse trade than a numeric id on
  // screen until the key arrives.
  const player = await getSteamPlayer(steamId);

  try {
    const { error } = await connectSteam(
      user,
      steamId,
      player?.persona ?? null,
    );
    if (error) return finish(error.code === "23505" ? "taken" : "failed");
  } catch {
    return finish("failed");
  }

  return finish("connected");
}
