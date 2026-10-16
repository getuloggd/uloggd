import { getAuth } from "@/server/auth/auth";
import { sameOrigin } from "@/server/api/same-origin";
import { publicUrl } from "@/server/auth/public-url";
import { leaveDeviceAccount } from "@/server/auth/device-accounts";
import { NextResponse, type NextRequest } from "next/server";
import { hasLocale } from "@/shared/i18n/dictionaries";

/**
 * Signs out of every account in this browser: Better Auth's /sign-out, whose
 * multi-session hook deletes each device account's session and expires its
 * cookie. That is what this route has always meant, and the safe reading for
 * a form, a stale page or the previous build.
 *
 * `?scope=current` signs out of the active account alone and makes the
 * account used last active, for the forms that say "Sair" on one account's
 * own page (the suspension page, onboarding). With no other account in the
 * browser it is the same as signing out.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ lang: string }> },
) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const { lang } = await params;
  const locale = hasLocale(lang) ? lang : "pt-BR";
  let cookies: string[];
  let destination = `/${locale}/login`;
  if (request.nextUrl.searchParams.get("scope") === "current") {
    const left = await leaveDeviceAccount(request.headers, { then: "next" });
    cookies = left.cookies;
    if (left.ok && left.answer.active) destination = `/${locale}`;
  } else {
    const signedOut = await getAuth().api.signOut({
      headers: request.headers,
      asResponse: true,
    });
    cookies = signedOut.headers.getSetCookie();
  }
  const response = NextResponse.redirect(publicUrl(destination), 303);
  for (const value of cookies) response.headers.append("set-cookie", value);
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
