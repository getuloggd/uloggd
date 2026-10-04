-- Provider-independent transaction roles. Runtime sessions start as the bounded backend role.
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='uloggd_anon') THEN CREATE ROLE uloggd_anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='uloggd_authenticated') THEN CREATE ROLE uloggd_authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='uloggd_backend') THEN CREATE ROLE uloggd_backend NOLOGIN NOINHERIT; END IF;
  EXECUTE format('GRANT uloggd_backend TO %I', current_user);
END
$roles$;
ALTER ROLE uloggd_anon NOLOGIN NOINHERIT NOBYPASSRLS;
ALTER ROLE uloggd_authenticated NOLOGIN NOINHERIT NOBYPASSRLS;
ALTER ROLE uloggd_backend NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT uloggd_anon, uloggd_authenticated TO uloggd_backend;
GRANT USAGE ON SCHEMA public, private TO uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON SCHEMA uloggd_auth FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA uloggd_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA uloggd_auth TO uloggd_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA uloggd_auth TO uloggd_backend;
ALTER DEFAULT PRIVILEGES IN SCHEMA uloggd_auth GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO uloggd_backend;

CREATE OR REPLACE FUNCTION private.current_profile_id()
RETURNS uuid LANGUAGE sql STABLE SET search_path=''
AS $function$
  SELECT nullif(current_setting('uloggd.profile_id', true), '')::uuid;
$function$;

CREATE OR REPLACE FUNCTION private.current_mfa_verified()
RETURNS boolean LANGUAGE sql STABLE SET search_path=''
AS $function$
  SELECT coalesce(current_setting('uloggd.mfa_verified', true) = 'true', false);
$function$;

REVOKE ALL ON FUNCTION private.current_profile_id(), private.current_mfa_verified() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_profile_id(), private.current_mfa_verified() TO uloggd_anon, uloggd_authenticated, uloggd_backend;
