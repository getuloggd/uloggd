-- This migration is applied only during the coordinated auth cutover, after user validation.
DO $validation$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles p LEFT JOIN uloggd_auth."user" u ON u.id=p.id WHERE u.id IS NULL) THEN
    RAISE EXCEPTION 'Auth migration is incomplete: profiles would lose their owner';
  END IF;
END
$validation$;

ALTER TABLE public.profiles DROP CONSTRAINT profiles_id_fkey;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY(id) REFERENCES uloggd_auth."user"(id) ON DELETE CASCADE;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_uloggd_user_created AFTER INSERT ON uloggd_auth."user" FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION private.require_mfa_for_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  IF private.current_profile_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profile_moderation_state state
    WHERE state.profile_id=private.current_profile_id() AND (state.banned_until IS NULL OR state.banned_until>now())
  ) THEN
    RAISE EXCEPTION 'account suspended' USING errcode='42501', hint='This account cannot perform mutations.';
  END IF;
  IF private.current_profile_id() IS NOT NULL AND NOT private.current_mfa_verified() AND EXISTS (
    SELECT 1 FROM uloggd_auth."user" u WHERE u.id=private.current_profile_id() AND (u.two_factor_enabled OR u.legacy_mfa_reenrollment)
  ) THEN
    RAISE EXCEPTION 'second factor required' USING errcode='42501', hint='Complete MFA verification before changing account data.';
  END IF;
  IF tg_op='DELETE' THEN RETURN old; END IF;
  RETURN new;
END
$function$;

CREATE OR REPLACE FUNCTION public.list_own_identities()
RETURNS TABLE(provider text, email text, created_at timestamptz, last_sign_in_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
  SELECT CASE WHEN a.provider_id='credential' THEN 'email' ELSE a.provider_id END,
    coalesce(a.provider_email,u.email),a.created_at::timestamptz,a.last_sign_in_at
  FROM uloggd_auth.account a JOIN uloggd_auth."user" u ON u.id=a.user_id
  WHERE a.user_id=private.current_profile_id()
  ORDER BY a.last_sign_in_at DESC NULLS LAST,a.created_at;
$function$;

CREATE OR REPLACE FUNCTION public.list_own_sessions()
RETURNS TABLE(id uuid,created_at timestamptz,refreshed_at timestamptz,user_agent text,ip text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
  SELECT s.id,s.created_at::timestamptz,s.updated_at::timestamptz,s.user_agent,s.ip_address
  FROM uloggd_auth.session s WHERE s.user_id=private.current_profile_id() AND s.expires_at>now()
  ORDER BY s.updated_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_own_session(target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  IF private.current_profile_id() IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode='42501'; END IF;
  DELETE FROM uloggd_auth.session WHERE id=target AND user_id=private.current_profile_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'session not found' USING errcode='22023'; END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public.adopt_twitch_identity()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE caller uuid := private.current_profile_id(); identity record;
BEGIN
  IF caller IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode='42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=caller AND twitch_username IS NOT NULL) THEN RETURN false; END IF;
  SELECT account_id,provider_username INTO identity FROM uloggd_auth.account WHERE user_id=caller AND provider_id='twitch' LIMIT 1;
  IF identity IS NULL OR identity.provider_username IS NULL OR btrim(identity.provider_username)='' THEN RETURN false; END IF;
  UPDATE public.profiles SET twitch_username=btrim(identity.provider_username),twitch_user_id=identity.account_id WHERE id=caller;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END
$function$;
