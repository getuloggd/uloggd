-- Token revocation is an account mutation and uses the same native MFA gate.
CREATE OR REPLACE FUNCTION public.revoke_own_session(target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE caller uuid := private.current_profile_id();
BEGIN
  IF caller IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.profile_moderation_state s WHERE s.profile_id=caller AND (s.banned_until IS NULL OR s.banned_until>now())) THEN
    RAISE EXCEPTION 'account suspended' USING errcode='42501';
  END IF;
  IF NOT private.current_mfa_verified() AND EXISTS(SELECT 1 FROM uloggd_auth."user" u WHERE u.id=caller AND (u.two_factor_enabled OR u.legacy_mfa_reenrollment)) THEN
    RAISE EXCEPTION 'second factor required' USING errcode='42501';
  END IF;
  DELETE FROM uloggd_auth.session WHERE id=target AND user_id=caller;
  IF NOT FOUND THEN RAISE EXCEPTION 'session not found' USING errcode='22023'; END IF;
END
$function$;
