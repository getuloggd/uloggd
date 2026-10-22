import { headers } from "next/headers";
import { MfaChallengeSkeleton } from "@/features/auth/components/mfa-challenge-frame";
import {
  hasAuthSessionCookie,
  hasMfaChallengeCookie,
} from "@/integrations/better-auth/cookies";

/** The challenge's own card, so it waits where it will land instead
 *  of in the sign-in page's wide left column. With the trust row when the
 *  page will offer it: the pending challenge an email and password sign-in
 *  leaves (its cookie, no session). With the account's pill when a session
 *  owes the code (a switch, a passkey or provider sign-in), which the page
 *  names under its title. The page reads the session itself; the wait state
 *  cannot wait for that read, and the cookies alone say the same thing. */
export default async function Loading() {
  const cookie = (await headers()).get("cookie");
  return (
    <MfaChallengeSkeleton
      trust={hasMfaChallengeCookie(cookie) && !hasAuthSessionCookie(cookie)}
      account={hasAuthSessionCookie(cookie)}
    />
  );
}
