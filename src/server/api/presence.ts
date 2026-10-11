import "server-only";
import { getAuth } from "@/server/auth/auth";
import { withRequestDatabase } from "@/server/db/request-context";
import { ApiFailure } from "./route";
import {
  PRESENCE_ATTEMPTS,
  presenceStep,
  RECENT_SIGN_IN_MESSAGE,
  type PresenceProof,
  type PresenceRefusal,
} from "./presence-rules";

/**
 * Better Auth refuses with an APIError whose statusCode is a 4xx: a wrong
 * password, a wrong code, a password too long to be one. Anything else is the
 * check failing rather than answering, and is not reported as a wrong guess.
 */
function refused(error: unknown) {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" && status >= 400 && status < 500;
}

/**
 * Spends one try, or says how long until there is one.
 *
 * The allowance lives in the same table and function as a key's rate limit,
 * keyed on the account and a bucket of its own, so it holds across replicas
 * and restarts. Only a proof that was actually sent spends a try: asking
 * which proof is needed costs nothing.
 *
 * The function serialises a key's claims by locking its `api_keys` row, and an
 * account id matches none, so tries sent at once would each count the same
 * rows and each pass. The lock taken first here is per account and ends with
 * the transaction, which makes the claims one after another again.
 */
async function claimAttempt(profileId: string): Promise<number | null> {
  const row = await withRequestDatabase(
    null,
    async (client) => {
      await client.query(
        "select pg_advisory_xact_lock(hashtextextended('presence:' || $1, 0))",
        [profileId],
      );
      return (
        await client.query<{ allowed: boolean; reset_at: string }>(
          `select allowed, reset_at from public.claim_api_rate_limit(
             key_ref => $1, bucket_name => 'presence', allowance => $2,
             window_size => $3::interval)`,
          [profileId, PRESENCE_ATTEMPTS.allowance, PRESENCE_ATTEMPTS.window],
        )
      ).rows[0];
    },
    true,
  );
  if (!row) throw new Error("presence attempts unavailable");
  if (row.allowed) return null;
  return Math.max(
    1,
    Math.ceil((new Date(row.reset_at).getTime() - Date.now()) / 1000),
  );
}

/**
 * Null when the person is shown to be the owner, otherwise what is missing.
 *
 * Runs on the request's own cookie, through Better Auth, so the session read
 * here is the one the action runs as. Callers have already refused a session
 * that still owes its second factor: this is a further step, not that one.
 */
export async function provePresence(
  headers: Headers,
  proof: PresenceProof,
): Promise<PresenceRefusal | null> {
  const auth = getAuth();
  const current = await auth.api.getSession({ headers });
  if (!current)
    return { reason: "reauthentication_required", second_factor: false };
  const accounts = await auth.api.listUserAccounts({ headers });
  const step = presenceStep(
    {
      hasPassword: accounts.some((one) => one.providerId === "credential"),
      twoFactorEnabled: current.user.twoFactorEnabled === true,
      signedInAt: current.session.createdAt,
    },
    proof,
  );
  if ("refuse" in step) return step.refuse;
  if (step.check === "nothing") return null;

  const wait = await claimAttempt(current.user.id);
  if (wait !== null) return { reason: "too_many_attempts", retry_after: wait };

  try {
    if (step.check === "password")
      await auth.api.verifyPassword({
        headers,
        body: { password: step.password },
      });
    else if (step.check === "totp")
      await auth.api.verifyTOTP({ headers, body: { code: step.code } });
    else
      await auth.api.verifyBackupCode({ headers, body: { code: step.code } });
  } catch (error) {
    if (refused(error))
      return {
        reason:
          step.check === "password" ? "password_incorrect" : "code_incorrect",
      };
    throw error;
  }
  return null;
}

const SAID: Record<PresenceRefusal["reason"], string> = {
  password_required: "Confirm the account's password to do this.",
  password_incorrect: "That is not the account's password.",
  reauthentication_required: RECENT_SIGN_IN_MESSAGE,
  code_incorrect: "That code was not accepted.",
  too_many_attempts:
    "Too many tries at confirming it is you. Wait and try again.",
};

/** The refusal in the API's own shape, with `reason` for the interface. */
export function presenceFailure(refusal: PresenceRefusal) {
  const { reason, ...rest } = refusal;
  return new ApiFailure(
    reason === "too_many_attempts" ? "rate_limited" : "forbidden",
    SAID[reason],
    { reason, ...rest },
  );
}
