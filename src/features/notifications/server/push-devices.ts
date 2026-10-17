import "server-only";
import { asOwner } from "@/server/api/owner";
import { FORGET_BROWSER_PUSH_SQL } from "./push-device-query";

/** The longest endpoint the devices route registers. */
const ENDPOINT_MAX = 2048;

/**
 * A push endpoint as a browser reports it (`PushSubscription.endpoint`), or
 * null when the value is not one: push services only hand out https URLs.
 */
export function pushEndpointOf(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > ENDPOINT_MAX)
    return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Stops pushing to this browser for accounts that are leaving it ("Sair",
 * "Sair de todas as contas"). A browser's endpoint is registered to the one
 * account that turned notifications on there, and an account signed out of
 * the browser should not keep reaching its lock screen.
 *
 * One short transaction per account, as that account: the delete reaches
 * only its own row (RLS), and an account that does not own this endpoint
 * deletes nothing. Best effort: the account has already left by the time
 * this runs, so a failure is logged rather than undoing that, and the row
 * goes the first time the push service reports the endpoint gone.
 */
export async function forgetBrowserPush(
  profileIds: Iterable<string>,
  endpoint: string,
) {
  let removed = 0;
  for (const profileId of new Set(profileIds)) {
    try {
      removed += await asOwner(
        profileId,
        async (client) =>
          (await client.query(FORGET_BROWSER_PUSH_SQL, [endpoint, profileId]))
            .rowCount ?? 0,
      );
    } catch (error) {
      console.error(
        "[push] could not forget this browser for a leaving account:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }
  return removed;
}
