import { NextResponse, type NextRequest } from "next/server";
import { getAuthSession } from "@/server/auth/session";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { STATE_COOKIE_OPTIONS } from "@/integrations/better-auth/cookies";
import { connectStateValue } from "@/features/connections/connect-state";
import { hasLocale } from "@/shared/i18n/dictionaries";
import {
  microsoftAuthorizeUrl,
  pkcePair,
} from "@/integrations/xbox/microsoft-oauth";
import {
  XBOX_COOKIE_PATH,
  XBOX_STATE_COOKIE,
  XBOX_VERIFIER_COOKIE,
  xboxConfig,
  xboxRedirectUri,
} from "@/integrations/xbox/xbox-config";

export const runtime = "nodejs";

/**
 * Starts linking an Xbox account: the person leaves for Microsoft's sign-in
 * and comes back to /api/xbox/callback with Microsoft's answer.
 *
 * Two cookies go with them, both httpOnly and only sent to /api/xbox: the
 * state (nonce, language, the account that started this) and the PKCE
 * verifier, whose challenge is in the authorize URL. A code that reaches the
 * callback without this browser's verifier cannot be redeemed.
 */
export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("lang");
  const lang = hasLocale(requested ?? "") ? requested! : "pt-BR";
  const settings = publicUrl(`/${lang}/settings?tab=connections`);

  const config = xboxConfig();
  if (!config) {
    settings.searchParams.set("xbox", "unavailable");
    return NextResponse.redirect(settings);
  }

  const current = await getAuthSession();
  const user = current?.user;
  if (!user) return NextResponse.redirect(publicUrl(`/${lang}/login`));
  if (mfaChallengeRequired(current))
    return NextResponse.redirect(
      publicUrl(`/${lang}/auth/mfa?next=/${lang}/settings`),
    );

  const state = crypto.randomUUID();
  const { verifier, challenge } = pkcePair();
  const response = NextResponse.redirect(
    microsoftAuthorizeUrl({
      clientId: config.clientId,
      redirectUri: xboxRedirectUri(),
      state,
      codeChallenge: challenge,
    }),
  );
  const cookie = {
    ...STATE_COOKIE_OPTIONS,
    httpOnly: true,
    path: XBOX_COOKIE_PATH,
    maxAge: 600,
  };
  response.cookies.set(
    XBOX_STATE_COOKIE,
    connectStateValue({ nonce: state, lang, profileId: user.id }),
    cookie,
  );
  response.cookies.set(XBOX_VERIFIER_COOKIE, verifier, cookie);
  return response;
}
