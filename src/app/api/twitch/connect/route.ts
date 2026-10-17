import { NextResponse, type NextRequest } from "next/server";
import { getAuthSession } from "@/server/auth/session";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { STATE_COOKIE_OPTIONS } from "@/integrations/better-auth/cookies";
import { connectStateValue } from "@/features/connections/connect-state";
import { hasLocale } from "@/shared/i18n/dictionaries";
import {
  TWITCH_AUTHORIZE,
  TWITCH_STATE_COOKIE,
  twitchConfigured,
  twitchRedirectUri,
} from "@/integrations/twitch/twitch-oauth";

export const runtime = "nodejs";

/**
 * Starts the Twitch connect flow.
 *
 * A redirect rather than a form post, because the whole point is that the
 * person leaves the site, tells Twitch who they are, and comes back with
 * Twitch's answer instead of their own.
 */
export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("lang");
  const lang = hasLocale(requested ?? "") ? requested! : "pt-BR";
  const settings = publicUrl(`/${lang}/settings?tab=connections`);

  if (!twitchConfigured()) {
    settings.searchParams.set("twitch", "unavailable");
    return NextResponse.redirect(settings);
  }

  const current = await getAuthSession();
  const user = current?.user;
  if (!user) return NextResponse.redirect(publicUrl(`/${lang}/login`));

  if (mfaChallengeRequired(current))
    return NextResponse.redirect(
      publicUrl(`/${lang}/auth/mfa?next=/${lang}/settings`),
    );

  // Ties the callback to the browser that started this. Without it, anyone
  // could hand a signed-in person a callback URL carrying their own code and
  // have somebody else's channel written onto that person's profile.
  const state = crypto.randomUUID();
  const authorize = new URL(TWITCH_AUTHORIZE);
  authorize.searchParams.set("client_id", process.env.TWITCH_CLIENT_ID!);
  authorize.searchParams.set("redirect_uri", twitchRedirectUri());
  authorize.searchParams.set("response_type", "code");
  // No scopes. Reading who the token belongs to needs none, and asking for
  // more would be collecting what the site never uses.
  authorize.searchParams.set("scope", "");
  authorize.searchParams.set("state", state);
  // Twitch remembers an approval, so a second connect would silently reuse the
  // first account. Forcing the screen is what lets somebody switch channels,
  // and lets them see what they are approving each time.
  authorize.searchParams.set("force_verify", "true");

  const response = NextResponse.redirect(authorize);
  // With the account starting this, which the callback must still be signed
  // in as: a browser can hold several and switch between them meanwhile.
  response.cookies.set(
    TWITCH_STATE_COOKIE,
    connectStateValue({ nonce: state, lang, profileId: user.id }),
    {
      ...STATE_COOKIE_OPTIONS,
      // This one never has to be read by script, just like the session cookies, so
      // it gets the protection they cannot have.
      httpOnly: true,
      maxAge: 600,
    },
  );
  return response;
}
