import { sessionFromHeaders } from "@/server/auth/session";
import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale, locales } from "@/shared/i18n/dictionaries";
import { apiReader, orderedOrigins } from "@/server/api/api-origin";
import type { AccountState } from "@/features/auth/account-types";
import type { OwnAgeProfile } from "@/features/age/own-age-profile";
import { hasAuthSessionCookie } from "@/integrations/better-auth/cookies";
import {
  mfaChallengeRequired,
  secondFactorOwed,
} from "@/features/auth/mfa-challenge";
import { safeInternalNext } from "@/features/auth/auth-validation";
import {
  isAddAccountRequest,
  mayAddDeviceAccount,
} from "@/features/auth/add-account";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { DOCS_SECTIONS } from "@/features/docs/api-reference";
import { maintenanceBlocked } from "@/server/runtime/maintenance";

const ONBOARDED_COOKIE = "uloggd-onboarded";
const ACTIVE_COOKIE = "uloggd-active";
const ACTIVE_COOKIE_MAX_AGE = 60;
const publicSegments = new Set([
  "",
  "login",
  "auth",
  "legal",
  "developers",
  "onboarding",
  "game",
  "search",
  "verification",
  // The company page: who makes uloggd and how it came to be.
  "about",
  // Qirvox, the search engine, explained.
  "qirvox",
  // The brand kit and the safety centre.
  "branding",
  "safety",
  // The contact form, which anybody may send.
  "contact",
  "u",
  "lists",
  "awards",
  "library",
  "reviews",
  // The Galeria: shots and clips. `/shots`, its address until clips came,
  // is answered by a redirect below, before this list is read.
  "gallery",
  // A username wallet is a public collection, like a username library. The
  // bare /wallet shortcut stays authenticated below because it resolves the
  // viewer's own username.
  "wallet",
  // The shop (Loja): a visitor sees the items and a way to sign in; buying
  // is the API's to refuse.
  "shop",
  // Public community documents are protected by their own row-level
  // visibility rules. Keeping the detail routes public lets shared links and
  // search crawlers reach PUBLIC posts while FOLLOWERS/private rows still
  // resolve as unavailable for anonymous visitors.
  "entry",
  "journal",
  "review",
  "shot",
  "clip",
  "comment",
  // Company pages are catalogue data, same as /game, nothing on them depends
  // on who is looking, so they stay reachable without an account.
  "company",
  "publisher",
  // Where dead URLs land; gating it behind auth would turn every 404 into a
  // login redirect again.
  "not-found",
  // The site's share card, and it has to be public: a link previewer arrives
  // with no cookies, so anything behind the auth check below is answered with
  // a redirect to the login page. A card that redirects is a link that
  // unfurls as nothing. (There is no `twitter-image` route: Next fills
  // twitter:image from this card.)
  "opengraph-image",
]);
// Every top-level segment the app actually serves. A path outside this set has
// no page behind it, and the proxy is the only place that can still set a real
// 404 status: once the layout's Suspense shell starts streaming, the response
// headers are already gone and notFound() can only mark the HTML noindex.
/** Where each old `/u/:username/<tab>` now lives, under `/<workspace>/:username`. */
const LEGACY_PROFILE_ROUTES: Record<string, string> = {
  // Straight to the Galeria, not by way of `/shots`: one hop, not two.
  shots: "gallery",
  lists: "lists",
  library: "library",
  activity: "reviews",
};

/**
 * Pages only the browser tests serve. Known only under `ULOGGD_E2E=1`, so
 * anywhere else they are unknown segments and answer a real 404 below.
 */
const harnessSegments = [
  // The rich text editors' harness (docs/architecture/rich-text.md).
  "harness",
];

const knownSegments = new Set([
  ...publicSegments,
  "drafts",
  "explore",
  // Missões: the reader's own daily missions, signed in only.
  "missions",
  "moderation",
  // The wishlist's release calendar, signed in only.
  "releases",
  "settings",
  // Profile Studio: the owner's own layout editor, signed in only.
  "studio",
  "suspended",
  ...(E2E_ENABLED ? harnessSegments : []),
]);

function isPrivateWorkspaceIndex(pathname: string, lang: string) {
  return ["lists", "library", "reviews", "gallery", "wallet"].some(
    (workspace) => pathname === `/${lang}/${workspace}`,
  );
}

/**
 * A check the proxy would like to make, that must not take the page down.
 *
 * The proxy runs before every signed-in page and asks the API up to three
 * questions. They were awaited bare, so one failed read (a slow database, a
 * worker being replaced) threw here and every signed-in navigation failed with
 * it: a hiccup in one query became the site being down for everybody logged in.
 * A failed check now answers null, is logged, and the caller decides what
 * "could not tell" means, which is never "refuse the page". Nothing is cached
 * on a null, so the next request asks again.
 */
async function checked<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (reason) {
    console.error(
      "[proxy] a check could not run; letting the request through:",
      reason instanceof Error ? reason.message : reason,
    );
    return null;
  }
}

/** The cookies the request carried, as one header for our own API. */
function cookieHeader(request: NextRequest) {
  return request.cookies
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (maintenanceBlocked(request.headers)) {
    const message = "Estamos atualizando o Uloggd. Voltamos em instantes.";
    return pathname.startsWith("/api/")
      ? NextResponse.json(
          { error: { code: "maintenance", message } },
          {
            status: 503,
            headers: { "Cache-Control": "no-store", "Retry-After": "120" },
          },
        )
      : new NextResponse(message, {
          status: 503,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "Retry-After": "120",
          },
        });
  }
  if (pathname.startsWith("/api/")) return NextResponse.next();
  const lang = locales.find(
    (locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`),
  );
  if (!lang) {
    const preferred = request.headers.get("accept-language")?.toLowerCase();
    // Only the language subtag matters here: pt-PT and pt-BR both land on
    // Portuguese, es-419 and es-ES both on Spanish.
    const detected = preferred?.startsWith("en")
      ? "en"
      : preferred?.startsWith("es")
        ? "es"
        : defaultLocale;
    request.nextUrl.pathname = `/${detected}${pathname}`;
    return NextResponse.redirect(request.nextUrl);
  }
  const segment = pathname.slice(lang.length + 2).split("/")[0] || "";
  // The profile's galleries moved to workspaces of their own. Redirected here
  // rather than from the pages, because `permanentRedirect` in a component
  // never reaches the wire once the layout has started streaming: the request
  // answers 200 with the loading shell, and the move happens in the browser
  // with both pages briefly mounted. The proxy runs first and can still set a
  // real status. It sits ahead of the early return below so a signed-out test
  // run takes the same path production does. The query rides along, so a
  // filtered link keeps its filter.
  const legacy = new RegExp(
    `^/${lang}/u/([^/]+)/(shots|lists|library|activity)/?$`,
  ).exec(pathname);
  if (legacy) {
    const url = new URL(request.url);
    url.pathname = `/${lang}/${LEGACY_PROFILE_ROUTES[legacy[2]]}/${legacy[1]}`;
    return NextResponse.redirect(url, 308);
  }
  // Capturas became the Galeria (2026-10-19): `/shots` and `/shots/:user`
  // moved to `/gallery` and `/gallery/:user`, for good, with the query (a
  // filtered link keeps its filter). Here for the reasons the profile's
  // redirects are, and ahead of the 404 below, which no longer knows the
  // segment. The bare `/gallery` then asks for a session, as `/shots` did.
  const shots = new RegExp(`^/${lang}/shots(?:/([^/]+))?/?$`).exec(pathname);
  if (shots) {
    const url = new URL(request.url);
    url.pathname = `/${lang}/gallery${shots[1] ? `/${shots[1]}` : ""}`;
    return NextResponse.redirect(url, 308);
  }
  // /developers is the developers' landing page; the documentation lives
  // under /developers/docs and the portal under /developers/home and
  // /developers/applications.
  // The documentation's sections are a closed set: answering here rather than
  // with notFound() in the page is what makes the status a real 404, since
  // once the layout has started streaming the status line is already gone.
  // A section at its old address, /developers/<section>, moved permanently.
  // Ahead of the early return below, like the profile redirects, so a test
  // run takes the same path production does.
  if (segment === "developers") {
    const rest = pathname.split("/").slice(3).filter(Boolean).join("/");
    if (rest) {
      if (DOCS_SECTIONS.has(rest)) {
        const moved = new URL(`/${lang}/developers/docs/${rest}`, request.url);
        moved.search = request.nextUrl.search;
        return NextResponse.redirect(moved, 308);
      }
      const docs =
        rest === "docs" ? "" : rest.startsWith("docs/") ? rest.slice(5) : null;
      const portal =
        rest === "home" ||
        rest === "applications" ||
        rest.startsWith("applications/");
      // A page's share card, at the address its page names: the landing's
      // beside it (`opengraph-image-<hash>/card-<design>`), a documentation
      // page's at `docs/card/<page>/opengraph-image/card-<design>`
      // (src/server/seo/site-pages.ts). Any design's id (card-design.ts),
      // so a new design needs nothing here. Not a section, so without this
      // it was answered 404. The id is required: an address without one is
      // no card any more, and the bare documentation card would fall
      // through to the docs catch-all, whose notFound() streams a 200.
      const card =
        /^(?:docs\/card\/[a-z0-9~-]+\/)?opengraph-image(?:-[a-z0-9]+)?\/card-[a-z0-9]+$/.test(
          rest,
        );
      if (
        !card &&
        (docs === null ? !portal : docs !== "" && !DOCS_SECTIONS.has(docs))
      )
        return NextResponse.rewrite(
          new URL(`/${lang}/not-found`, request.url),
          { status: 404 },
        );
    }
  }
  const response = NextResponse.next({ request });
  // The suite runs signed out for almost everything, and skipping the auth
  // work here is why it is quick. A request that carries a session is not that
  // case: letting it through unchecked would mean the signed-in specs exercise
  // a proxy nobody ships.
  if (E2E_ENABLED && !hasAuthSessionCookie(request.headers.get("cookie")))
    return response;
  // Before the auth checks: a URL that matches no route is not a login problem,
  // and bouncing it to /login told crawlers the page exists. Rewriting instead
  // of redirecting keeps the dead URL in the address bar, which is what a 404
  // is supposed to do.
  if (!knownSegments.has(segment))
    return NextResponse.rewrite(new URL(`/${lang}/not-found`, request.url), {
      status: 404,
    });
  if (segment === "explore")
    return NextResponse.redirect(new URL(`/${lang}`, request.url));
  const hasAuthCookies = hasAuthSessionCookie(request.headers.get("cookie"));
  if (!hasAuthCookies) {
    const privateWorkspaceIndex = isPrivateWorkspaceIndex(pathname, lang);
    const privateGameLogs = new RegExp(`^/${lang}/game/[^/]+/logs$`).test(
      pathname,
    );
    if (
      !publicSegments.has(segment) ||
      privateWorkspaceIndex ||
      privateGameLogs
    ) {
      const url = new URL(`/${lang}/login`, request.url);
      // The query too: `/settings?tab=security` has to come back to the
      // security tab after signing in, not to the first tab.
      url.searchParams.set("next", pathname + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
    return response;
  }
  const current = await sessionFromHeaders(request.headers);
  const user = current?.user ?? null;
  if (!user) {
    const privateWorkspaceIndex = isPrivateWorkspaceIndex(pathname, lang);
    const privateGameLogs = new RegExp(`^/${lang}/game/[^/]+/logs$`).test(
      pathname,
    );
    if (
      !publicSegments.has(segment) ||
      privateWorkspaceIndex ||
      privateGameLogs
    ) {
      const url = new URL(`/${lang}/login`, request.url);
      // The query too: `/settings?tab=security` has to come back to the
      // security tab after signing in, not to the first tab.
      url.searchParams.set("next", pathname + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
    return response;
  }
  // Not `request.nextUrl.origin`. Behind Square Cloud's edge that is
  // https://uloggd.com, and the listener this process owns is cleartext, so
  // every signed-in request opened a TLS handshake against a plain HTTP port
  // and failed with ERR_SSL_PACKET_LENGTH_TOO_LONG. The proxy runs on the Node
  // runtime, so it finds its own address exactly the way a page does.
  const siteApi = apiReader(
    orderedOrigins(request.nextUrl.host),
    cookieHeader(request),
  );
  const onboarding = pathname.startsWith(`/${lang}/onboarding`);
  // The library step is an offer, not a gate. It has to stay reachable after
  // onboarding is finished, because the accounts that most need it are the
  // ones that finished onboarding before it existed: nine of them have a name,
  // a birth date and not one game. Without this exemption the button that
  // points at it bounces straight back to the page it was on.
  const optionalStep = pathname.startsWith(`/${lang}/onboarding/library`);
  const callback = pathname.startsWith(`/${lang}/auth/callback`);
  const reset = pathname.startsWith(`/${lang}/auth/reset-password`);
  const signout = pathname.startsWith(`/${lang}/auth/signout`);
  // The route clears these cookies. Do not refresh onboarding cookies in the
  // same response while the account is leaving.
  if (signout) return response;
  // A session that owes its second factor reaches the code step and nothing
  // else, ahead of the suspension and onboarding reads, which would answer as
  // nobody (`secondFactorOwed`). Every switch into a two-factor account
  // leaves its session owing the code, and the API refuses the account's
  // reads and writes until it is given, so any other page would only render
  // as nobody. Still reachable: the rest of /auth (the callback and the
  // password forms handle such a session themselves), and adding another
  // account to this browser, which reads nothing of this one.
  if (secondFactorOwed(current)) {
    const adding =
      pathname === `/${lang}/login` &&
      isAddAccountRequest(request.nextUrl.searchParams) &&
      mayAddDeviceAccount(request.headers.get("cookie"));
    if (pathname.startsWith(`/${lang}/auth/`) || adding) return response;
    const url = new URL(`/${lang}/auth/mfa`, request.url);
    url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  const suspendedScreen = pathname === `/${lang}/suspended`;

  // A suspended account is locked out of every page that reaches this, so it
  // runs before onboarding and MFA. Signing out stays reachable, otherwise they would have no way to
  // leave the account. Reads their own row, allowed by RLS.
  if (!signout && !callback) {
    const knownActive =
      !suspendedScreen && request.cookies.get(ACTIVE_COOKIE)?.value === user.id;
    // Null when the check itself could not run. See `checked` below.
    const state = knownActive
      ? null
      : await checked(siteApi.get<AccountState>("/account/state"));
    if (state) {
      const {
        data: { suspended },
      } = state;
      if (suspended && !suspendedScreen)
        return NextResponse.redirect(
          new URL(`/${lang}/suspended`, request.url),
        );
      if (!suspended && suspendedScreen)
        return NextResponse.redirect(new URL(`/${lang}`, request.url));
      if (!suspended)
        response.cookies.set(ACTIVE_COOKIE, user.id, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: ACTIVE_COOKIE_MAX_AGE,
          path: "/",
        });
    }
  }
  // Onboarding never becomes incomplete again once finished, so a cookie
  // scoped to the user id lets us skip the profiles query on every request.
  let onboardingIncomplete =
    request.cookies.get(ONBOARDED_COOKIE)?.value !== user.id;
  if (onboardingIncomplete) {
    const [me, birth] = await Promise.all([
      checked(siteApi.get<{ owner: { username: string | null } }>("/me")),
      checked(siteApi.get<{ data: OwnAgeProfile }>("/account/birth-date")),
    ]);
    // Unknown is not incomplete. If either read failed, the account is let
    // through for this request rather than sent to onboarding, which would
    // bounce everybody who finished it long ago; the cookie stays unset, so the
    // next request asks again.
    onboardingIncomplete =
      me !== null &&
      birth !== null &&
      (!me.owner?.username || !birth.data?.birth_date);
    if (me && birth && !onboardingIncomplete)
      response.cookies.set(ONBOARDED_COOKIE, user.id, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 30,
        path: "/",
      });
  }
  // A session owing a code it can give never gets this far (above); what is
  // left to stop here is an account only marked for re-enrolment.
  // Profile Studio is here too: the database refuses profile writes from a
  // session that owes its second factor, so the editor would open and then
  // fail every save. So is the developer portal: its apps and keys
  // are all writes the database refuses from such a session, and a
  // passkey sign-in into it used to end on "could not delete the app".
  const mfaProtected =
    pathname.startsWith(`/${lang}/settings`) ||
    pathname.startsWith(`/${lang}/studio`) ||
    pathname.startsWith(`/${lang}/moderation`) ||
    new RegExp(`^/${lang}/developers/(?:applications|home)(?:/|$)`).test(
      pathname,
    );
  if (mfaProtected) {
    const challenge = mfaChallengeRequired(current);
    if (challenge === true) {
      const url = new URL(`/${lang}/auth/mfa`, request.url);
      url.searchParams.set("next", pathname + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
  }
  if (onboardingIncomplete && !onboarding && !callback && !reset && !signout)
    return NextResponse.redirect(
      new URL(`/${lang}/onboarding/username`, request.url),
    );
  if (!onboardingIncomplete && onboarding && !optionalStep)
    return NextResponse.redirect(new URL(`/${lang}`, request.url));
  // Already signed in: on to where the sign-in was meant to lead (a link to
  // /login?next=... opened in a tab that has a session), not the home page.
  if (user && pathname === `/${lang}/login`) {
    // Except "Adicionar conta" (/login?add=1) while the browser has room for
    // another account: the sign-in form is what that link is for. A full
    // browser is sent on like any other visit, and the sign-in would refuse
    // a fifth account anyway.
    if (
      isAddAccountRequest(request.nextUrl.searchParams) &&
      mayAddDeviceAccount(request.headers.get("cookie"))
    )
      return response;
    const next = new URL(
      safeInternalNext(request.nextUrl.searchParams.get("next"), lang),
      request.url,
    );
    // A next that is the login page itself would bounce here forever.
    const onward = next.pathname === pathname ? `/${lang}` : next;
    return NextResponse.redirect(
      new URL(
        onboardingIncomplete ? `/${lang}/onboarding/username` : onward,
        request.url,
      ),
    );
  }
  return response;
}
export const config = {
  matcher: ["/((?!api|_next|favicon.ico|.*\\..*).*)", "/api/:path*"],
};
