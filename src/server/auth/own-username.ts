import "server-only";
import { redirect } from "next/navigation";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";

/**
 * The viewer's own username, for the signed-in shortcuts (`/library`,
 * `/lists`, `/reviews`, `/gallery`, `/wallet`, `/awards`) that forward to the
 * viewer's own page.
 *
 * No `/me` answer is not the same as being signed out. A session whose `/me`
 * failed (a worker being replaced, a slow database, the read limit, a
 * profile row the bootstrap never made) used to be sent to sign in; the
 * proxy sends a signed-in visit to /login on to its `next`, which is this
 * page again, so the browser bounced between the two until it gave up. Only
 * a visitor with no session goes to sign in; a session without an answer
 * fails here, and the error boundary offers to try again.
 */
export async function ownUsername(lang: string, here: string) {
  const { data: me, error } = await settleServer(
    serverApi.get<{ owner: { username: string | null } }>("/me"),
  );
  if (!me) {
    if (!(await getAuthUser()))
      redirect(`/${lang}/login?next=${encodeURIComponent(here)}`);
    throw error instanceof Error
      ? error
      : new Error("The account could not be read.");
  }
  if (!me.owner.username) redirect(`/${lang}/onboarding/username`);
  return me.owner.username;
}
