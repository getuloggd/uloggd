/**
 * Whether the person at the keyboard is the account's owner, right now.
 *
 * A session proves somebody signed in once, maybe weeks ago, on a machine that
 * may since have been left open or had its cookie copied. That is enough to
 * read and to write, and not enough to throw an account's history away: the
 * two actions that cannot be taken back (clearing data and deleting the
 * account) ask for something only the owner has at that moment.
 *
 * - An account with a password is asked for it, every time.
 * - An account without one (Google, Discord, Twitch, a passkey) has nothing to
 *   type, so a sign-in in the last few minutes is the proof. Past that, it is
 *   asked to sign in again, or, when it has two-factor on, for a code from
 *   the authenticator app or a recovery code instead.
 *
 * A recent sign-in is only proof if an old session cannot make itself recent.
 * Turning two-factor on or off hands back a session dated now, and a passkey
 * or a recovery code is a way to sign in or to answer with a code later, so
 * the auth endpoints that do those refuse such an account's old session with
 * RECENT_SIGN_IN_REQUIRED (the assurance plugin in
 * `src/integrations/better-auth/config.ts`), and it signs in again first.
 *
 * This file is the decision only, with no I/O, so it can be tested on its
 * own; `presence.ts` asks Better Auth and checks what was sent. How recent is
 * recent lives in `src/shared/constants/recent-sign-in.ts`, because settings
 * asks it too before spending a recovery code; it is re-exported here so the
 * server keeps one place to read it from.
 */

import {
  RECENT_SIGN_IN_MINUTES,
  signedInRecently,
} from "@/shared/constants/recent-sign-in";

export { RECENT_SIGN_IN_MINUTES, signedInRecently };

/** What a refusal for an old session says, here and from the auth endpoints. */
export const RECENT_SIGN_IN_MESSAGE = `Sign in again to do this: the session has to have started in the last ${RECENT_SIGN_IN_MINUTES} minutes.`;

/**
 * Tries at a password or a code, per account, before it has to wait.
 *
 * The check runs on a live session, which is exactly what somebody who found
 * an open laptop has, so without a ceiling this would be a password oracle
 * with no limit at all.
 */
export const PRESENCE_ATTEMPTS = {
  allowance: 10,
  window: "15 minutes",
} as const;

export type PresenceProof = { password: string | null; code: string | null };

export type PresenceRefusal =
  | { reason: "password_required" }
  | { reason: "password_incorrect" }
  | { reason: "reauthentication_required"; second_factor: boolean }
  | { reason: "code_incorrect" }
  | { reason: "too_many_attempts"; retry_after: number };

export type PresenceStep =
  | { check: "nothing" }
  | { check: "password"; password: string }
  | { check: "totp" | "backup"; code: string }
  | { refuse: PresenceRefusal };

/**
 * What a request sent as its proof. Lenient on purpose: anything that is not
 * text counts as not sent, and the answer then says what is missing.
 */
export function readPresenceProof(body: unknown): PresenceProof {
  const fields = (body ?? {}) as Record<string, unknown>;
  const password =
    typeof fields.password === "string" && fields.password.length > 0
      ? fields.password
      : null;
  const code =
    typeof fields.code === "string"
      ? fields.code.replace(/\s+/g, "").slice(0, 32) || null
      : null;
  return { password, code };
}

export function presenceStep(
  account: {
    hasPassword: boolean;
    twoFactorEnabled: boolean;
    signedInAt: Date | string;
  },
  proof: PresenceProof,
  now = Date.now(),
): PresenceStep {
  if (account.hasPassword)
    return proof.password
      ? { check: "password", password: proof.password }
      : { refuse: { reason: "password_required" } };

  if (signedInRecently(account.signedInAt, now)) return { check: "nothing" };

  if (account.twoFactorEnabled && proof.code)
    return /^\d{6}$/.test(proof.code)
      ? { check: "totp", code: proof.code }
      : { check: "backup", code: proof.code };

  return {
    refuse: {
      reason: "reauthentication_required",
      second_factor: account.twoFactorEnabled,
    },
  };
}
