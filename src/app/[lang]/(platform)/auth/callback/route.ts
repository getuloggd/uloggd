import { serverApi } from "@/server/api/api-server";
import { NextResponse, type NextRequest } from "next/server";
import { sessionFromHeaders } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { safeInternalNext } from "@/features/auth/auth-validation";
import { publicUrl } from "@/server/auth/public-url";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";

export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/[lang]/auth/callback">,
) {
  const { lang } = await params;
  if (!hasLocale(lang)) {
    return NextResponse.redirect(publicUrl("/pt-BR/login?error=locale"));
  }

  const next = safeInternalNext(request.nextUrl.searchParams.get("next"), lang);

  const current = await sessionFromHeaders(request.headers);
  if (current) {
    // A two-factor account that signed in with a passkey or a provider still
    // owes its code here, and the database refuses every write from such a
    // session, this bootstrap included: calling it anyway threw, and the
    // browser got a broken response instead of a page. The code comes first,
    // and the challenge sends the browser back through this callback, so the
    // bootstrap still runs, then the destination.
    if (mfaChallengeRequired(current)) {
      const back = `/${lang}/auth/callback?next=${encodeURIComponent(next)}`;
      return NextResponse.redirect(
        publicUrl(`/${lang}/auth/mfa?next=${encodeURIComponent(back)}`),
      );
    }
    // The exchanged session cookie follows this request into the account API.
    let username: string | null | undefined;
    try {
      const { data: profile } = await serverApi.post<{
        data: { username: string | null };
      }>("/account/bootstrap", {
        adopt_twitch: true,
      });
      username = profile?.username;
    } catch (error) {
      // Signed in either way. The proxy checks onboarding, suspension and
      // the second factor on the next page, so the destination is safe to
      // reach without the bootstrap; a broken response is not.
      console.warn("[auth] callback bootstrap failed", {
        code:
          error instanceof Error && "code" in error ? error.code : "unknown",
        status:
          error instanceof Error && "status" in error ? error.status : null,
      });
      return NextResponse.redirect(publicUrl(next));
    }
    if (!username && !next.endsWith("/auth/reset-password"))
      return NextResponse.redirect(publicUrl(`/${lang}/onboarding/username`));
    return NextResponse.redirect(publicUrl(next));
  }

  // Back to sign in, still on the way to the same destination.
  return NextResponse.redirect(
    publicUrl(`/${lang}/login?error=oauth&next=${encodeURIComponent(next)}`),
  );
}
