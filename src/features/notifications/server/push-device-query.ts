/**
 * Removes one account's push registration for one browser: `$1` the
 * endpoint, `$2` the account. Run in a transaction as that account
 * (`forgetBrowserPush`), so the owner-delete policy decides, and an account
 * that does not own the endpoint deletes nothing.
 *
 * No `server-only` marker, so tests/db runs this exact text as the real
 * roles would.
 */
export const FORGET_BROWSER_PUSH_SQL =
  "delete from public.push_subscriptions where endpoint = $1 and profile_id = $2";
