import { VIEWER_HEADER, pageViewer } from "./viewer-header";
import { reportStaleAccount } from "./account-change";

/**
 * The account a page was rendered for, on the writes the API client does
 * not send: the site's own routes outside v1 (the uploads, the moderation
 * console, the account's own routes) and the uploads that need
 * `XMLHttpRequest` for their progress. The routes refuse a write naming
 * another account than the session's with 409 `account_changed`
 * (`server/api/stale-viewer.ts`, and `apiRoute` for v1).
 */

/** VIEWER_HEADER for a write, or nothing on a signed-out page. */
export function viewerHeaders(): Record<string, string> {
  const viewer = pageViewer();
  return viewer ? { [VIEWER_HEADER]: viewer } : {};
}

/**
 * Whether an answer is the stale-tab refusal: 409 with `account_changed` as
 * the error (the routes outside v1) or as its reason (the API's envelope).
 * When it is, the page is told (`reportStaleAccount`) and offers the reload,
 * whatever the caller then shows about its own failure.
 */
export function noticeStaleAccount(status: number, payload: unknown) {
  if (status !== 409 || typeof payload !== "object" || payload === null)
    return false;
  const error = (payload as { error?: unknown }).error;
  const stale =
    error === "account_changed" ||
    (typeof error === "object" &&
      error !== null &&
      (error as { reason?: unknown }).reason === "account_changed");
  if (stale) reportStaleAccount();
  return stale;
}

/**
 * `fetch` for those writes: it names the page's account, as the API client
 * does, and notices the refusal. The answer is handed back unread, so the
 * caller reads it as it always has.
 */
export async function viewerFetch(input: string, init: RequestInit = {}) {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (method !== "GET" && method !== "HEAD")
    for (const [name, value] of Object.entries(viewerHeaders()))
      headers.set(name, value);
  const response = await fetch(input, { ...init, headers });
  if (response.status === 409) {
    const copy = response.clone();
    noticeStaleAccount(409, await copy.json().catch(() => null));
  }
  return response;
}
