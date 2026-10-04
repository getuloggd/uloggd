-- Processing attempts protect CPU. Only an atomic successful change spends the
-- existing five changes / ten minutes allowance.
CREATE TABLE private.profile_image_attempts (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX profile_image_attempts_window_idx ON private.profile_image_attempts(profile_id,attempted_at);
REVOKE ALL ON private.profile_image_attempts FROM PUBLIC,uloggd_anon,uloggd_authenticated;

CREATE TABLE private.verified_profile_media (
  storage_key text PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('avatar','banner')),
  digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
  policy_version text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON private.verified_profile_media FROM PUBLIC,uloggd_anon,uloggd_authenticated;
GRANT SELECT ON private.verified_profile_media TO uloggd_backend;
ALTER TABLE private.verified_profile_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY verified_media_owner ON private.verified_profile_media TO uloggd_backend USING(profile_id=private.current_profile_id());

CREATE FUNCTION public.claim_profile_image_attempt() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE caller uuid:=private.current_profile_id(); used integer; oldest timestamptz;
BEGIN
  IF caller IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.profiles WHERE id=caller FOR UPDATE;
  DELETE FROM private.profile_image_attempts WHERE profile_id=caller AND attempted_at<=clock_timestamp()-interval '10 minutes';
  SELECT count(*),min(attempted_at) INTO used,oldest FROM private.profile_image_attempts WHERE profile_id=caller;
  IF used>=10 THEN RETURN greatest(1,ceil(extract(epoch FROM oldest+interval '10 minutes'-clock_timestamp()))::integer); END IF;
  INSERT INTO private.profile_image_attempts(profile_id) VALUES(caller);
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION public.claim_profile_image_attempt() FROM PUBLIC,uloggd_authenticated;
GRANT EXECUTE ON FUNCTION public.claim_profile_image_attempt() TO uloggd_backend;

CREATE FUNCTION public.commit_profile_media(owner uuid,kind text,key text,reuse boolean DEFAULT false,digest text DEFAULT NULL,policy_version text DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE used integer; oldest timestamptz; current_key text;
BEGIN
  IF owner IS DISTINCT FROM private.current_profile_id() OR owner IS NULL THEN RAISE EXCEPTION 'invalid media owner' USING ERRCODE='42501'; END IF;
  IF kind NOT IN ('avatar','banner') THEN RAISE EXCEPTION 'invalid kind' USING ERRCODE='22023'; END IF;
  SELECT CASE WHEN kind='avatar' THEN avatar_url ELSE banner_url END INTO current_key FROM public.profiles WHERE id=owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile not found' USING ERRCODE='P0002'; END IF;
  IF current_key IS NOT DISTINCT FROM key THEN RETURN 0; END IF;
  SELECT count(*),min(created_at) INTO used,oldest FROM public.profile_image_changes
    WHERE profile_id=owner AND created_at>clock_timestamp()-public.profile_image_change_window();
  IF used>=public.profile_image_change_limit() THEN
    RETURN greatest(1,ceil(extract(epoch FROM oldest+public.profile_image_change_window()-clock_timestamp()))::integer);
  END IF;
  PERFORM public.replace_profile_media(owner,kind,key,reuse);
  INSERT INTO public.profile_image_changes(profile_id,kind) VALUES(owner,upper(kind)::public."ProfileImageKind");
  IF key IS NOT NULL AND NOT reuse AND digest IS NOT NULL AND policy_version IS NOT NULL THEN
    INSERT INTO private.verified_profile_media(storage_key,profile_id,kind,digest,policy_version) VALUES(key,owner,kind,digest,policy_version);
  END IF;
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION public.commit_profile_media(uuid,text,text,boolean,text,text) FROM PUBLIC,uloggd_authenticated;
GRANT EXECUTE ON FUNCTION public.commit_profile_media(uuid,text,text,boolean,text,text) TO uloggd_backend;
