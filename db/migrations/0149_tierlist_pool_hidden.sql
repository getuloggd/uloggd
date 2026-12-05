-- Taking a game out of a tierlist's pool: an editor's pool is their own
-- library minus what the board already holds, and a library carries games
-- nobody would ever rank (a chess site, a launcher). The owner (2026-12-05,
-- from a friend's suggestion): "um botao de deletar a existencia de algo da
-- pool ... pra tirar coisa q eu nunca vou rankear". The game stays in the
-- library; this board's pool, for this editor, stops offering it, until they
-- put it back.
--
-- One row per editor, board and game, private to the editor: a collaborator
-- edits with their own library as the pool, so what they set aside is
-- theirs too. A game set aside and then placed on the board from the
-- catalogue is simply on the board; the row only filters the pool.
--
-- The build running before this one never reads the table, so it keeps
-- working; its pool still offers every game.
--
-- Locks: a new table, its index, policies and triggers. Nothing existing is
-- locked beyond the references' SHARE ROW EXCLUSIVE for the foreign keys.
--
-- Safe to run twice: IF NOT EXISTS, DROP ... IF EXISTS, CREATE OR REPLACE,
-- grants restated.
--
-- Forward only.

CREATE TABLE IF NOT EXISTS public.tierlist_pool_hidden (
  list_id uuid NOT NULL REFERENCES public.game_lists(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  igdb_id integer NOT NULL CHECK (igdb_id > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (list_id, profile_id, igdb_id)
);
-- The cascade from a deleted account; a board's rows per editor ride the
-- primary key.
CREATE INDEX IF NOT EXISTS tierlist_pool_hidden_profile
  ON public.tierlist_pool_hidden(profile_id);
ALTER TABLE public.tierlist_pool_hidden ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tierlist_pool_hidden_own_read ON public.tierlist_pool_hidden;
CREATE POLICY tierlist_pool_hidden_own_read ON public.tierlist_pool_hidden
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS tierlist_pool_hidden_own_delete ON public.tierlist_pool_hidden;
CREATE POLICY tierlist_pool_hidden_own_delete ON public.tierlist_pool_hidden
  FOR DELETE TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
-- Only somebody who edits the board (its owner or a collaborator) has a pool
-- on it, and only a tierlist has a pool.
DROP POLICY IF EXISTS tierlist_pool_hidden_own_insert ON public.tierlist_pool_hidden;
CREATE POLICY tierlist_pool_hidden_own_insert ON public.tierlist_pool_hidden
  FOR INSERT TO uloggd_authenticated
  WITH CHECK (
    profile_id = (SELECT private.current_profile_id())
    AND private.can_edit_list(list_id)
    AND EXISTS (
      SELECT 1 FROM public.game_lists l
      WHERE l.id = tierlist_pool_hidden.list_id AND l.kind = 'TIERLIST'
    )
  );

-- Exactly these, whatever default privileges a database carries: nothing to
-- visitors, and no UPDATE, since a row has nothing to change.
REVOKE ALL ON public.tierlist_pool_hidden
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT, INSERT, DELETE ON public.tierlist_pool_hidden
  TO uloggd_authenticated, uloggd_backend;

-- Setting games aside is quick work down a long pool, but not hundreds a
-- minute.
CREATE OR REPLACE FUNCTION private.rate_limit_tierlist_pool_hidden()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  perform private.claim_rate_limit('tierlist_pool_hidden', 120, interval '5 minutes');
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.rate_limit_tierlist_pool_hidden() FROM PUBLIC;

DROP TRIGGER IF EXISTS rate_limit_tierlist_pool_hidden ON public.tierlist_pool_hidden;
CREATE TRIGGER rate_limit_tierlist_pool_hidden
  BEFORE INSERT ON public.tierlist_pool_hidden
  FOR EACH ROW EXECUTE FUNCTION private.rate_limit_tierlist_pool_hidden();

-- Suspended accounts and sessions owing a second factor change nothing, here
-- as on every table of user content.
DROP TRIGGER IF EXISTS require_mfa_for_mutation ON public.tierlist_pool_hidden;
CREATE TRIGGER require_mfa_for_mutation
  BEFORE INSERT OR DELETE ON public.tierlist_pool_hidden
  FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();
