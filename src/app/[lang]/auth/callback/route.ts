import { serverApi } from "@/server/api/api-server";
import { NextResponse, type NextRequest } from "next/server";
import { sessionFromHeaders } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { safeInternalNext } from "@/features/auth/auth-validation";

export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/[lang]/auth/callback">,
) {
  const { lang } = await params;
  if (!hasLocale(lang)) {
    return NextResponse.redirect(
      new URL("/pt-BR/login?error=locale", request.url),
    );
  }

  const next = safeInternalNext(request.nextUrl.searchParams.get("next"), lang);

  const current = await sessionFromHeaders(request.headers);
  if (current) {
    // The exchanged session cookie follows this request into the account API.
    const { data: profile } = await serverApi.post<{
      data: { username: string | null };
    }>("/account/bootstrap", {
      adopt_twitch: true,
    });
    if (!profile?.username && !next.endsWith("/auth/reset-password"))
      return NextResponse.redirect(
        new URL(`/${lang}/onboarding/username`, request.url),
      );
    return NextResponse.redirect(new URL(next, request.url));
  }

  return NextResponse.redirect(
    new URL(`/${lang}/login?error=oauth`, request.url),
  );
}
