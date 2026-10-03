import { serverApi } from "@/server/api/api-server";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/integrations/supabase/server";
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

  const code = request.nextUrl.searchParams.get("code");
  const next = safeInternalNext(request.nextUrl.searchParams.get("next"), lang);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        // The exchanged session cookie follows this request into the account API.
        const { data: profile } = await serverApi.post<{
          data: { username: string | null };
        }>("/account/bootstrap", {
          adopt_twitch: user.app_metadata?.provider === "twitch",
        });
        if (!profile?.username && !next.endsWith("/auth/reset-password"))
          return NextResponse.redirect(
            new URL(`/${lang}/onboarding/username`, request.url),
          );
      }
      return NextResponse.redirect(new URL(next, request.url));
    }
  }

  return NextResponse.redirect(
    new URL(`/${lang}/login?error=oauth`, request.url),
  );
}
