-- The Xbox account on the profile, beside Twitch and Steam: the owner
-- (2026-12-05), "seria bom por no perfil la a conexao do xbox pra clicar e
-- ir pro perfil ... igual e na steam, twitch". The header links a network
-- from a public column of public.profiles, as it does steam_username and
-- twitch_username; public.xbox_accounts stays readable by its owner alone
-- (it holds the XUID and the link's state). So the Gamertag is mirrored
-- into profiles.xbox_gamertag by a trigger on xbox_accounts: set when an
-- account is linked or its Gamertag changes on a sync, cleared when it is
-- unlinked. Nobody writes the column through a request: it is in no UPDATE
-- grant, as the Steam and Twitch columns are not.
--
-- The build running before this one never reads the column, so it keeps
-- working.
--
-- Locks: profiles takes ACCESS EXCLUSIVE briefly for ADD COLUMN of a
-- nullable column with no default (a catalogue change), then one UPDATE
-- per linked account for the backfill.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS,
-- grants restated.
--
-- Forward only.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS xbox_gamertag text;

DO $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_xbox_gamertag_shape'
  ) then
    alter table public.profiles
      add constraint profiles_xbox_gamertag_shape check (
        xbox_gamertag is null
        or (char_length(xbox_gamertag) between 1 and 32 and xbox_gamertag !~ '[[:cntrl:]]')
      );
  end if;
end;
$$;

-- Public like the other networks: visitors read it as they read
-- steam_username.
GRANT SELECT (xbox_gamertag) ON public.profiles TO uloggd_anon, uloggd_authenticated;

CREATE OR REPLACE FUNCTION private.mirror_xbox_gamertag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if tg_op = 'DELETE' then
    update public.profiles set xbox_gamertag = null
     where id = old.profile_id and xbox_gamertag is not null;
    return old;
  end if;
  update public.profiles set xbox_gamertag = new.gamertag
   where id = new.profile_id and xbox_gamertag is distinct from new.gamertag;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.mirror_xbox_gamertag() FROM PUBLIC;

DROP TRIGGER IF EXISTS xbox_accounts_mirror_gamertag ON public.xbox_accounts;
CREATE TRIGGER xbox_accounts_mirror_gamertag
  AFTER INSERT OR DELETE OR UPDATE OF gamertag ON public.xbox_accounts
  FOR EACH ROW EXECUTE FUNCTION private.mirror_xbox_gamertag();

UPDATE public.profiles p
   SET xbox_gamertag = x.gamertag
  FROM public.xbox_accounts x
 WHERE x.profile_id = p.id
   AND p.xbox_gamertag IS DISTINCT FROM x.gamertag;
