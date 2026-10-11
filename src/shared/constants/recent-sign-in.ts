/**
 * How recent a sign-in has to be to count as the owner being at the keyboard,
 * for an account with no password (it has nothing to type to prove it).
 *
 * The server decides: the presence check (`src/server/api/presence-rules.ts`)
 * and the assurance plugin in `src/integrations/better-auth/config.ts` refuse
 * an older session. It lives here, with no server import, because settings
 * asks the same question first where the refusal would come too late: turning
 * two-factor off or making new recovery codes checks the code before the
 * gated call, and a recovery code is spent the moment it is checked.
 */

/** How long a fresh sign-in counts as the owner being here. */
export const RECENT_SIGN_IN_MINUTES = 15;

/** Whether a session started recently enough to count as the owner being here. */
export function signedInRecently(signedInAt: Date | string, now = Date.now()) {
  return now - new Date(signedInAt).getTime() < RECENT_SIGN_IN_MINUTES * 60_000;
}
