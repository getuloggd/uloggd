import { NextResponse, type NextRequest } from "next/server";
import { getAuthSession } from "@/server/auth/session";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { connectTwitch } from "@/features/connections/server/connect-provider";
import {
  readConnectState,
  startedBy,
} from "@/features/connections/connect-state";
import { hasLocale } from "@/shared/i18n/dictionaries";
import {
  TWITCH_STATE_COOKIE,
  exchangeTwitchCode,
} from "@/integrations/twitch/twitch-oauth";

export const runtime = "nodejs";

/**
 * Where Twitch sends people back after they approve the connection.
 *
 * This is the URL that goes in the Twitch developer console as an OAuth
 * Redirect URL. Twitch matches it exactly, so it has no locale segment and no
 * query string of its own.
 *
 * Everything here refuses rather than guesses. A connection nobody asked for
 * is worse than a connection that failed and said so, because a wrong handle
 * puts somebody else's stream on a profile under this person's name.
 */
export async function GET(request: NextRequest) {
  const started = readConnectState(
    request.cookies.get(TWITCH_STATE_COOKIE)?.value,
  );
  const lang = started && hasLocale(started.lang) ? started.lang : "pt-BR";
  const back = publicUrl(`/${lang}/settings?tab=connections`);

  const finish = (status: string) => {
    back.searchParams.set("twitch", status);
    const response = NextResponse.redirect(back);
    // Single use, whatever happened. A state left behind is a state that can
    // be replayed.
    response.cookies.delete(TWITCH_STATE_COOKIE);
    return response;
  };

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  // Twitch says so itself when somebody presses Cancel, and that is not a
  // failure worth an error message.
  if (request.nextUrl.searchParams.get("error")) return finish("cancelled");
  if (!code || !state || !started || state !== started.nonce)
    return finish("failed");

  const current = await getAuthSession();
  const user = current?.user;
  if (!user || mfaChallengeRequired(current)) return finish("failed");
  // Another account became active in this browser after this one started
  // the connect ("Mudar de conta"): the channel was offered to that one, not
  // to this. Refused before the code is spent.
  if (!startedBy(started, user.id))
    return finish(started.profileId ? "account_changed" : "failed");

  const account = await exchangeTwitchCode(code);
  if (!account) return finish("failed");

  // The verified write uses the restricted backend role because `connect_twitch` is
  // revoked from every role a browser can reach. That is what makes the
  // handle a statement by Twitch rather than by whoever typed it.
  try {
    const { error } = await connectTwitch(user, account.login, account.id);
    if (error) return finish(error.code === "23505" ? "taken" : "failed");
  } catch {
    return finish("failed");
  }

  return finish("connected");
}
