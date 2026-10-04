import type { AuthSession } from "@/server/auth/session";

export function mfaChallengeRequired(current: AuthSession | null): boolean {
  return (
    !!current &&
    (current.twoFactorEnabled || current.legacyMfaReenrollment) &&
    !current.user.mfaVerified
  );
}
