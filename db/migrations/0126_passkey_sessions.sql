-- Whether the request's session signed in with a passkey.
--
-- Arcade's review rules (arcade.md 10.2) refuse claiming a review and every
-- decision that makes content playable to a session that did not sign in
-- with a passkey, which is the one sign-in a phishing page cannot replay. The
-- session row records it (`uloggd_auth.session.passkey_verified`, added by
-- db/drizzle/0002_passkey_sessions.sql, since Drizzle owns the auth model and
-- the runner applies db/drizzle before this directory). The server copies it
-- into the transaction as `uloggd.passkey_verified`, beside
-- `uloggd.mfa_verified`, and this function reads it back the same way
-- private.current_mfa_verified() reads its own.
--
-- The build running before this one never sets the setting, so every one of
-- its transactions reads false here, and none of its code calls this. Only
-- the staff functions of 0128 ask, so until the build that sets it is live a
-- passkey-gated action is refused rather than allowed.
--
-- Safe to run twice: the function is replaced. Forward only.

CREATE OR REPLACE FUNCTION private.current_passkey_verified()
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT coalesce(current_setting('uloggd.passkey_verified', true) = 'true', false);
$function$;

REVOKE ALL ON FUNCTION private.current_passkey_verified() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_passkey_verified()
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;
