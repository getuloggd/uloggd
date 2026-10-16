import { VIEWER_HEADER } from "@/shared/api/viewer-header";

/**
 * The stale-tab check `apiRoute` makes (route.ts), for the site's own routes
 * outside v1 that read the session themselves and write: the uploads, the
 * moderation console, the account's own routes.
 *
 * With several accounts in one browser, a tab left open on one account
 * sends its requests with whichever session is active now. The page names
 * the account it was rendered for (VIEWER_HEADER, sent by `viewerFetch`);
 * a write naming another account than the session's is answered with this
 * 409 before anything runs, and the page offers a reload. No header is no
 * check: a caller that sends none, or the previous build while a deploy
 * rolls. Called once the session is read, so nobody signed in is still a
 * 401.
 *
 * No `server-only` marker, as `same-origin.ts`: it reads a header off a
 * `Request` and holds no secret, and the unit tests import it.
 */
export function staleViewer(request: Request, profileId: string) {
  const viewer = request.headers.get(VIEWER_HEADER);
  if (!viewer || viewer === profileId) return null;
  return Response.json({ error: "account_changed" }, { status: 409 });
}
