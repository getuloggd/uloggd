/**
 * The account a page was rendered for, sent with a browser's writes.
 *
 * With several accounts in one browser, a tab left open on one account sends
 * its requests with whatever session is active now. A write that names an
 * account other than the session's is refused with 409 `account_changed`, and
 * the interface offers a reload. The API client sends it on v1,
 * `viewerFetch` and `viewerHeaders` (viewer-fetch.ts) on the site's other
 * routes, and Better Auth's client on /api/auth. A request without it is not
 * checked (the previous build), and an API key never is.
 */
export const VIEWER_HEADER = "x-uloggd-viewer";

/**
 * Where a page says which account it was rendered for: a `<meta>` the locale
 * layout writes with the signed-in profile id (empty when signed out). It is
 * read at the moment of each write rather than kept, so a tab whose layout
 * is rendered again for another account (a refresh) names that one from then
 * on, and a tab left behind keeps naming the one it shows.
 */
export const VIEWER_META = "uloggd-viewer";

/** The profile id this page was rendered for, or null (signed out, server). */
export function pageViewer(): string | null {
  if (typeof document === "undefined") return null;
  const meta = document.querySelector<HTMLMetaElement>(
    `meta[name="${VIEWER_META}"]`,
  );
  return meta?.content || null;
}
