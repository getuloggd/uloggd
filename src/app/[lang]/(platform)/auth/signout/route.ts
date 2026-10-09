import { getAuth } from "@/server/auth/auth";
import { sameOrigin } from "@/server/api/same-origin";
import { publicUrl } from "@/server/auth/public-url";
import { NextResponse, type NextRequest } from "next/server";
import { hasLocale } from "@/shared/i18n/dictionaries";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ lang: string }> },
) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const { lang } = await params;
  const locale = hasLocale(lang) ? lang : "pt-BR";
  const response = NextResponse.redirect(publicUrl(`/${locale}/login`), 303);
  const signedOut = await getAuth().api.signOut({
    headers: request.headers,
    asResponse: true,
  });
  for (const value of signedOut.headers.getSetCookie())
    response.headers.append("set-cookie", value);
  // The proxy's own two, which say "this account is active" and "this account
  // finished onboarding" and are keyed to the id that is leaving. They outlive
  // the session by design, and the active one is how the proxy skips asking
  // whether somebody is suspended: left behind, a suspended account could sign
  // out, sign back in and pass that check for the next minute.
  for (const name of ["uloggd-active", "uloggd-onboarded"])
    response.cookies.set(name, "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
  return response;
}
