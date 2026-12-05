-- Xbox, linked to an account the way Twitch and Steam are: the person signs
-- in to Microsoft, Xbox names the player (XUID and Gamertag) to the server,
-- and only the server writes it. docs/operations/xbox-live.md has the flow.
--
-- 1. public.xbox_accounts: one Xbox account per uloggd account and one uloggd
--    account per Xbox account (the XUID is unique). The XUID is the key, never
--    the Gamertag: a Gamertag can be changed by its owner and taken by
--    somebody else afterwards. The owner reads their own row; nobody else
--    reads it, and no browser role writes it.
-- 2. private.xbox_credentials: the Microsoft refresh token, sealed by the
--    application (AES-256-GCM, bound to the account) before it reaches the
--    database, so a dump of this table is not a key to anybody's Xbox. Only
--    the definer functions below touch it.
-- 3. public.connect_xbox, claim_xbox_sync, record_xbox_sync and
--    mark_xbox_reconnect: uloggd_backend only, acting for the account the
--    session established (backendOwnedDatabase). Each checks that the target
--    is that account.
-- 4. public.disconnect_xbox(): the owner forgets the link, and the sealed
--    token goes with it.
-- 5. export_account_data() (0145's, unchanged otherwise) carries the link
--    under 'xbox', without the token.
--
-- New objects only: the build serving while this one rolls out names none of
-- them. Safe to run twice. Forward only.

CREATE TABLE IF NOT EXISTS public.xbox_accounts (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  xuid text NOT NULL,
  gamertag text NOT NULL,
  gamerpic_url text,
  status text NOT NULL DEFAULT 'connected',
  linked_at timestamptz NOT NULL DEFAULT now(),
  synced_at timestamptz NOT NULL DEFAULT now(),
  -- A XUID is an unsigned 64-bit number written in decimal.
  CONSTRAINT xbox_accounts_xuid_shape CHECK (
    xuid ~ '^[1-9][0-9]{0,19}$' AND xuid::numeric <= 18446744073709551615
  ),
  CONSTRAINT xbox_accounts_gamertag_shape CHECK (
    char_length(gamertag) BETWEEN 1 AND 32 AND gamertag !~ '[[:cntrl:]]'
  ),
  CONSTRAINT xbox_accounts_gamerpic_https CHECK (
    gamerpic_url IS NULL
    OR (gamerpic_url ~ '^https://' AND char_length(gamerpic_url) <= 2048)
  ),
  -- 'reconnect': Microsoft no longer accepts the stored grant (revoked,
  -- expired, password changed). The link stays; syncing needs a new sign-in.
  CONSTRAINT xbox_accounts_status_known CHECK (status IN ('connected', 'reconnect'))
);

CREATE UNIQUE INDEX IF NOT EXISTS xbox_accounts_xuid_key
  ON public.xbox_accounts (xuid);

ALTER TABLE public.xbox_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS xbox_accounts_owner_read ON public.xbox_accounts;
CREATE POLICY xbox_accounts_owner_read ON public.xbox_accounts
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = private.current_profile_id());

-- Exactly these, whatever default privileges a database carries.
REVOKE ALL ON TABLE public.xbox_accounts FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.xbox_accounts TO uloggd_authenticated;

CREATE TABLE IF NOT EXISTS private.xbox_credentials (
  profile_id uuid PRIMARY KEY REFERENCES public.xbox_accounts(profile_id) ON DELETE CASCADE,
  sealed_token text NOT NULL,
  token_key text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- When a sync last took this grant (claim_xbox_sync). Microsoft rotates
  -- refresh tokens, so two replicas redeeming the same one at once would
  -- leave one of them holding a spent token.
  claimed_at timestamptz,
  -- The application's sealed form (src/integrations/xbox/token-seal.ts). A
  -- token stored in the clear would not match it.
  CONSTRAINT xbox_credentials_sealed CHECK (sealed_token ~ '^v1\.[A-Za-z0-9_-]{1,32}\.'),
  CONSTRAINT xbox_credentials_key_shape CHECK (token_key ~ '^[A-Za-z0-9_-]{1,32}$')
);

ALTER TABLE private.xbox_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.xbox_credentials FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- The shape checks the functions share, so a refusal reads the same from
-- each. 22023 with a readable message, as the API maps it.
CREATE OR REPLACE FUNCTION private.check_xbox_player(xuid text, gamertag text, gamerpic_url text)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
begin
  if xuid is null or xuid !~ '^[1-9][0-9]{0,19}$'
     or xuid::numeric > 18446744073709551615 then
    raise exception 'invalid xuid' using errcode = '22023';
  end if;
  if gamertag is null or char_length(gamertag) not between 1 and 32
     or gamertag ~ '[[:cntrl:]]' then
    raise exception 'invalid gamertag' using errcode = '22023';
  end if;
  if gamerpic_url is not null
     and (gamerpic_url !~ '^https://' or char_length(gamerpic_url) > 2048) then
    raise exception 'invalid gamerpic' using errcode = '22023';
  end if;
end;
$function$;

REVOKE ALL ON FUNCTION private.check_xbox_player(text, text, text) FROM PUBLIC;

-- The account the backend acts for, and only that one.
CREATE OR REPLACE FUNCTION private.require_xbox_owner(target uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $function$
begin
  if target is null or target is distinct from private.current_profile_id() then
    raise exception 'not the owner' using errcode = '42501';
  end if;
end;
$function$;

REVOKE ALL ON FUNCTION private.require_xbox_owner(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.connect_xbox(
  target uuid,
  xuid text,
  gamertag text,
  gamerpic_url text,
  sealed_token text,
  token_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  perform private.require_xbox_owner(target);
  perform private.check_xbox_player(xuid, gamertag, gamerpic_url);

  insert into public.xbox_accounts as current
         (profile_id, xuid, gamertag, gamerpic_url, status, linked_at, synced_at)
  values (target, xuid, gamertag, gamerpic_url, 'connected', now(), now())
  on conflict (profile_id) do update
     set xuid = excluded.xuid,
         gamertag = excluded.gamertag,
         gamerpic_url = excluded.gamerpic_url,
         status = 'connected',
         -- Connecting the same player again is a refresh, not a new link.
         linked_at = case when current.xuid = excluded.xuid
                          then current.linked_at else now() end,
         synced_at = now();

  if sealed_token is null then
    delete from private.xbox_credentials where profile_id = target;
  else
    insert into private.xbox_credentials (profile_id, sealed_token, token_key, updated_at)
    values (target, sealed_token, token_key, now())
    on conflict (profile_id) do update
       set sealed_token = excluded.sealed_token,
           token_key = excluded.token_key,
           updated_at = now(),
           claimed_at = null;
  end if;
exception
  -- Its own words, so the callback can say "that Xbox account is on another
  -- uloggd account" instead of a generic failure.
  when unique_violation then
    raise exception 'xbox account already linked' using errcode = '23505';
end;
$function$;

-- A sync takes the grant, at most once a minute per account, atomically: of
-- two replicas asked at once, one gets 'claimed' and the token, the other
-- 'busy'. 'missing' when there is no grant to take.
CREATE OR REPLACE FUNCTION public.claim_xbox_sync(target uuid)
RETURNS TABLE(outcome text, xuid text, sealed_token text, token_key text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  perform private.require_xbox_owner(target);
  return query
    update private.xbox_credentials c
       set claimed_at = now()
      from public.xbox_accounts a
     where c.profile_id = target
       and a.profile_id = c.profile_id
       and (c.claimed_at is null or c.claimed_at < now() - interval '60 seconds')
    returning 'claimed'::text, a.xuid, c.sealed_token, c.token_key;
  if found then
    return;
  end if;
  return query
    select case when exists (
             select 1 from private.xbox_credentials c where c.profile_id = target
           ) then 'busy' else 'missing' end,
           null::text, null::text, null::text;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_xbox_sync(
  target uuid,
  xuid text,
  gamertag text,
  gamerpic_url text,
  sealed_token text,
  token_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  linked text;
begin
  perform private.require_xbox_owner(target);
  perform private.check_xbox_player(xuid, gamertag, gamerpic_url);

  select a.xuid into linked
    from public.xbox_accounts a
   where a.profile_id = target
   for update;
  if linked is null then
    raise exception 'xbox account not linked' using errcode = '55006';
  end if;
  -- A refresh token answers for the player it was issued to. Another XUID
  -- here means something is wrong, and a sync must not move the link.
  if linked <> xuid then
    raise exception 'xbox account changed' using errcode = '55006';
  end if;

  update public.xbox_accounts
     set gamertag = record_xbox_sync.gamertag,
         gamerpic_url = record_xbox_sync.gamerpic_url,
         status = 'connected',
         synced_at = now()
   where profile_id = target;

  if sealed_token is not null then
    update private.xbox_credentials
       set sealed_token = record_xbox_sync.sealed_token,
           token_key = record_xbox_sync.token_key,
           updated_at = now()
     where profile_id = target;
  end if;
end;
$function$;

-- Microsoft refused the grant this sync redeemed (`failed_token`), or there
-- is none (null). Only that grant is dropped: if a newer one was stored
-- meanwhile (a reconnect, another sync), the link keeps it and its status.
CREATE OR REPLACE FUNCTION public.mark_xbox_reconnect(target uuid, failed_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  perform private.require_xbox_owner(target);
  if failed_token is not null then
    delete from private.xbox_credentials
     where profile_id = target and sealed_token = failed_token;
  end if;
  -- A grant Microsoft refuses is worth nothing; keeping it is only risk.
  update public.xbox_accounts a set status = 'reconnect'
   where a.profile_id = target
     and not exists (
       select 1 from private.xbox_credentials c where c.profile_id = target
     );
end;
$function$;

CREATE OR REPLACE FUNCTION public.disconnect_xbox()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  -- The sealed token goes with the row (ON DELETE CASCADE).
  delete from public.xbox_accounts where profile_id = private.current_profile_id();
end;
$function$;

REVOKE ALL ON FUNCTION public.connect_xbox(uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_xbox_sync(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_xbox_sync(uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_xbox_reconnect(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.disconnect_xbox() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.connect_xbox(uuid, text, text, text, text, text) TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.claim_xbox_sync(uuid) TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.record_xbox_sync(uuid, text, text, text, text, text) TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.mark_xbox_reconnect(uuid, text) TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.disconnect_xbox() TO uloggd_authenticated, uloggd_backend;

-- 5. The data export, 0145's with the link added.
CREATE OR REPLACE FUNCTION public.export_account_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is not null
     and not private.current_mfa_verified()
     and exists (
       select 1 from uloggd_auth."user" u
        where u.id = private.current_profile_id()
          and (u.two_factor_enabled or u.legacy_mfa_reenrollment)
     ) then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  return (
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select to_jsonb(p) - 'verified_by'
        from public.profiles p where p.id = private.current_profile_id()
    ),
    'library', (
      select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb)
        from public.user_games g where g.profile_id = private.current_profile_id()
    ),
    'copies', (
      select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at), '[]'::jsonb)
        from public.library_entries e where e.profile_id = private.current_profile_id()
    ),
    'ignored_games', (
      select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]'::jsonb)
        from public.ignored_games i where i.profile_id = private.current_profile_id()
    ),
    'reviews', (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
        from public.reviews r where r.profile_id = private.current_profile_id()
    ),
    'sessions', (
      select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
        from public.diary_entries d where d.profile_id = private.current_profile_id()
    ),
    'journeys', (
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        from public.journeys j where j.profile_id = private.current_profile_id()
    ),
    'lists', (
      select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
          'items', (
            select coalesce(jsonb_agg(to_jsonb(item) order by item.position, item.created_at), '[]'::jsonb)
              from public.game_list_items item where item.list_id = l.id
          ),
          'tiers', (
            select coalesce(jsonb_agg(to_jsonb(tier) order by tier.position), '[]'::jsonb)
              from public.tierlist_tiers tier where tier.list_id = l.id
          ),
          'tier_items', (
            select coalesce(jsonb_agg(to_jsonb(placed) order by placed.tier_id, placed.position), '[]'::jsonb)
              from public.tierlist_items placed where placed.list_id = l.id
          )
        )), '[]'::jsonb)
        from public.game_lists l where l.profile_id = private.current_profile_id()
    ),
    'list_folders', (
      select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
          'list_ids', (
            select coalesce(jsonb_agg(item.list_id order by item.created_at), '[]'::jsonb)
              from public.list_folder_items item where item.folder_id = f.id
          )
        ) order by f.position), '[]'::jsonb)
        from public.list_folders f where f.profile_id = private.current_profile_id()
    ),
    'awards', (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at), '[]'::jsonb)
        from public.game_awards a where a.profile_id = private.current_profile_id()
    ),
    'screenshots', (
      select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
        from public.screenshots s where s.profile_id = private.current_profile_id()
    ),
    'comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.content_comments c where c.author_id = private.current_profile_id()
    ),
    'profile_comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.profile_comments c where c.author_id = private.current_profile_id()
    ),
    'likes', (
      select coalesce(jsonb_agg(to_jsonb(k) order by k.created_at), '[]'::jsonb)
        from public.content_likes k where k.profile_id = private.current_profile_id()
    ),
    -- Like a like: the mark and what it is on, by id, not the card's
    -- contents, which are its owner's.
    'bingo_marks', (
      select coalesce(jsonb_agg(
          to_jsonb(m) || jsonb_build_object('list_id', i.list_id)
          order by m.created_at, m.item_id
        ), '[]'::jsonb)
        from public.list_bingo_marks m
        join public.game_list_items i on i.id = m.item_id
       where m.profile_id = private.current_profile_id()
    ),
    'follows', (
      select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb)
        from public.follows f where f.follower_id = private.current_profile_id()
    ),
    'drafts', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.drafts d where d.profile_id = private.current_profile_id()
    ),
    'profile_layout', (
      select to_jsonb(layout)
        from public.profile_layouts layout
       where layout.profile_id = private.current_profile_id()
    ),
    'minerals', (
      select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
        from public.mineral_grants m where m.profile_id = private.current_profile_id()
    ),
    'recently_viewed', (
      select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb)
        from public.content_views v where v.viewer_id = private.current_profile_id()
    ),
    'developer_apps', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.developer_apps d where d.profile_id = private.current_profile_id()
    ),
    -- The link as its owner sees it. The sealed token is not personal data
    -- the person can use, and is never exported.
    'xbox', (
      select to_jsonb(x) - 'profile_id'
        from public.xbox_accounts x where x.profile_id = private.current_profile_id()
    )
  )
  where private.current_profile_id() is not null
  );
end;
$function$;
