import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { VIEWER_HEADER } from "@/shared/api/viewer-header";

/**
 * The writes that belong to signing in or changing accounts, which a page
 * sends while the browser's active account is not the one it shows (adding an
 * account from a page rendered for another, the code step of a switch), or
 * while it has none. They act on a new session, a code the active session
 * owes, an email address or a link's token, never on the active account as a
 * page left behind would.
 */
export const changingAccountPaths = new Set([
  // The code step of a sign-in, a switch or an enrolment: it answers only
  // with the active account's own code.
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/two-factor/verify-otp",
  "/two-factor/send-otp",
  // The passkey sign-in, which creates its own session.
  "/passkey/verify-authentication",
  // Every account in the browser: nothing is left to be stale about.
  "/sign-out",
  // An address or a link's token, not the session, says whose they are.
  "/send-verification-email",
  "/request-password-reset",
  "/reset-password",
  // A read Better Auth also takes as POST.
  "/get-session",
]);
export const changingAccountPrefixes = ["/sign-in/", "/sign-up/", "/callback/"];

/**
 * The reads that start a ceremony on the active account, checked as writes.
 * The passkey registration's options open the device's passkey dialog for
 * whichever account is active: from a tab left on another account, the
 * device kept a passkey for the active account that the server then refused
 * to store (its verification is a write), and the person was left with a key
 * that signs in to nothing. The auth client names the page's account on this
 * read too.
 */
export const ceremonyStartPaths = new Set([
  "/passkey/generate-register-options",
]);

/** Whether a Better Auth write is refused when it names another account. */
export function checksViewer(path: string) {
  return (
    !changingAccountPaths.has(path) &&
    !changingAccountPrefixes.some((prefix) => path.startsWith(prefix))
  );
}

export const ACCOUNT_CHANGED_MESSAGE =
  "This page was opened for another account. Reload it to continue.";

/**
 * The stale-tab check (`apiRoute`, `staleViewer`) for Better Auth's own
 * endpoints under /api/auth.
 *
 * Settings writes to them directly through the auth client, and several need
 * no password: signing the other sessions out, changing the email, adding,
 * renaming or removing a passkey. With several accounts in one browser, a tab
 * left open on one account sent them with whichever session was active, so
 * they changed that other account. The auth client names the page's account
 * on every write (`src/integrations/better-auth/client.ts`); a write naming
 * another account than the active session's is refused here with 409
 * `account_changed` before the endpoint runs, and the page offers a reload.
 *
 * Every write is checked except those of signing in or changing accounts
 * (`checksViewer`), so an endpoint a plugin adds later is covered without
 * being listed, and so are the reads that start a ceremony
 * (`ceremonyStartPaths`). No header is no check (no script, the previous
 * build, a provider's callback), nor is no session (the endpoint decides).
 * Only over HTTP: the server's own `auth.api` calls come from site routes
 * that make the check themselves. It runs before the assurance plugin's
 * gates, so a tab left on another account is told to reload, not to give a
 * code or sign in again.
 */
export function staleViewerPlugin(): BetterAuthPlugin {
  return {
    id: "uloggd-stale-viewer",
    hooks: {
      before: [
        {
          matcher: (context) => checksViewer(context.path ?? ""),
          handler: createAuthMiddleware(async (context) => {
            const request = context.request;
            if (!request) return;
            if (
              (request.method === "GET" || request.method === "HEAD") &&
              !ceremonyStartPaths.has(context.path ?? "")
            )
              return;
            const viewer = request.headers.get(VIEWER_HEADER);
            if (!viewer) return;
            const current = await getSessionFromCtx(context);
            if (!current || current.user.id === viewer) return;
            // The shape the site's routes outside v1 answer with
            // (`staleViewer`), which the browser reads as the reload prompt,
            // with Better Auth's own code and message beside it.
            throw new APIError("CONFLICT", {
              error: "account_changed",
              code: "ACCOUNT_CHANGED",
              message: ACCOUNT_CHANGED_MESSAGE,
            });
          }),
        },
      ],
    },
  };
}
