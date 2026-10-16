import type { AuthSession } from "@/server/auth/session";

export function mfaChallengeRequired(current: AuthSession | null): boolean {
  return (
    !!current &&
    (current.twoFactorEnabled || current.legacyMfaReenrollment) &&
    !current.user.mfaVerified
  );
}

/**
 * The session owes a code it can give: its account has two-factor, and this
 * session has not given the code since it became the active one (a switch
 * into the account, which clears the mark every time, or a passkey or
 * provider sign-in before its code).
 *
 * Until it does, it is nobody to the application: `getAuthUser` and
 * `identifyRequest` give it no identity, so no page and no API route reads or
 * writes as that account, and the proxy sends every page but the code step to
 * `/auth/mfa`. That is how a password sign-in waiting for its code already
 * stands, with no session at all. A switch proves nothing about who is at the
 * browser, so reads have to wait for the code as much as writes do; the
 * database's own refusal (`require_mfa_for_mutation`) covers only the tables
 * it is attached to.
 *
 * An account only marked for re-enrolment (`legacyMfaReenrollment`) has no
 * code that `/auth/mfa` could take, so it keeps the narrower gate of
 * `mfaChallengeRequired`: protected pages and the account routes.
 */
export function secondFactorOwed(current: AuthSession | null): boolean {
  return !!current && current.twoFactorEnabled && !current.user.mfaVerified;
}
