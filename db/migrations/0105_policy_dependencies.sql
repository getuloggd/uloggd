-- Read-only predicates used directly by RLS policies need caller execution.
-- Other private functions remain unavailable to browser identities.
GRANT EXECUTE ON FUNCTION private.is_moderator(uuid) TO uloggd_anon, uloggd_authenticated;
-- pgcrypto is a standard PostgreSQL extension, installed in this explicit schema.
GRANT USAGE ON SCHEMA extensions TO uloggd_anon, uloggd_authenticated, uloggd_backend;
