CREATE OR REPLACE FUNCTION catalog.assert_capacity() RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $function$
BEGIN
  IF pg_database_size(current_database()) >= 8589934592 THEN
    RAISE EXCEPTION 'Catalog storage safety reserve reached' USING ERRCODE='53100';
  END IF;
END
$function$;

DO $roles$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='uloggd_catalog') THEN
    CREATE ROLE uloggd_catalog NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT uloggd_catalog TO %I',current_user);
END $roles$;
GRANT USAGE ON SCHEMA catalog TO uloggd_catalog;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA catalog TO uloggd_catalog;
GRANT EXECUTE ON FUNCTION catalog.fold(text),catalog.assert_capacity() TO uloggd_catalog;
REVOKE ALL ON FUNCTION catalog.assert_capacity() FROM PUBLIC;
