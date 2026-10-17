import { getAuth } from "@/server/auth/auth";
import { sameOrigin } from "@/server/api/same-origin";
import { publicUrl } from "@/server/auth/public-url";
import { leaveDeviceAccount } from "@/server/auth/device-accounts";
import { expiredCookie, lastingSetCookies } from "@/server/auth/route-cookies";
import {
  forgetBrowserPush,
  pushEndpointOf,
} from "@/features/notifications/server/push-devices";
import { PUSH_ENDPOINT_FIELD } from "@/features/notifications/push-endpoint";
import { NextResponse, type NextRequest } from "next/server";
import { hasLocale } from "@/shared/i18n/dictionaries";

/**
 * This browser's push endpoint, when the sign-out sent one as a form field
 * (`useSignOut` does; the plain forms do not), so the accounts leaving stop
 * being pushed to here. Anything else in the body is ignored.
 */
async function pushEndpointSent(request: NextRequest) {
  const type = request.headers.get("content-type") ?? "";
  if (
    !/^(?:application\/x-www-form-urlencoded|multipart\/form-data)/i.test(
      type,
    ) ||
    Number(request.headers.get("content-length")) > 4096
  )
    return null;
  const form = await request.formData().catch(() => null);
  return pushEndpointOf(form?.get(PUSH_ENDPOINT_FIELD));
}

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
 *
 * With this browser's push endpoint in the body, the accounts signed out
 * stop being pushed to here (the one that turned notifications on, if it is
 * among them).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ lang: string }> },
) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const { lang } = await params;
  const locale = hasLocale(lang) ? lang : "pt-BR";
  const pushEndpoint = await pushEndpointSent(request);
  let cookies: string[];
  let destination = `/${locale}/login`;
  if (request.nextUrl.searchParams.get("scope") === "current") {
    const left = await leaveDeviceAccount(request.headers, { then: "next" });
    cookies = left.cookies;
    if (left.ok && left.answer.active) destination = `/${locale}`;
    const leaving = left.ok ? left.answer.left?.id : null;
    if (pushEndpoint && leaving)
      await forgetBrowserPush([leaving], pushEndpoint);
  } else {
    // Who is leaving, read before the sign-out deletes their sessions.
    const leaving = pushEndpoint
      ? ((
          await getAuth()
            .api.listDeviceAccounts({ headers: request.headers })
            .catch(() => null)
        )?.accounts.map((account) => account.userId) ?? [])
      : [];
    const signedOut = await getAuth().api.signOut({
      headers: request.headers,
      asResponse: true,
    });
    // Made to survive Next's merge (`route-cookies.ts`), as the one-account
    // branch above already is.
    cookies = lastingSetCookies(signedOut.headers.getSetCookie());
    if (pushEndpoint && leaving.length && signedOut.ok)
      await forgetBrowserPush(leaving, pushEndpoint);
  }
  const response = NextResponse.redirect(publicUrl(destination), 303);
  for (const value of cookies) response.headers.append("set-cookie", value);
  // The proxy's own two, which say "this account is active" and "this account
  // finished onboarding" and are keyed to the id that is leaving. They outlive
  // the session by design, and the active one is how the proxy skips asking
  // whether somebody is suspended: left behind, a suspended account could sign
  // out, sign back in and pass that check for the next minute. Appended, not
  // `response.cookies.set`, which rewrites the answer's Set-Cookie lines from
  // its own list and so dropped every line above.
  for (const name of ["uloggd-active", "uloggd-onboarded"])
    response.headers.append("set-cookie", expiredCookie(name));
  return response;
}
