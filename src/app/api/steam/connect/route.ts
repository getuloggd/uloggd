import { NextResponse, type NextRequest } from "next/server";
import { getAuthSession } from "@/server/auth/session";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { STATE_COOKIE_OPTIONS } from "@/integrations/better-auth/cookies";
import { connectStateValue } from "@/features/connections/connect-state";
import { hasLocale } from "@/shared/i18n/dictionaries";
import {
  STEAM_STATE_COOKIE,
  steamAuthorizeUrl,
} from "@/integrations/steam/steam-openid";

export const runtime = "nodejs";

/** Starts the Steam connect flow. */
export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("lang");
  const lang = hasLocale(requested ?? "") ? requested! : "pt-BR";

  const current = await getAuthSession();
  const user = current?.user;
  if (!user) return NextResponse.redirect(publicUrl(`/${lang}/login`));

  if (mfaChallengeRequired(current))
    return NextResponse.redirect(
      publicUrl(`/${lang}/auth/mfa?next=/${lang}/settings`),
    );

  // OpenID 2.0 has no state parameter, so this rides in `return_to`, which
  // Steam signs and echoes back. The cookie also names the account starting
  // this, which the callback must still be signed in as.
  const nonce = crypto.randomUUID();
  const response = NextResponse.redirect(steamAuthorizeUrl(nonce));
  response.cookies.set(
    STEAM_STATE_COOKIE,
    connectStateValue({ nonce, lang, profileId: user.id }),
    {
      ...STATE_COOKIE_OPTIONS,
      httpOnly: true,
      maxAge: 600,
    },
  );
  return response;
}
