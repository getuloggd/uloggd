import { sessionFromHeaders } from "@/server/auth/session";
import { settleDatabase } from "@/server/db/settle-database";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";
import { provePresence } from "@/server/api/presence";
import { readPresenceProof } from "@/server/api/presence-rules";

export const runtime = "nodejs";

/**
 * Whether the person at the keyboard is the account's owner, by the presence
 * check, with nothing done after it.
 *
 * Turning two-factor off and making new recovery codes go to Better Auth,
 * whose endpoints for them read only the password. The code is checked by
 * settings itself before it calls them (verify-totp or verify-backup-code),
 * and checking a recovery code writes it off. So the password was checked
 * only after the code had been spent: a mistyped one cost one of the codes
 * left to somebody who lost the phone, and the action failed anyway.
 * Settings asks here first and checks the code only once the password is
 * known to be right. Better Auth still checks the password on both itself:
 * this is a step before that, not a replacement for it.
 *
 * Only the password is read. A code in the body is ignored, so nothing here
 * can spend one; an account without a password is answered by the recent
 * sign-in alone. Each password sent spends one of the presence tries that
 * clearing data and deleting the account count against too, so this is no
 * way around their limit.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const current = await sessionFromHeaders(request.headers);
  if (!current)
    return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, current.user.id);
  if (stale) return stale;
  // A session that still owes its second factor is not let near a password
  // check, as it is not let near the actions this one comes before.
  if (mfaChallengeRequired(current))
    return Response.json({ error: "mfa_required" }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }

  const { data: refusal, error } = await settleDatabase(
    provePresence(request.headers, {
      password: readPresenceProof(body).password,
      code: null,
    }),
  );
  if (error) return Response.json({ error: "check_failed" }, { status: 500 });
  if (refusal) {
    const { reason, ...rest } = refusal;
    return Response.json(
      { error: reason, ...rest },
      { status: reason === "too_many_attempts" ? 429 : 403 },
    );
  }
  return Response.json({ confirmed: true });
}
