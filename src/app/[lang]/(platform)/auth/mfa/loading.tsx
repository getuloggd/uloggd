import { headers } from "next/headers";
import { MfaChallengeSkeleton } from "@/features/auth/components/mfa-challenge-frame";
import {
  hasAuthSessionCookie,
  hasMfaChallengeCookie,
} from "@/integrations/better-auth/cookies";

/** The challenge's own card, so it waits where it will land instead
 *  of in the sign-in page's wide left column. With the trust row when the
 *  page will offer it: the pending challenge an email and password sign-in
 *  leaves (its cookie, no session). The page reads the session itself; the
 *  wait state cannot wait for that read, and right after such a sign-in the
 *  cookies alone say the same thing. */
export default async function Loading() {
  const cookie = (await headers()).get("cookie");
  return (
    <MfaChallengeSkeleton
      trust={hasMfaChallengeCookie(cookie) && !hasAuthSessionCookie(cookie)}
    />
  );
}
