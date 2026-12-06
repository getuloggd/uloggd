-- The migration lock of the rolling deploy (docs/operations/local-ci-and-deploy.md,
-- "Migrations come first"). Before it uploads anything, scripts/deploy/replicas.mjs
-- asks the replicas still serving which migrations the product database has, and
-- refuses a commit whose db/migrations holds a version the ledger lacks. The
-- replicas answer through /api/health/replica as uloggd_backend, which cannot read
-- uloggd_migrations (the runner revokes it from PUBLIC), so this function hands
-- out the versions alone: no names, checksums or dates. Nothing else changes.
-- Forward only.

CREATE OR REPLACE FUNCTION private.applied_migrations()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  select coalesce(array_agg(version order by version), '{}'::text[])
    from uloggd_migrations.schema_migrations;
$function$;

REVOKE ALL ON FUNCTION private.applied_migrations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.applied_migrations() TO uloggd_backend;
