-- Preserve each existing domain rule. Only the audited identity accessor and explicit role targets change.

-- This obsolete storage-path helper has no call sites or database dependents; Square media uses storage keys.
DROP FUNCTION public.screenshot_file_visible(text);

CREATE OR REPLACE FUNCTION private.assert_moderation_target(target_profile uuid)
 RETURNS "AccountRole"
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_role public."AccountRole";
  target_role public."AccountRole";
begin
  actor_role := private.moderation_actor_role();
  if actor_role not in ('MODERATOR', 'ADMIN') then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if target_profile = private.current_profile_id() then
    raise exception 'cannot moderate yourself' using errcode = '22023';
  end if;

  select role into target_role
  from public.profiles where id = target_profile;
  if target_role is null then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  if actor_role = 'MODERATOR' and target_role <> 'USER' then
    raise exception 'insufficient role hierarchy' using errcode = '42501';
  end if;
  if actor_role = 'ADMIN' and target_role = 'ADMIN' then
    raise exception 'cannot moderate another admin' using errcode = '42501';
  end if;
  return target_role;
end;
$function$;

CREATE OR REPLACE FUNCTION private.claim_rate_limit(action_name text, allowance integer, window_size interval)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  used integer;
  oldest timestamptz;
  wait_seconds integer;
begin
  -- No session means no actor to limit. Everything that reaches here is
  -- already behind row level security, which is what decides whether the write
  -- is allowed at all.
  if caller is null then return; end if;

  -- Held for the rest of the transaction so two requests racing each other
  -- cannot both read one short of the ceiling and both write.
  perform 1 from public.profiles where id = caller for update;

  -- Rows outside the window are of no further use to anyone, and dropping them
  -- here is what keeps the table bounded without a scheduled job.
  delete from private.rate_events
   where profile_id = caller
     and action = action_name
     and created_at <= clock_timestamp() - window_size;

  select count(*), min(created_at) into used, oldest
    from private.rate_events
   where profile_id = caller and action = action_name;

  if used >= allowance then
    wait_seconds := greatest(
      1,
      ceil(
        extract(epoch from (oldest + window_size - clock_timestamp()))
      )::integer
    );
    raise exception 'rate limit: % in %s', action_name, wait_seconds
      using errcode = '53400',
            hint = wait_seconds::text;
  end if;

  insert into private.rate_events (profile_id, action)
  values (caller, action_name);
end;
$function$;

CREATE OR REPLACE FUNCTION private.is_moderator(user_id uuid DEFAULT private.current_profile_id())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.profiles
    where id = user_id and role in ('MODERATOR', 'ADMIN')
  );
$function$;

CREATE OR REPLACE FUNCTION private.moderation_actor_role()
 RETURNS "AccountRole"
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select role from public.profiles where id = private.current_profile_id()
$function$;

CREATE OR REPLACE FUNCTION public.abandon_play_session(session uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  removed integer;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  delete from public.diary_entries
  where id = session
    and profile_id = private.current_profile_id()
    and open_since is not null
    and not exists(
      select 1 from public.diary_entry_events where entry_id = session
    );
  get diagnostics removed = row_count;
  return removed > 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_game_to_list(target_list uuid, game_id integer, game_slug text)
 RETURNS game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.game_list_items;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists(select 1 from public.game_lists where id = target_list and profile_id = private.current_profile_id()) then raise exception 'list not found' using errcode = '42501'; end if;
  insert into public.game_list_items(list_id, igdb_id, game_slug, position)
  values(target_list, game_id, trim(game_slug), coalesce((select max(position) + 1 from public.game_list_items where list_id = target_list), 0))
  on conflict(list_id, igdb_id) do update set game_slug = excluded.game_slug
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_play_event(session uuid, event_kind text, event_body text DEFAULT NULL::text, event_marker text DEFAULT NULL::text, shot uuid DEFAULT NULL::uuid, happened_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS diary_entry_events
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.diary_entry_events;
  opened timestamptz;
  run uuid;
  said text;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select open_since, journey_id into opened, run from public.diary_entries
  where id = session and profile_id = private.current_profile_id();
  if opened is null then
    raise exception 'session not open' using errcode = '42501';
  end if;
  if event_kind not in ('NOTE', 'SHOT', 'PROGRESS', 'STOP') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  if shot is not null and not exists(
    select 1 from public.screenshots
    where id = shot and profile_id = private.current_profile_id() and deleted_at is null
  ) then
    raise exception 'screenshot not found' using errcode = '42501';
  end if;

  insert into public.diary_entry_events
    (entry_id, profile_id, kind, body, marker, screenshot_id, at)
  values (
    session, private.current_profile_id(), event_kind,
    nullif(trim(coalesce(event_body, '')), ''),
    nullif(trim(coalesce(event_marker, '')), ''),
    shot,
    -- Never before the session began, and never in the future.
    least(greatest(coalesce(happened_at, now()), opened), now())
  )
  returning * into result;

  if run is not null and event_kind in ('STOP', 'PROGRESS') then
    said := coalesce(result.marker, result.body);
    if said is not null then
      update public.journeys
      set progress = left(said, 160), updated_at = now()
      where id = run and profile_id = private.current_profile_id();
    end if;
  end if;

  update public.diary_entries set updated_at = now() where id = session;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.award_eligible_games(target uuid)
 RETURNS TABLE(igdb_id integer, game_slug text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.game_awards;
begin
  select * into a from public.game_awards where id=target and profile_id=private.current_profile_id();
  if not found then raise exception 'award not found' using errcode='P0002'; end if;
  if a.source='LIST' then
    return query select item.igdb_id, item.game_slug::text from public.game_list_items item
      join public.game_lists l on l.id=item.list_id
      where l.id=a.source_list_id and l.profile_id=a.profile_id order by item.position,item.igdb_id;
  elsif a.source='PLAYED_YEAR' then
    return query select played.igdb_id, coalesce(
      (select d.game_slug::text from public.diary_entries d where d.profile_id=a.profile_id and d.igdb_id=played.igdb_id limit 1),
      (select r.game_slug::text from public.reviews r where r.profile_id=a.profile_id and r.igdb_id=played.igdb_id limit 1),
      (select j.game_slug::text from public.journeys j where j.profile_id=a.profile_id and j.igdb_id=played.igdb_id limit 1),'')
      from private.award_played_ids(a.profile_id,a.year) as played(igdb_id) order by played.igdb_id;
  else
    return query select g.igdb_id, g.game_slug::text from public.user_games g
      where g.profile_id=a.profile_id order by g.game_slug,g.igdb_id;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.block_profile(target_profile uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if target_profile = private.current_profile_id() then raise exception 'cannot block yourself' using errcode = '22023'; end if;
  if not exists(select 1 from public.profiles where id = target_profile) then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  insert into public.blocks(blocker_id, blocked_id)
  values(private.current_profile_id(), target_profile)
  on conflict do nothing;
  delete from public.follows
  where (follower_id = private.current_profile_id() and following_id = target_profile)
     or (follower_id = target_profile and following_id = private.current_profile_id());
  delete from public.notifications
  where (recipient_id = private.current_profile_id() and actor_id = target_profile)
     or (recipient_id = target_profile and actor_id = private.current_profile_id());
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bulk_delete_diary_days(game_id integer, days date[], entry_journey uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if days is null or array_length(days, 1) is null or array_length(days, 1) > 366 then raise exception 'invalid days' using errcode = '22023'; end if;

  with deleted as (
    delete from public.diary_entries entry
    where entry.profile_id = private.current_profile_id()
      and entry.igdb_id = game_id
      and entry.journey_id is not distinct from entry_journey
      and exists (
        select 1 from unnest(days) as day
        where day between entry.played_on and coalesce(entry.ended_on, entry.played_on)
      )
    returning 1
  )
  select count(*) into removed from deleted;
  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bulk_save_diary_days(game_id integer, game_slug text, days date[], entry_journey uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare inserted integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if game_id <= 0 or char_length(trim(game_slug)) not between 1 and 255 then raise exception 'invalid game' using errcode = '22023'; end if;
  if days is null or array_length(days, 1) is null or array_length(days, 1) > 366 then raise exception 'invalid days' using errcode = '22023'; end if;
  if exists(select 1 from unnest(days) as day where day is null or day > current_date) then
    raise exception 'invalid day' using errcode = '22023';
  end if;
  if entry_journey is not null and not exists(
    select 1 from public.journeys where id = entry_journey and profile_id = private.current_profile_id() and igdb_id = game_id
  ) then raise exception 'journey not found' using errcode = 'P0002'; end if;

  with candidate as (
    select distinct day from unnest(days) as day
    where not exists (
      select 1 from public.diary_entries entry
      where entry.profile_id = private.current_profile_id()
        and entry.igdb_id = game_id
        and entry.journey_id is not distinct from entry_journey
        and day between entry.played_on and coalesce(entry.ended_on, entry.played_on)
    )
  ),
  created as (
    insert into public.diary_entries(profile_id, igdb_id, game_slug, played_on, journey_id)
    select private.current_profile_id(), game_id, trim(game_slug), day, entry_journey from candidate
    returning 1
  )
  select count(*) into inserted from created;
  return inserted;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_follow_request(target_profile uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  delete from public.follow_requests
  where requester_id = private.current_profile_id() and target_id = target_profile;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.change_username(candidate text)
 RETURNS TABLE(username text, changed_at timestamp with time zone, next_change_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  normalized text := lower(trim(candidate));
  current_profile public.profiles;
  changed_time timestamptz := now();
  reserved constant text[] := array[
    'admin','administrator','api','auth','callback','help','legal','login',
    'logout','moderator','onboarding','privacy','profile','reset-password',
    'settings','support','terms','uloggd','www'
  ];
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into current_profile
  from public.profiles
  where id = private.current_profile_id()
  for update;

  if current_profile.id is null or current_profile.username is null then
    raise exception 'profile missing' using errcode = 'P0002';
  end if;
  if normalized is null
    or char_length(normalized) not between 3 and 32
    or normalized !~ '^[a-z0-9][a-z0-9_]*[a-z0-9]$'
    or position('__' in normalized) > 0 then
    raise exception 'invalid username' using errcode = '22023';
  end if;
  if normalized = any(reserved) then
    raise exception 'reserved username' using errcode = '22023';
  end if;
  if normalized = current_profile.username then
    raise exception 'username unchanged' using errcode = '22023';
  end if;
  if current_profile.username_changed_at is not null
    and current_profile.username_changed_at > changed_time - interval '30 days'
  then
    raise exception 'username cooldown'
      using errcode = 'P0001',
      detail = (
        current_profile.username_changed_at + interval '30 days'
      )::text;
  end if;
  if exists(
    select 1 from public.profiles
    where lower(username) = normalized and id <> private.current_profile_id()
  ) or exists(
    select 1 from public.username_change_history
    where lower(old_username) = normalized
      and changed_at > changed_time - interval '30 days'
  ) then
    raise exception 'username unavailable' using errcode = '23505';
  end if;

  insert into public.username_change_history(
    profile_id, old_username, new_username, changed_at
  ) values (
    private.current_profile_id(), current_profile.username, normalized, changed_time
  );

  update public.profiles
  set
    username = normalized,
    username_changed_at = changed_time,
    updated_at = changed_time
  where id = private.current_profile_id();

  return query select
    normalized,
    changed_time,
    changed_time + interval '30 days';
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_level_minerals()
 RETURNS TABLE(level integer, mineral "MineralKind")
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  caller uuid := private.current_profile_id();
  paid_before integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select coalesce(max(g.level), 1) into paid_before
    from public.mineral_grants g
   where g.profile_id = caller;

  perform private.grant_level_minerals(caller);

  return query
    select g.level, g.mineral
      from public.mineral_grants g
     where g.profile_id = caller
       and g.level > paid_before
     order by g.level;
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_profile_image_change(image_kind text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  resolved public."ProfileImageKind";
  oldest timestamptz;
  used integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if image_kind not in ('AVATAR', 'BANNER') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  resolved := image_kind::public."ProfileImageKind";

  -- Locked for the duration so two uploads cannot both read four and both
  -- write a fifth.
  perform 1 from public.profiles where id = caller for update;

  -- The window covers both kinds together. Someone alternating avatar and
  -- banner is doing the same thing to the same readers, and two separate
  -- allowances would simply double the ceiling.
  -- `clock_timestamp()`, not `now()`. Rows are stamped with the wall clock,
  -- and `now()` is the start of the transaction: comparing one against the
  -- other made the remaining wait come out longer than the window itself for
  -- anything measured inside a single transaction.
  select count(*), min(created_at) into used, oldest
    from public.profile_image_changes
   where profile_id = caller
     and created_at > clock_timestamp() - public.profile_image_change_window();

  if used >= public.profile_image_change_limit() then
    return greatest(
      1,
      ceil(
        extract(
          epoch
          from (
            oldest + public.profile_image_change_window() - clock_timestamp()
          )
        )
      )::integer
    );
  end if;

  insert into public.profile_image_changes (profile_id, kind)
  values (caller, resolved);
  return 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_username(candidate text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  normalized text := lower(trim(candidate));
  reserved constant text[] := array[
    'admin','administrator','api','auth','callback','help','legal','login',
    'logout','moderator','onboarding','privacy','profile','reset-password',
    'settings','support','terms','uloggd','www'
  ];
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if normalized is null
    or char_length(normalized) not between 3 and 32
    or normalized !~ '^[a-z0-9][a-z0-9_]*[a-z0-9]$'
    or position('__' in normalized) > 0 then
    raise exception 'invalid username' using errcode = '22023';
  end if;
  if normalized = any(reserved) then
    raise exception 'reserved username' using errcode = '22023';
  end if;

  update public.profiles
  set username = normalized, updated_at = now()
  where id = private.current_profile_id() and username is null;

  if not found then
    raise exception 'profile missing or username already claimed' using errcode = 'P0002';
  end if;
  return jsonb_build_object('username', normalized);
end;
$function$;

CREATE OR REPLACE FUNCTION public.close_play_session(session uuid, session_minutes integer DEFAULT NULL::integer, session_note text DEFAULT NULL::text, finished boolean DEFAULT NULL::boolean)
 RETURNS diary_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.diary_entries;
  opened timestamptz;
  elapsed integer;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select open_since into opened from public.diary_entries
  where id = session and profile_id = private.current_profile_id();
  if opened is null then
    raise exception 'session not open' using errcode = '42501';
  end if;
  if session_minutes is not null
     and (session_minutes < 0 or session_minutes > 100000) then
    raise exception 'invalid minutes' using errcode = '22023';
  end if;

  elapsed := least(
    floor(extract(epoch from (now() - opened)) / 60)::integer,
    960
  );

  update public.diary_entries
  set
    open_since = null,
    minutes = nullif(coalesce(session_minutes, elapsed), 0),
    -- The session began on the day it began, whatever day it is now, and a
    -- session across midnight says so in the range it already has.
    played_on = (opened at time zone 'UTC')::date,
    ended_on = case
      when current_date > (opened at time zone 'UTC')::date then current_date
      else ended_on
    end,
    note = coalesce(nullif(trim(coalesce(session_note, '')), ''), note),
    marks_finish = coalesce(finished, marks_finish),
    updated_at = now()
  where id = session and profile_id = private.current_profile_id()
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.commit_backloggd_import(import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  candidate public.backloggd_imports%rowtype;
  valid_count integer := 0;
  existing_count integer := 0;
  inserted_count integer := 0;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into candidate
  from public.backloggd_imports
  where id = import_id and profile_id = private.current_profile_id()
  for update;

  if not found then
    raise exception 'import not found' using errcode = 'P0002';
  end if;
  if candidate.status <> 'PREVIEWED' then
    raise exception 'import is not available' using errcode = '22023';
  end if;
  if candidate.expires_at <= now() then
    update public.backloggd_imports
    set status = 'FAILED', error_code = 'preview_expired', items = '[]'::jsonb
    where id = candidate.id;
    raise exception 'import expired' using errcode = '22023';
  end if;

  with valid_items as (
    select distinct on ((entry ->> 'igdb_id')::integer)
      (entry ->> 'igdb_id')::integer as igdb_id,
      entry ->> 'game_slug' as game_slug,
      (entry ->> 'status')::public."GameStatus" as game_status,
      (entry ->> 'playing')::boolean as playing,
      (entry ->> 'backlog')::boolean as backlog,
      (entry ->> 'wishlist')::boolean as wishlist,
      case
        when jsonb_typeof(entry -> 'quick_rating') = 'number'
          then (entry ->> 'quick_rating')::integer
        else null
      end as quick_rating
    from jsonb_array_elements(candidate.items) entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'igdb_id' ~ '^[1-9][0-9]{0,8}$'
      and entry ->> 'game_slug' ~ '^[a-z0-9-]{1,80}$'
      and entry ->> 'status' in ('WISHLIST', 'BACKLOG', 'PLAYING', 'COMPLETED')
      and entry ->> 'playing' in ('true', 'false')
      and entry ->> 'backlog' in ('true', 'false')
      and entry ->> 'wishlist' in ('true', 'false')
      and entry ? 'quick_rating'
      and (
        jsonb_typeof(entry -> 'quick_rating') = 'null'
        or (
          jsonb_typeof(entry -> 'quick_rating') = 'number'
          and entry ->> 'quick_rating' ~ '^(0|[1-9][0-9]?|100)$'
        )
      )
      and (
        entry ->> 'status' = 'COMPLETED'
        or (entry ->> 'status' = 'PLAYING' and entry ->> 'playing' = 'true')
        or (entry ->> 'status' = 'WISHLIST' and entry ->> 'wishlist' = 'true')
        or (entry ->> 'status' = 'BACKLOG' and entry ->> 'backlog' = 'true')
      )
    order by (entry ->> 'igdb_id')::integer
  )
  select count(*)::integer into valid_count from valid_items;

  if valid_count <> candidate.validated_count then
    raise exception 'import validation mismatch' using errcode = '22023';
  end if;

  with valid_items as (
    select distinct (entry ->> 'igdb_id')::integer as igdb_id
    from jsonb_array_elements(candidate.items) entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'igdb_id' ~ '^[1-9][0-9]{0,8}$'
      and entry ->> 'game_slug' ~ '^[a-z0-9-]{1,80}$'
  )
  select count(*)::integer into existing_count
  from valid_items item
  join public.user_games game
    on game.profile_id = private.current_profile_id() and game.igdb_id = item.igdb_id;

  with valid_items as (
    select distinct on ((entry ->> 'igdb_id')::integer)
      (entry ->> 'igdb_id')::integer as igdb_id,
      entry ->> 'game_slug' as game_slug,
      (entry ->> 'status')::public."GameStatus" as game_status,
      (entry ->> 'playing')::boolean as playing,
      (entry ->> 'backlog')::boolean as backlog,
      (entry ->> 'wishlist')::boolean as wishlist,
      case
        when jsonb_typeof(entry -> 'quick_rating') = 'number'
          then (entry ->> 'quick_rating')::integer
        else null
      end as quick_rating
    from jsonb_array_elements(candidate.items) entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'igdb_id' ~ '^[1-9][0-9]{0,8}$'
      and entry ->> 'game_slug' ~ '^[a-z0-9-]{1,80}$'
      and entry ->> 'status' in ('WISHLIST', 'BACKLOG', 'PLAYING', 'COMPLETED')
      and entry ->> 'playing' in ('true', 'false')
      and entry ->> 'backlog' in ('true', 'false')
      and entry ->> 'wishlist' in ('true', 'false')
      and entry ? 'quick_rating'
      and (
        jsonb_typeof(entry -> 'quick_rating') = 'null'
        or (
          jsonb_typeof(entry -> 'quick_rating') = 'number'
          and entry ->> 'quick_rating' ~ '^(0|[1-9][0-9]?|100)$'
        )
      )
      and (
        entry ->> 'status' = 'COMPLETED'
        or (entry ->> 'status' = 'PLAYING' and entry ->> 'playing' = 'true')
        or (entry ->> 'status' = 'WISHLIST' and entry ->> 'wishlist' = 'true')
        or (entry ->> 'status' = 'BACKLOG' and entry ->> 'backlog' = 'true')
      )
    order by (entry ->> 'igdb_id')::integer
  )
  insert into public.user_games (
    profile_id,
    igdb_id,
    game_slug,
    status,
    playing,
    backlog,
    wishlist,
    quick_rating
  )
  select
    private.current_profile_id(),
    item.igdb_id,
    item.game_slug,
    item.game_status,
    item.playing,
    item.backlog,
    item.wishlist,
    item.quick_rating
  from valid_items item
  on conflict (profile_id, igdb_id) do nothing;

  get diagnostics inserted_count = row_count;

  update public.backloggd_imports
  set
    status = 'COMPLETED',
    imported_count = inserted_count,
    items = '[]'::jsonb,
    error_code = null,
    committed_at = now(),
    expires_at = now()
  where id = candidate.id;

  return jsonb_build_object(
    'sourceCount', candidate.source_count,
    'validatedCount', valid_count,
    'importedCount', inserted_count,
    'existingCount', existing_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.content_comments_visible(target_type text, target_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case target_type
    when 'list' then exists(select 1 from public.game_lists item where item.id = target_id
      and not public.users_blocked(private.current_profile_id(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    when 'review' then exists(select 1 from public.reviews item where item.id = target_id
      and not public.users_blocked(private.current_profile_id(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    when 'screenshot' then exists(select 1 from public.screenshots item where item.id = target_id
      and item.deleted_at is null
      and not public.users_blocked(private.current_profile_id(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    when 'diary' then exists(select 1 from public.diary_entries item where item.id = target_id
      and not public.users_blocked(private.current_profile_id(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    -- A draft is the owner's alone, so nobody else can reach one to like or
    -- comment on it: `game_award_visible` answers false for them.
    when 'award' then exists(select 1 from public.game_awards item where item.id = target_id
      and not public.users_blocked(private.current_profile_id(), item.profile_id)
      and public.game_award_visible(item.id))
    else false end
$function$;

CREATE OR REPLACE FUNCTION public.create_api_key(key_name text, key_scopes text[] DEFAULT '{}'::text[], key_expires timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, token text, prefix text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  clean_name text := nullif(trim(key_name), '');
  secret text;
  raw_token text;
  held integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if clean_name is null or char_length(clean_name) > 60 then
    raise exception 'a key needs a name of 1 to 60 characters'
      using errcode = '22023';
  end if;
  if key_expires is not null and key_expires <= now() then
    raise exception 'expiry must be in the future' using errcode = '22023';
  end if;

  select count(*) into held
    from public.api_keys
   where profile_id = caller and revoked_at is null;
  if held >= 20 then
    raise exception 'too many active keys' using errcode = '22023';
  end if;

  -- 128 bits from the server's own generator. The caller never influences it,
  -- which is what keeps a guessed token out of reach.
  secret := replace(pg_catalog.gen_random_uuid()::text, '-', '');
  raw_token := 'ulg_live_' || secret;

  return query
  insert into public.api_keys (profile_id, name, prefix, token_hash, scopes, expires_at)
  values (
    caller,
    clean_name,
    substring(secret from 1 for 8),
    pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(raw_token, 'utf8')), 'hex'
    ),
    coalesce(key_scopes, '{}'),
    key_expires
  )
  returning
    public.api_keys.id,
    raw_token,
    public.api_keys.prefix::text,
    public.api_keys.created_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid DEFAULT NULL::uuid)
 RETURNS content_comments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.content_comments;
declare clean_body text;
declare parent_row public.content_comments;
declare thread_depth integer;
declare owner_id uuid;
declare owner_scope text;
declare post_scope text;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if target_type not in ('list', 'review', 'screenshot', 'diary', 'award') then raise exception 'invalid target' using errcode = '22023'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  if not public.content_comments_visible(target_type, target_id) then raise exception 'content unavailable' using errcode = '42501'; end if;
  owner_id := public.content_comments_owner(target_type, target_id);
  if owner_id is null then raise exception 'content not found' using errcode = 'P0002'; end if;
  select content_comment_scope into owner_scope from public.profiles where id = owner_id;
  post_scope := public.content_comments_scope(target_type, target_id);
  if private.current_profile_id() <> owner_id and (owner_scope = 'NOBODY' or post_scope = 'NOBODY' or
    ((owner_scope = 'FOLLOWERS' or post_scope = 'FOLLOWERS') and not exists(
      select 1 from public.follows where follower_id = private.current_profile_id() and following_id = owner_id
    ))) then raise exception 'comments unavailable' using errcode = '42501'; end if;
  if parent_comment is not null then
    select * into parent_row from public.content_comments where id = parent_comment and content_type = target_type and content_id = target_id;
    if parent_row.id is null or parent_row.deleted_at is not null then raise exception 'parent comment not found' using errcode = 'P0002'; end if;
    with recursive chain as (
      select parent_row.id, parent_row.parent_id, 1 as depth
      union all select parent.id, parent.parent_id, chain.depth + 1 from public.content_comments parent join chain on parent.id = chain.parent_id
    ) select max(depth) into thread_depth from chain;
    if coalesce(thread_depth, 1) >= 3 then raise exception 'reply depth limit' using errcode = '22023'; end if;
  end if;
  insert into public.content_comments(content_type, content_id, author_id, parent_id, body)
  values(target_type, target_id, private.current_profile_id(), parent_comment, clean_body) returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_game_list(list_name text, list_description text DEFAULT NULL::text, list_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility", list_ranked boolean DEFAULT false, list_kind text DEFAULT 'COLLECTION'::text)
 RETURNS game_lists
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.game_lists;
  clean_kind text := case when list_kind = 'TIERLIST' then 'TIERLIST' else 'COLLECTION' end;
  seed jsonb := '[
    {"label":"S","color":"#e35d6a"},
    {"label":"A","color":"#f0883e"},
    {"label":"B","color":"#e3b341"},
    {"label":"C","color":"#57ab5a"},
    {"label":"D","color":"#539bf5"}
  ]'::jsonb;
  tier jsonb;
  idx integer := 0;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(list_name)) not between 1 and 100 then raise exception 'invalid name' using errcode = '22023'; end if;
  if char_length(trim(coalesce(list_description, ''))) > 500 then raise exception 'description too long' using errcode = '22023'; end if;
  insert into public.game_lists(profile_id, name, description, visibility, ranked, kind)
  values(
    private.current_profile_id(), trim(list_name), nullif(trim(list_description), ''),
    list_visibility,
    case when clean_kind = 'TIERLIST' then false else coalesce(list_ranked, false) end,
    clean_kind
  )
  returning * into result;
  if clean_kind = 'TIERLIST' then
    for tier in select * from jsonb_array_elements(seed) loop
      insert into public.tierlist_tiers(list_id, label, color, position)
      values(result.id, tier->>'label', tier->>'color', idx);
      idx := idx + 1;
    end loop;
  end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_journey(game_id integer, game_slug text, journey_title text)
 RETURNS journeys
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.journeys;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if game_id <= 0 or char_length(trim(game_slug)) not between 1 and 255 then raise exception 'invalid game' using errcode = '22023'; end if;
  if char_length(trim(coalesce(journey_title, ''))) not between 1 and 80 then raise exception 'invalid title' using errcode = '22023'; end if;
  if (select count(*) from public.journeys where profile_id = private.current_profile_id() and igdb_id = game_id) >= 20 then
    raise exception 'too many journeys' using errcode = '22023';
  end if;
  insert into public.journeys(profile_id, igdb_id, game_slug, title)
  values (private.current_profile_id(), game_id, trim(game_slug), trim(journey_title))
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_profile_comment(target_profile uuid, comment_body text, parent_comment uuid DEFAULT NULL::uuid)
 RETURNS profile_comments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target_scope text;
declare result public.profile_comments;
declare clean_body text;
declare parent_row public.profile_comments;
declare thread_depth integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  if public.users_blocked(private.current_profile_id(), target_profile) then
    raise exception 'interaction unavailable' using errcode = '42501';
  end if;
  select profile_comment_scope into target_scope
  from public.profiles where id = target_profile;
  if target_scope is null then raise exception 'profile not found' using errcode = 'P0002'; end if;
  if private.current_profile_id() <> target_profile and (
    target_scope = 'NOBODY'
    or (target_scope = 'FOLLOWERS' and not exists(
      select 1 from public.follows
      where follower_id = private.current_profile_id() and following_id = target_profile
    ))
  ) then raise exception 'comments unavailable' using errcode = '42501'; end if;

  if parent_comment is not null then
    select * into parent_row from public.profile_comments
    where id = parent_comment and profile_id = target_profile;
    if parent_row.id is null then
      raise exception 'parent comment not found' using errcode = 'P0002';
    end if;
    if parent_row.deleted_at is not null then
      raise exception 'parent comment removed' using errcode = 'P0002';
    end if;
    with recursive ancestors as (
      select id, parent_id, 1 as depth
      from public.profile_comments where id = parent_comment
      union all
      select parent.id, parent.parent_id, ancestors.depth + 1
      from public.profile_comments parent
      join ancestors on parent.id = ancestors.parent_id
      where ancestors.depth < 8
    )
    select max(depth) into thread_depth from ancestors;
    if coalesce(thread_depth, 0) >= 6 then
      raise exception 'thread depth limit' using errcode = '22023';
    end if;
  end if;

  if (select count(*) from public.profile_comments
      where author_id = private.current_profile_id() and created_at > now() - interval '1 minute') >= 5
  then raise exception 'comment rate limit' using errcode = 'P0001'; end if;
  if (select count(*) from public.profile_comments
      where author_id = private.current_profile_id() and created_at > now() - interval '1 day') >= 40
  then raise exception 'daily comment limit' using errcode = 'P0001'; end if;

  insert into public.profile_comments(profile_id, author_id, body, parent_id)
  values(target_profile, private.current_profile_id(), clean_body, parent_comment)
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_review(game_id integer, game_slug text, review_rating integer DEFAULT NULL::integer, review_content text DEFAULT NULL::text, spoilers boolean DEFAULT false, review_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility", review_title text DEFAULT NULL::text, review_rating_mode text DEFAULT 'stars_5'::text, review_recommended boolean DEFAULT NULL::boolean, review_mastered boolean DEFAULT false, review_replay boolean DEFAULT false, review_started_on date DEFAULT NULL::date, review_finished_on date DEFAULT NULL::date, review_platform text DEFAULT NULL::text, review_aspects jsonb DEFAULT '[]'::jsonb, review_journey uuid DEFAULT NULL::uuid)
 RETURNS reviews
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.reviews;
declare aspect jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if game_id <= 0 or char_length(trim(game_slug)) not between 1 and 255 then raise exception 'invalid game' using errcode = '22023'; end if;
  if review_rating is not null and review_rating not between 0 and 100 then raise exception 'invalid rating' using errcode = '22023'; end if;
  if review_rating_mode not in ('stars_5', 'level_5', 'score_10', 'score_100', 'recommend') then raise exception 'invalid rating mode' using errcode = '22023'; end if;
  if review_rating_mode = 'recommend' and review_recommended is null then raise exception 'recommendation required' using errcode = '22023'; end if;
  if review_rating_mode <> 'recommend' and review_rating is null and nullif(trim(coalesce(review_content, '')), '') is null and jsonb_array_length(coalesce(review_aspects, '[]'::jsonb)) = 0 then raise exception 'empty review' using errcode = '22023'; end if;
  if char_length(trim(coalesce(review_content, ''))) > 5000 then raise exception 'review too long' using errcode = '22023'; end if;
  if char_length(trim(coalesce(review_title, ''))) > 80 then raise exception 'title too long' using errcode = '22023'; end if;
  if review_started_on is not null and review_started_on > current_date then raise exception 'invalid start date' using errcode = '22023'; end if;
  if review_finished_on is not null and (review_finished_on > current_date or (review_started_on is not null and review_finished_on < review_started_on)) then raise exception 'invalid finish date' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(review_aspects, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(review_aspects, '[]'::jsonb)) > 8 then raise exception 'invalid aspects' using errcode = '22023'; end if;
  if (select count(*) from jsonb_array_elements(coalesce(review_aspects, '[]'::jsonb)) item where coalesce((item ->> 'custom')::boolean, false)) > 5 then raise exception 'too many custom aspects' using errcode = '22023'; end if;
  for aspect in select value from jsonb_array_elements(coalesce(review_aspects, '[]'::jsonb)) loop
    if jsonb_typeof(aspect) <> 'object'
      or char_length(trim(coalesce(aspect ->> 'label', ''))) not between 1 and 32
      or (aspect ->> 'rating')::integer not between 0 and 100
      or char_length(coalesce(aspect ->> 'note', '')) > 240
    then raise exception 'invalid aspect' using errcode = '22023'; end if;
  end loop;
  if review_journey is not null and not exists(
    select 1 from public.journeys where id = review_journey and profile_id = private.current_profile_id() and igdb_id = game_id
  ) then raise exception 'journey not found' using errcode = 'P0002'; end if;

  insert into public.reviews(
    profile_id, igdb_id, game_slug, rating, content, contains_spoilers, visibility,
    title, rating_mode, recommended, mastered, replay, started_on, finished_on,
    platform, aspect_ratings, journey_id
  ) values (
    private.current_profile_id(), game_id, trim(game_slug), review_rating, nullif(trim(review_content), ''), spoilers, review_visibility,
    nullif(trim(review_title), ''), review_rating_mode, review_recommended, review_mastered, review_replay,
    review_started_on, review_finished_on, nullif(trim(review_platform), ''), coalesce(review_aspects, '[]'::jsonb),
    review_journey
  ) returning * into result;

  insert into public.user_games(profile_id, igdb_id, game_slug, status, quick_rating)
  values(private.current_profile_id(), game_id, trim(game_slug), 'BACKLOG', review_rating)
  on conflict(profile_id, igdb_id) do update set
    quick_rating = excluded.quick_rating, updated_at = now();
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_content_comment(target_comment uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data public.content_comments;
declare owner_id uuid;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select * into row_data from public.content_comments where id = target_comment;
  if row_data.id is null or row_data.deleted_at is not null then return false; end if;
  owner_id := public.content_comments_owner(row_data.content_type, row_data.content_id);
  if private.current_profile_id() <> row_data.author_id and private.current_profile_id() <> owner_id then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.content_comments
  set body = '', deleted_at = now(), updated_at = now()
  where id = target_comment;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_diary_entry(entry_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.diary_entries where id = entry_id and profile_id = private.current_profile_id();
  removed := found; return removed;
end; $function$;

CREATE OR REPLACE FUNCTION public.delete_game_list(target_list uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.game_lists where id = target_list and profile_id = private.current_profile_id();
  removed := found; return removed;
end; $function$;

CREATE OR REPLACE FUNCTION public.delete_journey(target_journey uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.journeys where id = target_journey and profile_id = private.current_profile_id();
  removed := found;
  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_library_entry(entry uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  removed integer;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  -- The journeys pointing at it keep their runs and lose the platform, which
  -- is the honest state: the run happened, the copy is no longer recorded.
  update public.journeys set library_entry_id = null, updated_at = now()
  where library_entry_id = entry and profile_id = private.current_profile_id();

  delete from public.library_entries
  where id = entry and profile_id = private.current_profile_id();
  get diagnostics removed = row_count;
  return removed > 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_profile_comment(target_comment uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  update public.profile_comments
  set body = '', deleted_at = now(), updated_at = now()
  where id = target_comment
    and deleted_at is null
    and (author_id = private.current_profile_id() or profile_id = private.current_profile_id());
  removed := found;

  if removed then
    delete from public.content_likes
    where content_type = 'profile_comment' and content_id = target_comment;
  end if;

  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_review(review_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target_game integer; removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select igdb_id into target_game from public.reviews where id = review_id and profile_id = private.current_profile_id();
  delete from public.reviews where id = review_id and profile_id = private.current_profile_id();
  removed := found;
  if removed then
    update public.user_games set quick_rating = null, updated_at = now()
    where profile_id = private.current_profile_id() and igdb_id = target_game;
  end if;
  return removed;
end; $function$;

CREATE OR REPLACE FUNCTION public.diary_entry_visible(target_entry uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1 from public.diary_entries entry
    where entry.id = target_entry
      and entry.open_since is null
      and not public.users_blocked(private.current_profile_id(), entry.profile_id)
      and (
        entry.visibility = 'PUBLIC'
        or entry.profile_id = private.current_profile_id()
        or (entry.visibility = 'FOLLOWERS' and exists(
          select 1 from public.follows
          where follower_id = private.current_profile_id() and following_id = entry.profile_id
        ))
      )
  )
$function$;

CREATE OR REPLACE FUNCTION public.disconnect_steam()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles
     set steam_id = null,
         steam_username = null
   where id = private.current_profile_id();
end;
$function$;

CREATE OR REPLACE FUNCTION public.disconnect_twitch()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles
     set twitch_username = null,
         twitch_user_id = null
   where id = private.current_profile_id();
end;
$function$;

CREATE OR REPLACE FUNCTION public.erase_account_data(category text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  removed bigint := 0;
  step bigint := 0;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if category in ('library', 'everything') then
    delete from public.user_games where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('reviews', 'everything') then
    delete from public.reviews where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('sessions', 'everything') then
    delete from public.diary_entries where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('journeys', 'everything') then
    -- Sessions survive their journey on a targeted clear; under 'everything'
    -- they are already gone by the time this runs.
    update public.diary_entries set journey_id = null
     where profile_id = caller and journey_id is not null;
    delete from public.journeys where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('lists', 'everything') then
    delete from public.game_lists where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('screenshots', 'everything') then
    delete from public.screenshots where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('comments', 'everything') then
    delete from public.content_comments where author_id = caller;
    get diagnostics step = row_count; removed := removed + step;
    delete from public.profile_comments where author_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;
  if category in ('views', 'everything') then
    delete from public.content_views where viewer_id = caller;
    get diagnostics step = row_count; removed := removed + step;
  end if;

  if category not in ('library','reviews','sessions','journeys','lists','screenshots','comments','views','everything') then
    raise exception 'unknown category: %', category using errcode = '22023';
  end if;

  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.export_account_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb)
        from public.game_lists l where l.profile_id = private.current_profile_id()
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
    'follows', (
      select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb)
        from public.follows f where f.follower_id = private.current_profile_id()
    ),
    'minerals', (
      select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
        from public.mineral_grants m where m.profile_id = private.current_profile_id()
    ),
    'recently_viewed', (
      select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb)
        from public.content_views v where v.viewer_id = private.current_profile_id()
    )
  )
  where private.current_profile_id() is not null
$function$;

CREATE OR REPLACE FUNCTION public.folder_has_visible_list(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.list_folder_items item
      join public.game_lists l on l.id = item.list_id
     where item.folder_id = target
       and not public.viewer_blocked_with(l.profile_id)
       and (
         l.visibility = 'PUBLIC'
         or l.profile_id = private.current_profile_id()
         or (
           l.visibility = 'FOLLOWERS'
           and exists (
             select 1 from public.follows
              where follower_id = private.current_profile_id() and following_id = l.profile_id
           )
         )
       )
  );
$function$;

CREATE OR REPLACE FUNCTION public.game_award_visible(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select coalesce(private.current_profile_id()=a.profile_id,false) or (
    a.status='PUBLISHED' and public.profile_visible(a.profile_id)
    and not exists(select 1 from public.profile_moderation_state state
      where state.profile_id=a.profile_id and (state.banned_until is null or state.banned_until>now()))
    and (a.visibility='PUBLIC' or (a.visibility='FOLLOWERS' and exists (
      select 1 from public.follows where follower_id=private.current_profile_id() and following_id=a.profile_id
    )))
  ) from public.game_awards a where a.id=target),false)
$function$;

CREATE OR REPLACE FUNCTION public.get_content_comments(target_type text, target_id uuid)
 RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select comment.id, comment.public_id, comment.parent_id, comment.author_id,
    comment.body::text, comment.deleted_at, comment.created_at, comment.updated_at,
    author.username::text, author.display_name::text, author.avatar_url::text,
    author.verified, count(likes.profile_id)::bigint,
    coalesce(bool_or(likes.profile_id = private.current_profile_id()), false)
  from public.content_comments comment
  join public.profiles author on author.id = comment.author_id
  left join public.content_likes likes
    on likes.content_type = 'content_comment' and likes.content_id = comment.id
  where comment.content_type = target_type and comment.content_id = target_id
    and public.content_comments_visible(target_type, target_id)
  group by comment.id, author.username, author.display_name, author.avatar_url,
    author.verified
  order by comment.created_at
$function$;

CREATE OR REPLACE FUNCTION public.get_content_likes(target_type text, target_ids uuid[])
 RETURNS TABLE(content_id uuid, like_count bigint, liked_by_viewer boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select ids.id, count(likes.profile_id)::bigint,
    coalesce(bool_or(likes.profile_id = private.current_profile_id()), false)
  from unnest(target_ids) as ids(id)
  left join public.content_likes likes
    on likes.content_type = target_type and likes.content_id = ids.id
  group by ids.id
$function$;

CREATE OR REPLACE FUNCTION public.get_profile_block_state(target_profile uuid)
 RETURNS TABLE(viewer_blocked boolean, blocked_by_target boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    exists(select 1 from public.blocks where blocker_id = private.current_profile_id() and blocked_id = target_profile),
    exists(select 1 from public.blocks where blocker_id = target_profile and blocked_id = private.current_profile_id())
$function$;

CREATE OR REPLACE FUNCTION public.is_recent_mutual_follow(target_profile uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    private.current_profile_id() is not null
    and target_profile is not null
    and exists(
      select 1 from public.follows outgoing
      where outgoing.follower_id = private.current_profile_id()
        and outgoing.following_id = target_profile
        and outgoing.created_at >= now() - interval '7 days'
    )
    and exists(
      select 1 from public.follows reciprocal
      where reciprocal.follower_id = target_profile
        and reciprocal.following_id = private.current_profile_id()
    )
$function$;

CREATE OR REPLACE FUNCTION public.journey_overview(owner uuid, game_id integer DEFAULT NULL::integer, page_limit integer DEFAULT 24, page_offset integer DEFAULT 0, target uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, public_id text, igdb_id integer, game_slug character varying, title character varying, status text, started_on date, finished_on date, replay boolean, mastered boolean, difficulty character varying, progress character varying, created_at timestamp with time zone, updated_at timestamp with time zone, minutes bigint, sessions bigint, last_played date, review_public_id text, review_rating integer, copy_id uuid, copy_platform_id integer, copy_platform_name character varying, copy_storefront text, copy_ownership text, copy_medium text, copy_edition character varying)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    j.id, j.public_id, j.igdb_id, j.game_slug, j.title, j.status,
    j.started_on, j.finished_on, j.replay, j.mastered, j.difficulty,
    j.progress, j.created_at, j.updated_at,
    coalesce(sum(e.minutes), 0)::bigint,
    count(e.id)::bigint,
    max(e.played_on),
    max(r.public_id), max(r.rating),
    c.id, c.platform_id, c.platform_name, c.storefront, c.ownership,
    c.medium, c.edition
  from public.journeys j
  left join public.diary_entries e
    on e.journey_id = j.id
   and e.open_since is null
   and (
     e.visibility = 'PUBLIC'
     or e.profile_id = private.current_profile_id()
     or (e.visibility = 'FOLLOWERS' and exists(
       select 1 from public.follows
       where follower_id = private.current_profile_id() and following_id = e.profile_id
     ))
   )
  left join public.reviews r
    on r.journey_id = j.id
   and (
     r.visibility = 'PUBLIC'
     or r.profile_id = private.current_profile_id()
     or (r.visibility = 'FOLLOWERS' and exists(
       select 1 from public.follows
       where follower_id = private.current_profile_id() and following_id = r.profile_id
     ))
   )
  -- The copy is only ever shown to somebody who could read it directly.
  left join public.library_entries c
    on c.id = j.library_entry_id
   and (
     c.profile_id = private.current_profile_id()
     or exists(
       select 1 from public.profiles p
       where p.id = c.profile_id
         and (
           p.library_visibility = 'PUBLIC'
           or (p.library_visibility = 'FOLLOWERS' and exists(
             select 1 from public.follows f
             where f.following_id = p.id and f.follower_id = private.current_profile_id()
           ))
         )
     )
   )
  where j.profile_id = owner
    and not public.viewer_blocked_with(j.profile_id)
    and (game_id is null or j.igdb_id = game_id)
    and (target is null or j.id = target)
    -- The same rule `journeys_read` holds: a run is as visible as what is
    -- inside it, and always visible to its author.
    and (
      j.profile_id = private.current_profile_id()
      or exists(
        select 1 from public.diary_entries visible
        where visible.journey_id = j.id
          and visible.open_since is null
          and (
            visible.visibility = 'PUBLIC'
            or (visible.visibility = 'FOLLOWERS' and exists(
              select 1 from public.follows
              where follower_id = private.current_profile_id() and following_id = j.profile_id
            ))
          )
      )
    )
  group by j.id, c.id
  order by max(e.played_on) desc nulls last, j.created_at desc
  limit greatest(1, least(coalesce(page_limit, 24), 100))
  offset greatest(0, coalesce(page_offset, 0))
$function$;

CREATE OR REPLACE FUNCTION public.last_stop(run uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(event.body, event.marker)
  from public.diary_entry_events event
  join public.diary_entries entry on entry.id = event.entry_id
  where entry.journey_id = run
    and entry.profile_id = private.current_profile_id()
    and entry.open_since is null
    and event.kind in ('STOP', 'PROGRESS')
  order by event.at desc, event.created_at desc
  limit 1
$function$;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update public.notifications
  set read_at = now()
  where recipient_id = private.current_profile_id() and read_at is null
$function$;

CREATE OR REPLACE FUNCTION public.mark_diary_sensitive(entry uuid, value boolean, detected boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  update public.diary_entries
     set sensitive = value,
         -- Never unset. Turning the flag off after an automatic mark leaves
         -- the record standing, which is what makes an override reviewable.
         sensitive_detected = sensitive_detected or detected
   where id = entry
     and profile_id = private.current_profile_id();

  if not found then
    raise exception 'entry not found' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_content_comment(target_comment uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  comment_row public.content_comments;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  select * into comment_row
  from public.content_comments
  where id = target_comment
  for update;
  if comment_row.id is null then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(comment_row.author_id);
  if comment_row.deleted_at is not null then return false; end if;

  -- The body check constraint on this table insists a deleted row is empty, so
  -- the two have to move together.
  update public.content_comments
  set body = '', deleted_at = now(), updated_at = now()
  where id = target_comment;
  delete from public.content_likes
  where content_type = 'content_comment' and content_id = target_comment;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_type = 'CONTENT_COMMENT'
      and content_id = target_comment;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(),
    comment_row.author_id,
    target_report,
    'COMMENT_REMOVED',
    clean_reason,
    jsonb_build_object(
      'comment_id', target_comment,
      'content_type', comment_row.content_type,
      'content_id', comment_row.content_id
    )
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    comment_row.author_id,
    private.current_profile_id(),
    'moderation_comment_removed',
    target_comment,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_post(post_kind text, target_post uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  author uuid;
  game integer;
  clean_reason text := nullif(trim(reason), '');
  notice text;
  logged text;
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if post_kind not in ('REVIEW', 'DIARY', 'LIST') then
    raise exception 'invalid content kind' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  if post_kind = 'REVIEW' then
    select profile_id, igdb_id into author, game
    from public.reviews where id = target_post for update;
    notice := 'moderation_review_removed';
    logged := 'REVIEW_REMOVED';
  elsif post_kind = 'DIARY' then
    select profile_id into author
    from public.diary_entries where id = target_post for update;
    notice := 'moderation_entry_removed';
    logged := 'ENTRY_REMOVED';
  else
    select profile_id into author
    from public.game_lists where id = target_post for update;
    notice := 'moderation_list_removed';
    logged := 'LIST_REMOVED';
  end if;

  if author is null then
    raise exception 'content not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(author);

  if post_kind = 'REVIEW' then
    delete from public.reviews where id = target_post;
    -- The score the review put on the library card goes with it, the way it
    -- does when the author deletes their own.
    update public.user_games set quick_rating = null, updated_at = now()
    where profile_id = author and igdb_id = game;
  elsif post_kind = 'DIARY' then
    delete from public.diary_entries where id = target_post;
  else
    delete from public.game_lists where id = target_post;
  end if;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report and content_id = target_post;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), author, target_report, logged, clean_reason,
    jsonb_build_object('content_id', target_post, 'kind', post_kind)
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    author, private.current_profile_id(), notice, target_post,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_profile(target_profile uuid, moderation_action text, reason text DEFAULT NULL::text, duration_days integer DEFAULT NULL::integer)
 RETURNS TABLE(verified boolean, banned boolean, banned_until timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_role public."AccountRole";
  clean_reason text := nullif(trim(reason), '');
  ban_until timestamptz;
  action_id uuid;
begin
  perform private.assert_moderation_target(target_profile);
  actor_role := private.moderation_actor_role();

  if moderation_action in ('WARN', 'BAN', 'UNBAN') and clean_reason is null then
    raise exception 'moderation reason required' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  if moderation_action = 'WARN' then
    insert into public.profile_infractions(
      profile_id, reason, details, expires_at
    ) values (target_profile, 'Aviso', left(clean_reason, 1000), null);

    insert into public.moderation_actions(
      moderator_id, target_profile_id, action, reason
    ) values (private.current_profile_id(), target_profile, 'USER_WARNED', clean_reason)
    returning id into action_id;

    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      target_profile, private.current_profile_id(), 'moderation_warning', action_id, clean_reason
    );
  elsif moderation_action = 'BAN' then
    if duration_days is null and actor_role <> 'ADMIN' then
      raise exception 'permanent bans require admin' using errcode = '42501';
    end if;
    if duration_days is not null and (
      duration_days < 1
      or duration_days > case when actor_role = 'ADMIN' then 365 else 30 end
    ) then
      raise exception 'invalid ban duration' using errcode = '22023';
    end if;
    ban_until := case
      when duration_days is null then null
      else now() + make_interval(days => duration_days)
    end;

    insert into public.profile_moderation_state(
      profile_id, banned_at, banned_until, reason, moderated_by, updated_at
    ) values (
      target_profile, now(), ban_until, clean_reason, private.current_profile_id(), now()
    )
    on conflict (profile_id) do update set
      banned_at = excluded.banned_at,
      banned_until = excluded.banned_until,
      reason = excluded.reason,
      moderated_by = excluded.moderated_by,
      updated_at = excluded.updated_at;

    -- Suspension preserves the social graph. Mutation guards still enforce the ban.
    insert into public.profile_infractions(
      profile_id, reason, details, expires_at
    ) values (
      target_profile,
      case when ban_until is null then 'Banimento permanente' else 'Suspensão' end,
      clean_reason,
      ban_until
    );

    insert into public.moderation_actions(
      moderator_id, target_profile_id, action, reason, metadata
    ) values (
      private.current_profile_id(),
      target_profile,
      'USER_BANNED',
      clean_reason,
      jsonb_build_object('duration_days', duration_days, 'banned_until', ban_until)
    )
    returning id into action_id;

    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      target_profile, private.current_profile_id(), 'moderation_suspended', action_id, clean_reason
    );
  elsif moderation_action = 'UNBAN' then
    delete from public.profile_moderation_state
    where profile_id = target_profile;
    insert into public.moderation_actions(
      moderator_id, target_profile_id, action, reason
    ) values (
      private.current_profile_id(), target_profile, 'USER_UNBANNED', clean_reason
    )
    returning id into action_id;

    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      target_profile, private.current_profile_id(), 'moderation_reinstated', action_id, clean_reason
    );
  elsif moderation_action = 'VERIFY' then
    update public.profiles
    set
      verified = true,
      verified_at = now(),
      verified_by = private.current_profile_id(),
      updated_at = now()
    where id = target_profile;
    insert into public.moderation_actions(
      moderator_id, target_profile_id, action, reason
    ) values (
      private.current_profile_id(), target_profile, 'USER_VERIFIED', clean_reason
    );
  elsif moderation_action = 'UNVERIFY' then
    update public.profiles
    set
      verified = false,
      verified_at = null,
      verified_by = null,
      updated_at = now()
    where id = target_profile;
    insert into public.moderation_actions(
      moderator_id, target_profile_id, action, reason
    ) values (
      private.current_profile_id(), target_profile, 'USER_UNVERIFIED', clean_reason
    );
  else
    raise exception 'invalid moderation action' using errcode = '22023';
  end if;

  return query
  select
    profile.verified,
    state.profile_id is not null
      and (state.banned_until is null or state.banned_until > now()),
    state.banned_until
  from public.profiles profile
  left join public.profile_moderation_state state
    on state.profile_id = profile.id
  where profile.id = target_profile;
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_profile_comment(target_comment uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  comment_row public.profile_comments;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  select * into comment_row
  from public.profile_comments
  where id = target_comment
  for update;
  if comment_row.id is null then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(comment_row.author_id);
  if comment_row.deleted_at is not null then return false; end if;

  update public.profile_comments
  set body = '', deleted_at = now(), updated_at = now()
  where id = target_comment;
  delete from public.content_likes
  where content_type = 'profile_comment' and content_id = target_comment;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_type = 'PROFILE_COMMENT'
      and content_id = target_comment;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(),
    comment_row.author_id,
    target_report,
    'COMMENT_REMOVED',
    clean_reason,
    jsonb_build_object(
      'comment_id', target_comment,
      'profile_id', comment_row.profile_id
    )
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    comment_row.author_id,
    private.current_profile_id(),
    'moderation_comment_removed',
    target_comment,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_report(target_report uuid, next_status text, note text DEFAULT NULL::text)
 RETURNS reports
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.reports;
  action_name text;
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if next_status not in ('REVIEWING', 'RESOLVED', 'DISMISSED') then
    raise exception 'invalid report status' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(note, ''))) > 1000 then
    raise exception 'moderator note too long' using errcode = '22023';
  end if;

  update public.reports
  set
    status = next_status::public."ReportStatus",
    reviewed_by = private.current_profile_id(),
    moderator_note = nullif(trim(note), ''),
    reviewed_at = case
      when next_status in ('RESOLVED', 'DISMISSED') then now()
      else null
    end,
    updated_at = now()
  where id = target_report
  returning * into result;

  if result.id is null then
    raise exception 'report not found' using errcode = 'P0002';
  end if;

  action_name := case next_status
    when 'REVIEWING' then 'REPORT_REVIEWING'
    when 'RESOLVED' then 'REPORT_RESOLVED'
    else 'REPORT_DISMISSED'
  end;
  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason
  ) values (
    private.current_profile_id(), result.target_profile_id, result.id, action_name, nullif(trim(note), '')
  );
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_screenshot(target_screenshot uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  shot public.screenshots;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  select * into shot
  from public.screenshots
  where id = target_screenshot
  for update;
  if shot.id is null then
    raise exception 'screenshot not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(shot.profile_id);
  if shot.deleted_at is not null then return false; end if;

  update public.screenshots
  set description = null, deleted_at = now(), updated_at = now()
  where id = target_screenshot;
  delete from public.content_likes
  where content_type = 'screenshot' and content_id = target_screenshot;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_type = 'SCREENSHOT'
      and content_id = target_screenshot;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(),
    shot.profile_id,
    target_report,
    'SCREENSHOT_REMOVED',
    clean_reason,
    jsonb_build_object(
      'screenshot_id', target_screenshot,
      'igdb_id', shot.igdb_id
    )
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    shot.profile_id,
    private.current_profile_id(),
    'moderation_screenshot_removed',
    target_screenshot,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.move_list_item(target_list uuid, item_id uuid, direction text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare current_position integer;
declare neighbor_id uuid;
declare neighbor_position integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if direction not in ('up', 'down', 'top') then raise exception 'invalid direction' using errcode = '22023'; end if;
  if not exists(select 1 from public.game_lists where id = target_list and profile_id = private.current_profile_id()) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  select item.position into current_position from public.game_list_items item
  where item.id = item_id and item.list_id = target_list;
  if current_position is null then raise exception 'item not found' using errcode = 'P0002'; end if;

  if direction = 'top' then
    if current_position = 0 then return false; end if;
    update public.game_list_items set position = -1 where id = item_id;
    with ordered as (
      select id, row_number() over(order by position, created_at) - 1 as new_position
      from public.game_list_items where list_id = target_list
    )
    update public.game_list_items item set position = ordered.new_position
    from ordered where item.id = ordered.id and item.position <> ordered.new_position;
    return true;
  end if;

  if direction = 'up' then
    select item.id, item.position into neighbor_id, neighbor_position from public.game_list_items item
    where item.list_id = target_list and item.position < current_position
    order by item.position desc limit 1;
  else
    select item.id, item.position into neighbor_id, neighbor_position from public.game_list_items item
    where item.list_id = target_list and item.position > current_position
    order by item.position asc limit 1;
  end if;
  if neighbor_id is null then return false; end if;

  update public.game_list_items set position = neighbor_position where id = item_id;
  update public.game_list_items set position = current_position where id = neighbor_id;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.open_play_session(game_id integer, game_slug text, journey uuid DEFAULT NULL::uuid, session_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility")
 RETURNS diary_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.diary_entries;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 or game_slug is null
     or char_length(trim(game_slug)) not between 1 and 255 then
    raise exception 'invalid game' using errcode = '22023';
  end if;
  if exists(
    select 1 from public.diary_entries
    where profile_id = private.current_profile_id() and open_since is not null
  ) then
    -- Named rather than left to the unique index, so the interface can offer
    -- the one that is open instead of reporting a constraint.
    raise exception 'a session is already open' using errcode = '55006';
  end if;
  if journey is not null and not exists(
    select 1 from public.journeys
    where id = journey and profile_id = private.current_profile_id()
  ) then
    raise exception 'journey not found' using errcode = '42501';
  end if;

  insert into public.diary_entries
    (profile_id, igdb_id, game_slug, played_on, visibility, journey_id, open_since)
  values
    (private.current_profile_id(), game_id, trim(game_slug), current_date, session_visibility,
     journey, now())
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.own_account_role()
 RETURNS "AccountRole"
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select role from public.profiles where id = private.current_profile_id()
$function$;

CREATE OR REPLACE FUNCTION public.own_age_profile()
 RETURNS TABLE(birth_date date, age_assured_at timestamp with time zone, age_assurance_method text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.birth_date, p.age_assured_at, p.age_assurance_method::text
  from public.profiles p
  where p.id = private.current_profile_id()
$function$;

CREATE OR REPLACE FUNCTION public.own_library_entries(game_id integer DEFAULT NULL::integer)
 RETURNS SETOF library_entries
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select * from public.library_entries
  where profile_id = private.current_profile_id()
    and (game_id is null or igdb_id = game_id)
  order by created_at
$function$;

CREATE OR REPLACE FUNCTION public.own_play_events()
 RETURNS SETOF diary_entry_events
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select event.* from public.diary_entry_events event
  join public.diary_entries entry on entry.id = event.entry_id
  where entry.profile_id = private.current_profile_id() and entry.open_since is not null
  order by event.at, event.created_at
$function$;

CREATE OR REPLACE FUNCTION public.own_play_session()
 RETURNS SETOF diary_entries
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select * from public.diary_entries
  where profile_id = private.current_profile_id() and open_since is not null
  limit 1
$function$;

CREATE OR REPLACE FUNCTION public.place_list_item(target_list uuid, item_id uuid, new_position integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare item_count integer;
declare target_index numeric;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists(select 1 from public.game_lists where id = target_list and profile_id = private.current_profile_id()) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  if not exists(select 1 from public.game_list_items where id = item_id and list_id = target_list) then
    raise exception 'item not found' using errcode = 'P0002';
  end if;

  select count(*) into item_count from public.game_list_items where list_id = target_list;
  target_index := greatest(0, least(new_position, item_count - 1)) - 0.5;

  with others as (
    select item.id, (row_number() over (order by item.position, item.created_at) - 1)::numeric as sort_key
    from public.game_list_items item
    where item.list_id = target_list and item.id <> item_id
  ),
  keyed as (
    select id, sort_key from others
    union all
    select item_id, target_index
  ),
  ranked as (
    select id, row_number() over (order by sort_key) - 1 as final_position from keyed
  )
  update public.game_list_items item set position = ranked.final_position
  from ranked
  where item.id = ranked.id and item.position <> ranked.final_position;

  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.profile_visible(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when target = private.current_profile_id() then true
    when public.users_blocked(private.current_profile_id(), target) then false
    else coalesce(
      (
        select profile.profile_visibility = 'EVERYONE'
          or exists(
            select 1 from public.follows
            where follower_id = private.current_profile_id() and following_id = target
          )
        from public.profiles profile
        where profile.id = target
      ),
      false
    )
  end
$function$;

CREATE OR REPLACE FUNCTION public.record_content_view(p_type text, p_game_igdb_id integer DEFAULT NULL::integer, p_game_slug text DEFAULT NULL::text, p_profile_id uuid DEFAULT NULL::uuid, p_list_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_viewer uuid := (select private.current_profile_id());
begin
  if v_viewer is null then
    return;
  end if;

  if p_type = 'game' then
    if p_game_igdb_id is null then
      return;
    end if;
    insert into public.content_views (viewer_id, content_type, game_igdb_id, game_slug)
    values (v_viewer, 'game', p_game_igdb_id, p_game_slug)
    on conflict (viewer_id, game_igdb_id) where content_type = 'game'
    do update set viewed_at = now(), game_slug = excluded.game_slug;

  elsif p_type = 'profile' then
    -- Looking at your own profile is not history.
    if p_profile_id is null or p_profile_id = v_viewer then
      return;
    end if;
    insert into public.content_views (viewer_id, content_type, target_profile_id)
    values (v_viewer, 'profile', p_profile_id)
    on conflict (viewer_id, target_profile_id) where content_type = 'profile'
    do update set viewed_at = now();

  elsif p_type = 'list' then
    if p_list_id is null then
      return;
    end if;
    insert into public.content_views (viewer_id, content_type, list_id)
    values (v_viewer, 'list', p_list_id)
    on conflict (viewer_id, list_id) where content_type = 'list'
    do update set viewed_at = now();
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remember_profile_image(image_kind text, url text, remote text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare resolved public."ProfileImageKind";
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if image_kind not in ('AVATAR', 'BANNER') then
    raise exception 'invalid image kind' using errcode = '22023';
  end if;
  if url is null or btrim(url) = '' then return; end if;
  resolved := image_kind::public."ProfileImageKind";

  insert into public.profile_image_history (profile_id, kind, image_url, remote_id)
  values (private.current_profile_id(), resolved, btrim(url), remote)
  -- Re-selecting an old picture moves it back to the front rather than being
  -- refused, so the list stays ordered by "when I last used this".
  on conflict (profile_id, kind, image_url)
    do update set created_at = clock_timestamp();

  delete from public.profile_image_history
   where id in (
     select id from public.profile_image_history
      where profile_id = private.current_profile_id() and kind = resolved
      order by created_at desc
      offset public.profile_image_history_limit()
   );
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_game_from_library(game_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 then
    raise exception 'invalid game' using errcode = '22023';
  end if;

  delete from public.user_games
  where profile_id = private.current_profile_id() and igdb_id = game_id;

  removed := found;
  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_game_from_list(target_list uuid, game_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists(select 1 from public.game_lists where id = target_list and profile_id = private.current_profile_id()) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  delete from public.game_list_items where list_id = target_list and igdb_id = game_id;
  removed := found;
  with ordered as (select id, row_number() over(order by position, created_at) - 1 as new_position from public.game_list_items where list_id = target_list)
  update public.game_list_items item set position = ordered.new_position from ordered where item.id = ordered.id;
  return removed;
end; $function$;

CREATE OR REPLACE FUNCTION public.rename_journey(target_journey uuid, journey_title text)
 RETURNS journeys
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.journeys;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(coalesce(journey_title, ''))) not between 1 and 80 then raise exception 'invalid title' using errcode = '22023'; end if;
  update public.journeys set title = trim(journey_title), updated_at = now()
  where id = target_journey and profile_id = private.current_profile_id() returning * into result;
  if result.id is null then raise exception 'journey not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reorder_diary_entry_images(target_entry uuid, image_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare updated integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if image_ids is null or array_length(image_ids, 1) is null or array_length(image_ids, 1) > 12 then
    raise exception 'invalid order' using errcode = '22023';
  end if;
  if not exists(
    select 1 from public.diary_entries entry
    where entry.id = target_entry and entry.profile_id = private.current_profile_id()
  ) then raise exception 'entry not found' using errcode = 'P0002'; end if;

  with ordered as (
    select ranked.image_id, (ranked.rank_index - 1)::smallint as next_position
    from unnest(image_ids) with ordinality as ranked(image_id, rank_index)
  ),
  applied as (
    update public.diary_entry_images image
    set position = ordered.next_position
    from ordered
    where image.id = ordered.image_id
      and image.entry_id = target_entry
      and image.profile_id = private.current_profile_id()
    returning 1
  )
  select count(*) into updated from applied;
  return updated;
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_follow(target_profile uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target_private boolean;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if private.current_profile_id() = target_profile then
    raise exception 'cannot follow yourself' using errcode = '22023';
  end if;
  if public.users_blocked(private.current_profile_id(), target_profile) then
    raise exception 'interaction unavailable' using errcode = '42501';
  end if;

  select is_private into target_private
  from public.profiles where id = target_profile;
  if target_private is null then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  if exists(
    select 1 from public.follows
    where follower_id = private.current_profile_id() and following_id = target_profile
  ) then
    return 'following';
  end if;

  if not target_private then
    insert into public.follows(follower_id, following_id)
    values (private.current_profile_id(), target_profile)
    on conflict do nothing;
    return 'following';
  end if;

  insert into public.follow_requests(requester_id, target_id)
  values (private.current_profile_id(), target_profile)
  on conflict do nothing;
  return 'requested';
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_follow_request(requester uuid, approve boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not exists(
    select 1 from public.follow_requests
    where requester_id = requester and target_id = private.current_profile_id()
  ) then
    return false;
  end if;

  delete from public.follow_requests
  where requester_id = requester and target_id = private.current_profile_id();

  if approve then
    insert into public.follows(follower_id, following_id)
    values (requester, private.current_profile_id())
    on conflict do nothing;
  end if;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_api_key(key_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.api_keys
     set revoked_at = now()
   where id = key_id and profile_id = caller and revoked_at is null;
  return found;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_diary_entry(game_id integer, game_slug text, entry_date date, entry_minutes integer DEFAULT NULL::integer, entry_note text DEFAULT NULL::text, spoilers boolean DEFAULT false, entry_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility", entry_end date DEFAULT NULL::date, entry_marks_start boolean DEFAULT false, entry_marks_finish boolean DEFAULT false, entry_journey uuid DEFAULT NULL::uuid, entry_time time without time zone DEFAULT NULL::time without time zone)
 RETURNS diary_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.diary_entries;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if game_id <= 0 or char_length(trim(game_slug)) not between 1 and 255 then raise exception 'invalid game' using errcode = '22023'; end if;
  if entry_date is null or entry_date > current_date then raise exception 'invalid date' using errcode = '22023'; end if;
  if entry_end is not null and (entry_end > current_date or entry_end < entry_date) then raise exception 'invalid end date' using errcode = '22023'; end if;
  if entry_minutes is not null and entry_minutes not between 0 and 100000 then raise exception 'invalid minutes' using errcode = '22023'; end if;
  if char_length(trim(coalesce(entry_note, ''))) > 1000 then raise exception 'note too long' using errcode = '22023'; end if;
  -- A day holds many entries now, so the only ceiling is a sanity limit that
  -- keeps one game-day from being used as unbounded storage.
  if (
    select count(*) from public.diary_entries entry
    where entry.profile_id = private.current_profile_id() and entry.igdb_id = game_id
      and entry.played_on = entry_date
  ) >= 24 then raise exception 'too many entries for that day' using errcode = '22023'; end if;
  if entry_journey is not null and not exists(
    select 1 from public.journeys where id = entry_journey and profile_id = private.current_profile_id() and igdb_id = game_id
  ) then raise exception 'journey not found' using errcode = 'P0002'; end if;
  insert into public.diary_entries(profile_id, igdb_id, game_slug, played_on, ended_on, started_at, minutes, note, contains_spoilers, visibility, marks_start, marks_finish, journey_id)
  values(private.current_profile_id(), game_id, trim(game_slug), entry_date, nullif(entry_end, entry_date), entry_time, entry_minutes, nullif(trim(entry_note), ''), spoilers, entry_visibility, entry_marks_start, entry_marks_finish, entry_journey)
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_library_entry(game_id integer, game_slug text, entry uuid DEFAULT NULL::uuid, platform integer DEFAULT NULL::integer, platform_label text DEFAULT NULL::text, entry_storefront text DEFAULT NULL::text, entry_ownership text DEFAULT NULL::text, entry_medium text DEFAULT NULL::text, entry_edition text DEFAULT NULL::text, entry_region text DEFAULT NULL::text, entry_note text DEFAULT NULL::text, acquired date DEFAULT NULL::date)
 RETURNS library_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.library_entries;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 or game_slug is null
     or char_length(trim(game_slug)) not between 1 and 255 then
    raise exception 'invalid game' using errcode = '22023';
  end if;

  if entry is null then
    insert into public.library_entries (
      profile_id, igdb_id, game_slug, platform_id, platform_name, storefront,
      ownership, medium, edition, region, note, acquired_on
    ) values (
      private.current_profile_id(), game_id, trim(game_slug), platform,
      nullif(trim(coalesce(platform_label, '')), ''),
      entry_storefront, entry_ownership, entry_medium,
      nullif(trim(coalesce(entry_edition, '')), ''),
      nullif(trim(coalesce(entry_region, '')), ''),
      nullif(trim(coalesce(entry_note, '')), ''),
      acquired
    )
    returning * into result;
    return result;
  end if;

  update public.library_entries set
    platform_id = platform,
    platform_name = nullif(trim(coalesce(platform_label, '')), ''),
    storefront = entry_storefront,
    ownership = entry_ownership,
    medium = entry_medium,
    edition = nullif(trim(coalesce(entry_edition, '')), ''),
    region = nullif(trim(coalesce(entry_region, '')), ''),
    note = nullif(trim(coalesce(entry_note, '')), ''),
    acquired_on = acquired,
    updated_at = now()
  where id = entry and profile_id = private.current_profile_id()
  returning * into result;
  if result.id is null then
    raise exception 'copy not found' using errcode = '42501';
  end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner uuid;
  list_kind text;
  tier jsonb;
  item jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select profile_id, kind into owner, list_kind
  from public.game_lists where id = target_list;
  if owner is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  if owner <> private.current_profile_id() then raise exception 'not the owner' using errcode = '42501'; end if;
  if list_kind <> 'TIERLIST' then raise exception 'not a tierlist' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(tiers, '[]'::jsonb)) > 26 then
    raise exception 'too many tiers' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(items, '[]'::jsonb)) > 1000 then
    raise exception 'too many items' using errcode = '22023';
  end if;

  delete from public.tierlist_items where list_id = target_list;
  delete from public.tierlist_tiers where list_id = target_list;

  for tier in select * from jsonb_array_elements(coalesce(tiers, '[]'::jsonb)) loop
    insert into public.tierlist_tiers(id, list_id, label, color, position)
    values(
      (tier->>'id')::uuid,
      target_list,
      left(coalesce(nullif(trim(tier->>'label'), ''), '?'), 30),
      case when tier->>'color' ~ '^#[0-9a-fA-F]{6}$' then tier->>'color' else '#8b949e' end,
      coalesce((tier->>'position')::integer, 0)
    );
  end loop;

  for item in select * from jsonb_array_elements(coalesce(items, '[]'::jsonb)) loop
    -- Skips a game that has left the library, or whose tier was not in the set.
    insert into public.tierlist_items(list_id, tier_id, igdb_id, game_slug, position)
    select
      target_list,
      (item->>'tier_id')::uuid,
      (item->>'igdb_id')::integer,
      item->>'game_slug',
      coalesce((item->>'position')::integer, 0)
    where exists (
      select 1 from public.tierlist_tiers t
      where t.id = (item->>'tier_id')::uuid and t.list_id = target_list
    )
    and exists (
      select 1 from public.user_games g
      where g.profile_id = private.current_profile_id()
        and g.igdb_id = (item->>'igdb_id')::integer
    )
    on conflict (list_id, igdb_id) do nothing;
  end loop;

  update public.game_lists set updated_at = now() where id = target_list;
end;
$function$;

CREATE OR REPLACE FUNCTION public.send_minerals(recipient uuid, items jsonb, note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  transfer uuid;
  entry record;
  available bigint;
  total integer := 0;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if recipient is null or recipient = caller then
    raise exception 'cannot send to yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = recipient) then
    raise exception 'recipient not found' using errcode = '22023';
  end if;
  -- Blocking is a statement about not wanting contact, and an unsolicited gift
  -- with a note attached is contact.
  if public.viewer_blocked_with(recipient) then
    raise exception 'cannot send to this account' using errcode = '42501';
  end if;

  -- Serialises everything this account sends. Without it two concurrent calls
  -- both read the same balance, both pass, and the account ends up in debt.
  perform 1 from public.profiles where id = caller for update;

  insert into public.mineral_transfers (sender_id, recipient_id, note)
  values (caller, recipient, nullif(btrim(coalesce(note, '')), ''))
  returning id into transfer;

  for entry in
    select key::public."MineralKind" as mineral, value::text::integer as amount
      from jsonb_each(items)
  loop
    if entry.amount <= 0 then
      raise exception 'amount must be positive' using errcode = '22023';
    end if;

    select standing.amount into available
      from public.profile_minerals(caller) as standing
     where standing.mineral = entry.mineral;

    -- The balance already has this transfer's rows subtracted from it once the
    -- item is inserted, so it is read before the insert, per mineral.
    if available is null or available < entry.amount then
      raise exception 'not enough %', entry.mineral using errcode = '22023';
    end if;

    insert into public.mineral_transfer_items (transfer_id, mineral, amount)
    values (transfer, entry.mineral, entry.amount);
    total := total + entry.amount;
  end loop;

  if total = 0 then
    raise exception 'nothing to send' using errcode = '22023';
  end if;

  -- Told, not discovered. Receiving something has to arrive as news rather
  -- than be found by chance on a page nobody reloads.
  insert into public.notifications (recipient_id, actor_id, kind, target_id, target_title)
  values (recipient, caller, 'mineral_transfer', transfer, total::text);

  return transfer;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_birth_date(candidate date)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result date;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if candidate is null
    or candidate > current_date - interval '12 years'
    or candidate < current_date - interval '120 years' then
    raise exception 'invalid birth date' using errcode = '22023';
  end if;

  update public.profiles
  set
    birth_date = candidate,
    age_assurance_method = 'self_declared',
    age_assured_at = now(),
    updated_at = now()
  where id = private.current_profile_id() and birth_date is null
  returning birth_date into result;

  if result is null then
    raise exception 'profile missing or birth date already set' using errcode = 'P0002';
  end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_content_comments_scope(target_type text, target_id uuid, next_scope text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if target_type not in ('review', 'list', 'screenshot', 'diary') then
    raise exception 'invalid content type' using errcode = '22023';
  end if;
  if next_scope not in ('EVERYONE', 'FOLLOWERS', 'NOBODY') then
    raise exception 'invalid comment scope' using errcode = '22023';
  end if;

  owner_id := case target_type
    when 'review' then (select profile_id from public.reviews where id = target_id)
    when 'list' then (select profile_id from public.game_lists where id = target_id)
    when 'screenshot' then (select profile_id from public.screenshots where id = target_id)
    when 'diary' then (select profile_id from public.diary_entries where id = target_id)
  end;
  if owner_id is null then raise exception 'content not found' using errcode = 'P0002'; end if;
  if owner_id <> private.current_profile_id() then raise exception 'not the owner' using errcode = '42501'; end if;

  if target_type = 'review' then
    update public.reviews set comments_scope = next_scope, updated_at = now()
    where id = target_id;
  elsif target_type = 'list' then
    update public.game_lists set comments_scope = next_scope, updated_at = now()
    where id = target_id;
  elsif target_type = 'screenshot' then
    update public.screenshots set comments_scope = next_scope, updated_at = now()
    where id = target_id;
  else
    update public.diary_entries set comments_scope = next_scope, updated_at = now()
    where id = target_id;
  end if;
  return next_scope;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_custom_cover_scope(new_scope text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if new_scope not in ('OWN', 'EVERYONE') then
    raise exception 'invalid cover scope' using errcode = '22023';
  end if;
  update public.profiles
  set custom_cover_scope = new_scope, updated_at = now()
  where id = private.current_profile_id();
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  return new_scope;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_game_card_action(game_id integer, game_slug text, action_name text, action_value boolean DEFAULT NULL::boolean, game_status "GameStatus" DEFAULT NULL::"GameStatus")
 RETURNS user_games
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.user_games;
  current_status public."GameStatus";
  remembered public."GameStatus";
  clearing boolean := action_name = 'status' and action_value is false;
  -- Turning off a status the game no longer has: somebody else's click
  -- arriving late, or a client that still says "not playing" as a status.
  stale boolean;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 or game_slug is null
     or char_length(trim(game_slug)) not between 1 and 255 then
    raise exception 'invalid game' using errcode = '22023';
  end if;
  if action_name not in ('status', 'playing', 'backlog', 'wishlist', 'liked') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if action_name = 'status' and game_status is null then
    raise exception 'status required' using errcode = '22023';
  end if;
  if action_name <> 'status' and action_value is null then
    raise exception 'value required' using errcode = '22023';
  end if;

  insert into public.user_games (profile_id, igdb_id, game_slug, status, playing)
  values (
    private.current_profile_id(), game_id, trim(game_slug),
    case when action_name = 'status' and not coalesce(action_value, true)
      then 'BACKLOG' else coalesce(game_status, 'BACKLOG') end,
    coalesce(
      case
        when action_name = 'playing' then action_value
        when game_status = 'PLAYING' then coalesce(action_value, true)
        else false
      end,
      false
    )
  )
  on conflict (profile_id, igdb_id) do nothing;

  select status, previous_status into current_status, remembered
  from public.user_games
  where profile_id = private.current_profile_id() and igdb_id = game_id
  for update;

  stale := clearing and current_status is distinct from game_status;
  -- A stale clear of any other status changes nothing. A stale clear of
  -- 'PLAYING' still means "I am not playing", and that flag no longer lives
  -- in the status, so it falls through to the update below.
  if stale and game_status <> 'PLAYING' then
    select * into result from public.user_games
    where profile_id = private.current_profile_id() and igdb_id = game_id;
    return result;
  end if;

  update public.user_games
  set
    status = case
      when clearing and not stale then coalesce(remembered, 'BACKLOG')
      when action_name = 'status' and not clearing then game_status
      -- The playing flag no longer moves the status. It used to, which is
      -- what made the two impossible to hold at once.
      else status
    end,
    -- What the game was before this status went on it. Cleared as soon as it
    -- is handed back, so a second toggle does not restore something twice.
    previous_status = case
      when clearing and not stale then null
      when action_name = 'status' and not clearing
           and game_status is distinct from current_status
        then current_status
      else previous_status
    end,
    -- Stamped the first time a game is finished and never cleared: playing it
    -- again does not unmake having finished it.
    completed_at = case
      when completed_at is not null then completed_at
      when action_name = 'status' and not clearing and game_status = 'COMPLETED'
        then current_date
      else completed_at
    end,
    playing = case
      when action_name = 'playing' then action_value
      -- Only a status that names playing says anything about playing.
      when action_name = 'status' and game_status = 'PLAYING' then not clearing
      else playing
    end,
    backlog = case when action_name = 'backlog' then action_value else backlog end,
    wishlist = case when action_name = 'wishlist' then action_value else wishlist end,
    liked = case when action_name = 'liked' then action_value else liked end,
    updated_at = now()
  where profile_id = private.current_profile_id() and igdb_id = game_id
  returning * into result;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_game_custom_cover(game_id integer, game_slug text, cover_url text)
 RETURNS user_games
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.user_games;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 or game_slug is null or char_length(trim(game_slug)) not between 1 and 255 then
    raise exception 'invalid game' using errcode = '22023';
  end if;
  if cover_url is null or char_length(cover_url) > 2048 or cover_url !~ '^https://images\.igdb\.com/' then
    raise exception 'invalid cover url' using errcode = '22023';
  end if;

  insert into public.user_games (profile_id, igdb_id, game_slug, custom_cover_url)
  values (private.current_profile_id(), game_id, trim(game_slug), trim(cover_url))
  on conflict (profile_id, igdb_id) do update set
    custom_cover_url = excluded.custom_cover_url,
    updated_at = now()
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_game_list_draft(target_list uuid, is_draft boolean, next_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility")
 RETURNS game_lists
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.game_lists;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  update public.game_lists set
    draft = is_draft,
    visibility = case when is_draft then 'PRIVATE'::public."Visibility" else next_visibility end,
    updated_at = now()
  where id = target_list and profile_id = private.current_profile_id()
  returning * into result;
  if result.id is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_game_rating(game_id integer, game_slug text, rating integer)
 RETURNS user_games
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.user_games;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 or game_slug is null or char_length(trim(game_slug)) not between 1 and 255 then
    raise exception 'invalid game' using errcode = '22023';
  end if;
  if rating is not null and (rating not between 10 and 100 or rating % 10 <> 0) then
    raise exception 'invalid rating' using errcode = '22023';
  end if;

  insert into public.user_games (profile_id, igdb_id, game_slug, status, quick_rating)
  values (private.current_profile_id(), game_id, trim(game_slug), 'BACKLOG', rating)
  on conflict (profile_id, igdb_id) do update set
    quick_rating = excluded.quick_rating,
    updated_at = now()
  returning * into result;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_library_visibility(new_visibility "Visibility")
 RETURNS "Visibility"
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if new_visibility not in ('PUBLIC', 'PRIVATE') then
    raise exception 'invalid library visibility' using errcode = '22023';
  end if;
  update public.profiles
  set library_visibility = new_visibility, updated_at = now()
  where id = private.current_profile_id();
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  return new_visibility;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_library_visibility(next_visibility text)
 RETURNS "Visibility"
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare resolved public."Visibility";
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if next_visibility not in ('PUBLIC', 'FOLLOWERS', 'PRIVATE') then
    raise exception 'invalid visibility' using errcode = '22023';
  end if;
  resolved := next_visibility::public."Visibility";
  update public.profiles
     set library_visibility = resolved, updated_at = now()
   where id = private.current_profile_id();
  return resolved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_list_item_mark(target_list uuid, item_id uuid, mode text DEFAULT NULL::text, colour text DEFAULT NULL::text)
 RETURNS game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.game_list_items;
  chosen text := case
    when colour is null then null
    -- A literal arrives in whatever case the colour input produced. One
    -- spelling per colour, so two identical marks are identical rows.
    when colour like '#%' then lower(colour)
    else upper(colour)
  end;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not exists(
    select 1 from public.game_lists
    where id = target_list and profile_id = private.current_profile_id()
  ) then
    raise exception 'not the owner' using errcode = '42501';
  end if;
  if mode is not null and mode not in ('COLOR', 'DIM') then
    raise exception 'invalid mark mode' using errcode = '22023';
  end if;
  if chosen is not null
     and chosen not in (
       'RED', 'ORANGE', 'YELLOW', 'GREEN', 'CYAN', 'BLUE', 'PURPLE',
       'PINK', 'NEUTRAL'
     )
     and chosen !~ '^#[0-9a-f]{6}$' then
    raise exception 'invalid mark colour' using errcode = '22023';
  end if;

  update public.game_list_items
  set
    mark_mode = mode,
    mark_color = case when mode = 'COLOR' then chosen else null end
  where id = item_id and list_id = target_list
  returning * into result;
  if result.id is null then
    raise exception 'item not found' using errcode = 'P0002';
  end if;

  update public.game_lists set updated_at = now() where id = target_list;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_list_item_note(target_list uuid, item_id uuid, item_note text DEFAULT NULL::text)
 RETURNS game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.game_list_items;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(coalesce(item_note, ''))) > 300 then raise exception 'note too long' using errcode = '22023'; end if;
  if not exists(select 1 from public.game_lists where id = target_list and profile_id = private.current_profile_id()) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  update public.game_list_items set note = nullif(trim(item_note), '')
  where id = item_id and list_id = target_list returning * into result;
  if result.id is null then raise exception 'item not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_privacy_scopes(comment_scope text DEFAULT NULL::text, visibility text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if comment_scope is not null
    and comment_scope not in ('EVERYONE', 'FOLLOWERS', 'NOBODY') then
    raise exception 'invalid scope' using errcode = '22023';
  end if;
  if visibility is not null
    and visibility not in ('EVERYONE', 'FOLLOWERS') then
    raise exception 'invalid visibility' using errcode = '22023';
  end if;

  update public.profiles set
    content_comment_scope = coalesce(comment_scope, content_comment_scope),
    profile_visibility = coalesce(visibility, profile_visibility),
    updated_at = now()
  where id = private.current_profile_id();
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_profile_comment_scope(new_scope text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if new_scope not in ('EVERYONE', 'FOLLOWERS', 'NOBODY') then
    raise exception 'invalid comment scope' using errcode = '22023';
  end if;
  update public.profiles
  set profile_comment_scope = new_scope, updated_at = now()
  where id = private.current_profile_id();
  return new_scope;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_profile_privacy(private boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles
  set is_private = private, updated_at = now()
  where id = private.current_profile_id();

  if not private then
    insert into public.follows(follower_id, following_id)
    select requester_id, target_id from public.follow_requests
    where target_id = private.current_profile_id()
    on conflict do nothing;
    delete from public.follow_requests where target_id = private.current_profile_id();
  end if;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_steam_playing_visible(visible boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles set steam_playing_visible = coalesce(visible, true)
   where id = private.current_profile_id();
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_twitch_live_visible(visible boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles set twitch_live_visible = coalesce(visible, true)
   where id = private.current_profile_id();
end;
$function$;

CREATE OR REPLACE FUNCTION public.shared_library_counts(targets uuid[])
 RETURNS TABLE(profile_id uuid, shared_games integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with viewer as (select private.current_profile_id() as id),
  mine as (
    select distinct game.igdb_id
    from public.user_games game, viewer
    where game.profile_id = viewer.id
  )
  select other.profile_id, count(distinct other.igdb_id)::integer
  from public.user_games other
  join mine on mine.igdb_id = other.igdb_id, viewer
  where other.profile_id = any(targets)
    and other.profile_id <> viewer.id
  group by other.profile_id
$function$;

CREATE OR REPLACE FUNCTION public.taste_neighbours(max_rows integer DEFAULT 12)
 RETURNS TABLE(profile_id uuid, shared_games integer, affinity real, follows_viewer boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with viewer as (select private.current_profile_id() as id),
  mine as (
    select distinct game.igdb_id
    from public.user_games game, viewer
    where game.profile_id = viewer.id
  ),
  my_size as (select count(*)::double precision as games from mine),
  -- One pass over the rows the viewer is allowed to read. Anything row level
  -- security hides never reaches the count, so a hidden library cannot be
  -- inferred from a number here either.
  overlap as (
    select game.profile_id, count(distinct game.igdb_id)::integer as shared
    from public.user_games game
    join mine on mine.igdb_id = game.igdb_id, viewer
    where game.profile_id <> viewer.id
    group by game.profile_id
    -- Three, because one shared game is not a taste, it is a bestseller.
    having count(distinct game.igdb_id) >= 3
  )
  select
    candidate.profile_id,
    candidate.shared,
    (
      candidate.shared / sqrt(
        (select games from my_size)
        * (
          select count(distinct other.igdb_id)::double precision
          from public.user_games other
          where other.profile_id = candidate.profile_id
        )
      )
    )::real,
    exists (
      select 1 from public.follows back
      where back.follower_id = candidate.profile_id
        and back.following_id = viewer.id
    )
  from overlap candidate
  join public.profiles person on person.id = candidate.profile_id, viewer
  where
    -- Half-registered accounts have no profile page to send anyone to.
    person.username is not null
    -- Followers-only profiles, and blocks, on the app's own definition.
    and public.profile_visible(candidate.profile_id)
    -- Suggesting somebody the viewer already follows wastes the row.
    and not exists (
      select 1 from public.follows edge
      where edge.follower_id = viewer.id
        and edge.following_id = candidate.profile_id
    )
    -- Nor somebody already asked, waiting on an answer.
    and not exists (
      select 1 from public.follow_requests pending
      where pending.requester_id = viewer.id
        and pending.target_id = candidate.profile_id
    )
  order by 3 desc, candidate.shared desc, person.username
  limit greatest(1, least(coalesce(max_rows, 12), 48))
$function$;

CREATE OR REPLACE FUNCTION public.tierlist_live_ids(target_list uuid)
 RETURNS SETOF integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select ti.igdb_id
  from public.game_lists gl
  join public.tierlist_items ti on ti.list_id = gl.id
  join public.user_games ug
    on ug.profile_id = gl.profile_id and ug.igdb_id = ti.igdb_id
  where gl.id = target_list
    and not public.viewer_blocked_with(gl.profile_id)
    and (
      gl.visibility = 'PUBLIC'
      or gl.profile_id = private.current_profile_id()
      or (
        gl.visibility = 'FOLLOWERS'
        and exists (
          select 1 from public.follows
          where follower_id = private.current_profile_id() and following_id = gl.profile_id
        )
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.toggle_content_like(target_type text, target_id uuid)
 RETURNS TABLE(liked boolean, like_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare visible boolean;
declare now_liked boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;

  if target_type = 'screenshot' then
    select exists(select 1 from public.screenshots item
      where item.id = target_id
        and public.content_comments_visible('screenshot', item.id)) into visible;
  elsif target_type = 'review' then
    select exists(select 1 from public.reviews item
      where item.id = target_id
        and public.content_comments_visible('review', item.id)) into visible;
  elsif target_type = 'list' then
    select exists(select 1 from public.game_lists item
      where item.id = target_id
        and public.content_comments_visible('list', item.id)) into visible;
  elsif target_type = 'award' then
    select public.content_comments_visible('award', target_id) into visible;
  elsif target_type = 'diary' then
    select exists(select 1 from public.diary_entries item where item.id = target_id
      and not public.users_blocked(private.current_profile_id(), item.profile_id)
      and (item.profile_id = private.current_profile_id()
        or item.visibility = 'PUBLIC'
        or (item.visibility = 'FOLLOWERS' and exists(
          select 1 from public.follows where follower_id = private.current_profile_id()
            and following_id = item.profile_id)))) into visible;
  elsif target_type = 'profile_comment' then
    select exists(select 1 from public.profile_comments item where item.id = target_id
      and item.deleted_at is null
      and not public.users_blocked(private.current_profile_id(), item.author_id)
      and not public.users_blocked(private.current_profile_id(), item.profile_id)) into visible;
  elsif target_type = 'content_comment' then
    select exists(select 1 from public.content_comments item where item.id = target_id
      and item.deleted_at is null
      and public.content_comments_visible(item.content_type, item.content_id)) into visible;
  else
    raise exception 'invalid content type' using errcode = '22023';
  end if;
  if not visible then raise exception 'content not found' using errcode = 'P0002'; end if;

  delete from public.content_likes where profile_id = private.current_profile_id()
    and content_type = target_type and content_id = target_id;
  if found then now_liked := false;
  else
    insert into public.content_likes(profile_id, content_type, content_id)
    values(private.current_profile_id(), target_type, target_id);
    now_liked := true;
  end if;
  return query select now_liked, count(*)::bigint from public.content_likes
    where content_type = target_type and content_id = target_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.unblock_profile(target_profile uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.blocks where blocker_id = private.current_profile_id() and blocked_id = target_profile;
  removed := found;
  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.unfollow_profile(target_profile uuid)
 RETURNS TABLE(unfollowed boolean, reciprocal_removed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare followed_at timestamptz;
declare remove_reciprocal boolean := false;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if target_profile is null or target_profile = private.current_profile_id() then
    raise exception 'invalid profile' using errcode = '22023';
  end if;

  select created_at into followed_at
  from public.follows
  where follower_id = private.current_profile_id() and following_id = target_profile;

  if followed_at is null then
    return query select false, false;
    return;
  end if;

  remove_reciprocal :=
    followed_at >= now() - interval '7 days'
    and exists(
      select 1 from public.follows
      where follower_id = target_profile and following_id = private.current_profile_id()
    );

  delete from public.follows
  where follower_id = private.current_profile_id() and following_id = target_profile;

  if remove_reciprocal then
    delete from public.follows
    where follower_id = target_profile and following_id = private.current_profile_id();
  end if;

  return query select true, remove_reciprocal;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_content_comment(target_comment uuid, comment_body text)
 RETURNS content_comments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.content_comments;
declare clean_body text;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  clean_body := public.normalize_comment_body(comment_body);
  update public.content_comments
  set body = clean_body, updated_at = now()
  where id = target_comment
    and author_id = private.current_profile_id()
    and deleted_at is null
  returning * into result;
  if result.id is null then
    raise exception 'comment not found or not allowed' using errcode = '42501';
  end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_diary_entry(entry_id uuid, entry_date date, entry_minutes integer DEFAULT NULL::integer, entry_note text DEFAULT NULL::text, spoilers boolean DEFAULT false, entry_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility", entry_end date DEFAULT NULL::date, entry_marks_start boolean DEFAULT false, entry_marks_finish boolean DEFAULT false, entry_time time without time zone DEFAULT NULL::time without time zone)
 RETURNS diary_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.diary_entries;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if entry_date is null or entry_date > current_date then raise exception 'invalid date' using errcode = '22023'; end if;
  if entry_end is not null and (entry_end > current_date or entry_end < entry_date) then raise exception 'invalid end date' using errcode = '22023'; end if;
  if entry_minutes is not null and entry_minutes not between 0 and 100000 then raise exception 'invalid minutes' using errcode = '22023'; end if;
  if char_length(trim(coalesce(entry_note, ''))) > 1000 then raise exception 'note too long' using errcode = '22023'; end if;
  update public.diary_entries set played_on = entry_date, ended_on = nullif(entry_end, entry_date),
    started_at = entry_time, minutes = entry_minutes, note = nullif(trim(entry_note), ''),
    contains_spoilers = spoilers, visibility = entry_visibility,
    marks_start = entry_marks_start, marks_finish = entry_marks_finish,
    updated_at = now()
  where id = entry_id and profile_id = private.current_profile_id() returning * into result;
  if result.id is null then raise exception 'entry not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_game_list(target_list uuid, list_name text, list_description text DEFAULT NULL::text, list_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility", list_ranked boolean DEFAULT NULL::boolean)
 RETURNS game_lists
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.game_lists;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(list_name)) not between 1 and 100 then raise exception 'invalid name' using errcode = '22023'; end if;
  if char_length(trim(coalesce(list_description, ''))) > 500 then raise exception 'description too long' using errcode = '22023'; end if;
  update public.game_lists set
    name = trim(list_name),
    description = nullif(trim(list_description), ''),
    visibility = case when draft then 'PRIVATE'::public."Visibility" else list_visibility end,
    ranked = coalesce(list_ranked, ranked),
    updated_at = now()
  where id = target_list and profile_id = private.current_profile_id()
  returning * into result;
  if result.id is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_journey_details(target_journey uuid, journey_status text DEFAULT NULL::text, started date DEFAULT NULL::date, finished date DEFAULT NULL::date, copy uuid DEFAULT NULL::uuid, is_replay boolean DEFAULT NULL::boolean, is_mastered boolean DEFAULT NULL::boolean, journey_difficulty text DEFAULT NULL::text, journey_progress text DEFAULT NULL::text, clear_copy boolean DEFAULT false)
 RETURNS journeys
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.journeys;
  run_game integer;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select igdb_id into run_game from public.journeys
  where id = target_journey and profile_id = private.current_profile_id();
  if run_game is null then
    raise exception 'journey not found' using errcode = '42501';
  end if;

  -- The caller's copy, and a copy of the game this run is a run of.
  if copy is not null and not exists(
    select 1 from public.library_entries
    where id = copy and profile_id = private.current_profile_id() and igdb_id = run_game
  ) then
    raise exception 'copy not found' using errcode = '42501';
  end if;

  update public.journeys set
    status = coalesce(journey_status, status),
    started_on = coalesce(started, started_on),
    finished_on = coalesce(finished, finished_on),
    library_entry_id = case
      when clear_copy then null
      else coalesce(copy, library_entry_id)
    end,
    replay = coalesce(is_replay, replay),
    mastered = coalesce(is_mastered, mastered),
    difficulty = coalesce(
      nullif(trim(coalesce(journey_difficulty, '')), ''), difficulty
    ),
    progress = coalesce(
      nullif(trim(coalesce(journey_progress, '')), ''), progress
    ),
    updated_at = now()
  where id = target_journey and profile_id = private.current_profile_id()
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_profile_comment(target_comment uuid, comment_body text)
 RETURNS profile_comments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.profile_comments;
declare clean_body text;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  update public.profile_comments
  set body = clean_body, updated_at = now()
  where id = target_comment and author_id = private.current_profile_id() and deleted_at is null
  returning * into result;
  if result.id is null then raise exception 'comment not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_profile_drawer(new_drawer text)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.profiles;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if new_drawer is not null and char_length(trim(new_drawer)) > 10000 then raise exception 'drawer too long' using errcode = '22023'; end if;

  update public.profiles set
    drawer = nullif(trim(coalesce(new_drawer, '')), ''),
    updated_at = now()
  where id = private.current_profile_id() returning * into result;
  if result.id is null then raise exception 'profile not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_profile_settings(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text DEFAULT NULL::text, new_instagram_username text DEFAULT NULL::text, new_twitter_username text DEFAULT NULL::text, new_thought text DEFAULT NULL::text)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.profiles;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if new_display_name is not null and char_length(trim(new_display_name)) > 80 then raise exception 'display name too long' using errcode = '22023'; end if;
  if new_pronouns is not null and (char_length(trim(new_pronouns)) > 30 or trim(new_pronouns) ~ '[\r\n]') then raise exception 'invalid pronouns' using errcode = '22023'; end if;
  if new_bio is not null and char_length(trim(new_bio)) > 2000 then raise exception 'bio too long' using errcode = '22023'; end if;
  if new_thought is not null and (char_length(trim(new_thought)) > 100 or trim(new_thought) ~ '[\r\n]') then raise exception 'invalid thought' using errcode = '22023'; end if;
  if nullif(trim(leading '@' from coalesce(new_youtube_username, '')), '') is not null and trim(leading '@' from new_youtube_username) !~ '^[A-Za-z0-9._-]{1,100}$' then raise exception 'invalid youtube username' using errcode = '22023'; end if;
  if nullif(trim(leading '@' from coalesce(new_instagram_username, '')), '') is not null and trim(leading '@' from new_instagram_username) !~ '^[A-Za-z0-9._]{1,30}$' then raise exception 'invalid instagram username' using errcode = '22023'; end if;
  if nullif(trim(leading '@' from coalesce(new_twitter_username, '')), '') is not null and trim(leading '@' from new_twitter_username) !~ '^[A-Za-z0-9_]{1,15}$' then raise exception 'invalid twitter username' using errcode = '22023'; end if;

  update public.profiles set
    display_name = nullif(trim(new_display_name), ''),
    pronouns = nullif(trim(new_pronouns), ''),
    bio = nullif(trim(new_bio), ''),
    thought = nullif(trim(new_thought), ''),
    youtube_username = nullif(trim(leading '@' from coalesce(new_youtube_username, '')), ''),
    instagram_username = nullif(trim(leading '@' from coalesce(new_instagram_username, '')), ''),
    twitter_username = nullif(trim(leading '@' from coalesce(new_twitter_username, '')), ''),
    updated_at = now()
  where id = private.current_profile_id() returning * into result;
  if result.id is null then raise exception 'profile not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_review(review_id uuid, review_rating integer DEFAULT NULL::integer, review_content text DEFAULT NULL::text, spoilers boolean DEFAULT false, review_visibility "Visibility" DEFAULT 'PUBLIC'::"Visibility", review_title text DEFAULT NULL::text, review_rating_mode text DEFAULT 'stars_5'::text, review_recommended boolean DEFAULT NULL::boolean, review_mastered boolean DEFAULT false, review_replay boolean DEFAULT false, review_started_on date DEFAULT NULL::date, review_finished_on date DEFAULT NULL::date, review_platform text DEFAULT NULL::text, review_aspects jsonb DEFAULT '[]'::jsonb, review_journey uuid DEFAULT NULL::uuid)
 RETURNS reviews
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.reviews;
declare aspect jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if review_rating is not null and review_rating not between 0 and 100 then raise exception 'invalid rating' using errcode = '22023'; end if;
  if review_rating_mode not in ('stars_5', 'level_5', 'score_10', 'score_100', 'recommend') then raise exception 'invalid rating mode' using errcode = '22023'; end if;
  if review_rating_mode = 'recommend' and review_recommended is null then raise exception 'recommendation required' using errcode = '22023'; end if;
  if review_rating_mode <> 'recommend' and review_rating is null and nullif(trim(coalesce(review_content, '')), '') is null and jsonb_array_length(coalesce(review_aspects, '[]'::jsonb)) = 0 then raise exception 'empty review' using errcode = '22023'; end if;
  if char_length(trim(coalesce(review_content, ''))) > 5000 then raise exception 'review too long' using errcode = '22023'; end if;
  if char_length(trim(coalesce(review_title, ''))) > 80 then raise exception 'title too long' using errcode = '22023'; end if;
  if review_started_on is not null and review_started_on > current_date then raise exception 'invalid start date' using errcode = '22023'; end if;
  if review_finished_on is not null and (review_finished_on > current_date or (review_started_on is not null and review_finished_on < review_started_on)) then raise exception 'invalid finish date' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(review_aspects, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(review_aspects, '[]'::jsonb)) > 8 then raise exception 'invalid aspects' using errcode = '22023'; end if;
  if (select count(*) from jsonb_array_elements(coalesce(review_aspects, '[]'::jsonb)) item where coalesce((item ->> 'custom')::boolean, false)) > 5 then raise exception 'too many custom aspects' using errcode = '22023'; end if;
  for aspect in select value from jsonb_array_elements(coalesce(review_aspects, '[]'::jsonb)) loop
    if jsonb_typeof(aspect) <> 'object'
      or char_length(trim(coalesce(aspect ->> 'label', ''))) not between 1 and 32
      or (aspect ->> 'rating')::integer not between 0 and 100
      or char_length(coalesce(aspect ->> 'note', '')) > 240
    then raise exception 'invalid aspect' using errcode = '22023'; end if;
  end loop;
  if review_journey is not null and not exists(
    select 1 from public.journeys j
    where j.id = review_journey and j.profile_id = private.current_profile_id()
      and j.igdb_id = (select r.igdb_id from public.reviews r where r.id = review_id)
  ) then raise exception 'journey not found' using errcode = 'P0002'; end if;

  update public.reviews set
    rating = review_rating,
    content = nullif(trim(review_content), ''),
    contains_spoilers = spoilers,
    visibility = review_visibility,
    title = nullif(trim(review_title), ''),
    rating_mode = review_rating_mode,
    recommended = review_recommended,
    mastered = review_mastered,
    replay = review_replay,
    started_on = review_started_on,
    finished_on = review_finished_on,
    platform = nullif(trim(review_platform), ''),
    aspect_ratings = coalesce(review_aspects, '[]'::jsonb),
    journey_id = review_journey,
    updated_at = now()
  where id = review_id and profile_id = private.current_profile_id()
  returning * into result;
  if result.id is null then raise exception 'review not found' using errcode = 'P0002'; end if;

  update public.user_games set quick_rating = review_rating, updated_at = now()
  where profile_id = private.current_profile_id() and igdb_id = result.igdb_id;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.viewer_blocked_with(other_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.current_profile_id() is not null and public.users_blocked(private.current_profile_id(), other_user)
$function$;

ALTER POLICY "api_keys_read" ON "public"."api_keys" TO PUBLIC USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "blocks_owner_delete" ON "public"."blocks" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = blocker_id));

ALTER POLICY "blocks_owner_insert" ON "public"."blocks" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = blocker_id));

ALTER POLICY "blocks_owner_read" ON "public"."blocks" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = blocker_id));

ALTER POLICY "content_comments_visible_read" ON "public"."content_comments" TO "uloggd_anon", "uloggd_authenticated" USING (content_comments_visible(content_type, content_id));

ALTER POLICY "content_likes_read" ON "public"."content_likes" TO "uloggd_anon", "uloggd_authenticated" USING (true);

ALTER POLICY "content_views_own_read" ON "public"."content_views" TO "uloggd_authenticated" USING ((viewer_id = ( SELECT private.current_profile_id() AS uid)));

ALTER POLICY "content_views_own_write" ON "public"."content_views" TO "uloggd_authenticated" USING ((viewer_id = ( SELECT private.current_profile_id() AS uid))) WITH CHECK ((viewer_id = ( SELECT private.current_profile_id() AS uid)));

ALTER POLICY "diary_owner_delete" ON "public"."diary_entries" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "diary_owner_insert" ON "public"."diary_entries" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "diary_owner_update" ON "public"."diary_entries" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "diary_visible_read" ON "public"."diary_entries" TO "uloggd_anon", "uloggd_authenticated" USING (((open_since IS NULL) AND (NOT viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::"Visibility") OR (private.current_profile_id() = profile_id) OR ((visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
   FROM follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = diary_entries.profile_id))))))));

ALTER POLICY "diary_events_visible_read" ON "public"."diary_entry_events" TO "uloggd_anon", "uloggd_authenticated" USING (diary_entry_visible(entry_id));

ALTER POLICY "diary_images_owner_delete" ON "public"."diary_entry_images" TO "uloggd_authenticated" USING ((profile_id = ( SELECT private.current_profile_id() AS uid)));

ALTER POLICY "diary_images_owner_insert" ON "public"."diary_entry_images" TO "uloggd_authenticated" WITH CHECK (((profile_id = ( SELECT private.current_profile_id() AS uid)) AND (EXISTS ( SELECT 1
   FROM diary_entries entry
  WHERE ((entry.id = diary_entry_images.entry_id) AND (entry.profile_id = ( SELECT private.current_profile_id() AS uid)))))));

ALTER POLICY "diary_images_owner_update" ON "public"."diary_entry_images" TO "uloggd_authenticated" USING ((profile_id = ( SELECT private.current_profile_id() AS uid))) WITH CHECK ((profile_id = ( SELECT private.current_profile_id() AS uid)));

ALTER POLICY "diary_images_visible_read" ON "public"."diary_entry_images" TO "uloggd_anon", "uloggd_authenticated" USING (diary_entry_visible(entry_id));

ALTER POLICY "drafts_owner_delete" ON "public"."drafts" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id()));

ALTER POLICY "drafts_owner_insert" ON "public"."drafts" TO "uloggd_authenticated" WITH CHECK ((profile_id = private.current_profile_id()));

ALTER POLICY "drafts_owner_read" ON "public"."drafts" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id()));

ALTER POLICY "drafts_owner_update" ON "public"."drafts" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));

ALTER POLICY "follow_requests_participants_read" ON "public"."follow_requests" TO "uloggd_authenticated" USING (((private.current_profile_id() = target_id) OR (private.current_profile_id() = requester_id)));

ALTER POLICY "follows_owner_delete" ON "public"."follows" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = follower_id));

ALTER POLICY "follows_public_read" ON "public"."follows" TO "uloggd_anon", "uloggd_authenticated" USING (true);

ALTER POLICY "game_awards_delete" ON "public"."game_awards" TO "uloggd_authenticated" USING ((private.current_profile_id() = profile_id));

ALTER POLICY "game_awards_insert" ON "public"."game_awards" TO "uloggd_authenticated" WITH CHECK ((private.current_profile_id() = profile_id));

ALTER POLICY "game_awards_read" ON "public"."game_awards" TO "uloggd_anon", "uloggd_authenticated" USING (((private.current_profile_id() = profile_id) OR game_award_visible(id)));

ALTER POLICY "game_awards_update" ON "public"."game_awards" TO "uloggd_authenticated" USING ((private.current_profile_id() = profile_id)) WITH CHECK ((private.current_profile_id() = profile_id));

ALTER POLICY "game_list_items_owner_delete" ON "public"."game_list_items" TO "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));

ALTER POLICY "game_list_items_owner_insert" ON "public"."game_list_items" TO "uloggd_authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));

ALTER POLICY "game_list_items_owner_update" ON "public"."game_list_items" TO "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));

ALTER POLICY "game_list_items_visible_read" ON "public"."game_list_items" TO "uloggd_anon", "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND ((game_lists.visibility = 'PUBLIC'::"Visibility") OR (game_lists.profile_id = private.current_profile_id()) OR ((game_lists.visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
           FROM follows
          WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = game_lists.profile_id))))))))));

ALTER POLICY "game_lists_owner_delete" ON "public"."game_lists" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "game_lists_owner_insert" ON "public"."game_lists" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "game_lists_owner_update" ON "public"."game_lists" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "game_lists_visible_read" ON "public"."game_lists" TO "uloggd_anon", "uloggd_authenticated" USING (((NOT viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::"Visibility") OR (private.current_profile_id() = profile_id) OR ((visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
   FROM follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = game_lists.profile_id))))))));

ALTER POLICY "ignored_games_own_delete" ON "public"."ignored_games" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "ignored_games_own_insert" ON "public"."ignored_games" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "ignored_games_own_read" ON "public"."ignored_games" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "ignored_games_own_update" ON "public"."ignored_games" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "journeys_read" ON "public"."journeys" TO "uloggd_anon", "uloggd_authenticated" USING (((NOT viewer_blocked_with(profile_id)) AND ((profile_id = ( SELECT private.current_profile_id() AS uid)) OR (EXISTS ( SELECT 1
   FROM diary_entries entry
  WHERE ((entry.journey_id = journeys.id) AND (entry.open_since IS NULL) AND ((entry.visibility = 'PUBLIC'::"Visibility") OR ((entry.visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
           FROM follows
          WHERE ((follows.follower_id = ( SELECT private.current_profile_id() AS uid)) AND (follows.following_id = journeys.profile_id))))))))))));

ALTER POLICY "library_entries_owner_all" ON "public"."library_entries" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "library_entries_visible_read" ON "public"."library_entries" TO "uloggd_anon", "uloggd_authenticated" USING (((NOT viewer_blocked_with(profile_id)) AND ((profile_id = ( SELECT private.current_profile_id() AS uid)) OR (EXISTS ( SELECT 1
   FROM profiles owner
  WHERE ((owner.id = library_entries.profile_id) AND ((owner.library_visibility = 'PUBLIC'::"Visibility") OR ((owner.library_visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
           FROM follows f
          WHERE ((f.following_id = owner.id) AND (f.follower_id = ( SELECT private.current_profile_id() AS uid)))))))))))));

ALTER POLICY "list_folder_items_owner_delete" ON "public"."list_folder_items" TO "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM list_folders f
  WHERE ((f.id = list_folder_items.folder_id) AND (f.profile_id = ( SELECT private.current_profile_id() AS uid))))));

ALTER POLICY "list_folder_items_owner_insert" ON "public"."list_folder_items" TO "uloggd_authenticated" WITH CHECK (((EXISTS ( SELECT 1
   FROM list_folders f
  WHERE ((f.id = list_folder_items.folder_id) AND (f.profile_id = ( SELECT private.current_profile_id() AS uid))))) AND (EXISTS ( SELECT 1
   FROM game_lists l
  WHERE ((l.id = list_folder_items.list_id) AND (l.profile_id = ( SELECT private.current_profile_id() AS uid)))))));

ALTER POLICY "list_folder_items_visible_read" ON "public"."list_folder_items" TO "uloggd_anon", "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists l
  WHERE (l.id = list_folder_items.list_id))));

ALTER POLICY "list_folders_owner_delete" ON "public"."list_folders" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "list_folders_owner_insert" ON "public"."list_folders" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "list_folders_owner_update" ON "public"."list_folders" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "list_folders_visible_read" ON "public"."list_folders" TO "uloggd_anon", "uloggd_authenticated" USING (((( SELECT private.current_profile_id() AS uid) = profile_id) OR folder_has_visible_list(id)));

ALTER POLICY "mineral_grants_read" ON "public"."mineral_grants" TO PUBLIC USING (true);

ALTER POLICY "mineral_transfer_items_read" ON "public"."mineral_transfer_items" TO PUBLIC USING ((EXISTS ( SELECT 1
   FROM mineral_transfers t
  WHERE ((t.id = mineral_transfer_items.transfer_id) AND ((( SELECT private.current_profile_id() AS uid) = t.sender_id) OR (( SELECT private.current_profile_id() AS uid) = t.recipient_id))))));

ALTER POLICY "mineral_transfers_read" ON "public"."mineral_transfers" TO PUBLIC USING (((( SELECT private.current_profile_id() AS uid) = sender_id) OR (( SELECT private.current_profile_id() AS uid) = recipient_id)));

ALTER POLICY "moderation_actions_staff_read" ON "public"."moderation_actions" TO "uloggd_authenticated" USING (( SELECT private.is_moderator() AS is_moderator));

ALTER POLICY "notification_preferences_insert_own" ON "public"."notification_preferences" TO "uloggd_authenticated" WITH CHECK ((profile_id = private.current_profile_id()));

ALTER POLICY "notification_preferences_read_own" ON "public"."notification_preferences" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id()));

ALTER POLICY "notification_preferences_update_own" ON "public"."notification_preferences" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));

ALTER POLICY "notifications_delete_own" ON "public"."notifications" TO "uloggd_authenticated" USING ((recipient_id = private.current_profile_id()));

ALTER POLICY "notifications_read_own" ON "public"."notifications" TO "uloggd_authenticated" USING ((recipient_id = private.current_profile_id()));

ALTER POLICY "notifications_update_own" ON "public"."notifications" TO "uloggd_authenticated" USING ((recipient_id = private.current_profile_id())) WITH CHECK ((recipient_id = private.current_profile_id()));

ALTER POLICY "profile_comments_staff_read" ON "public"."profile_comments" TO "uloggd_authenticated" USING (( SELECT private.is_moderator() AS is_moderator));

ALTER POLICY "profile_comments_visible_read" ON "public"."profile_comments" TO "uloggd_anon", "uloggd_authenticated" USING (((NOT viewer_blocked_with(author_id)) AND (NOT viewer_blocked_with(profile_id))));

ALTER POLICY "profile_image_history_owner_delete" ON "public"."profile_image_history" TO PUBLIC USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "profile_image_history_owner_read" ON "public"."profile_image_history" TO PUBLIC USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "profile_infractions_owner_read" ON "public"."profile_infractions" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "profile_infractions_staff_read" ON "public"."profile_infractions" TO "uloggd_authenticated" USING (( SELECT private.is_moderator() AS is_moderator));

ALTER POLICY "moderation_state_owner_or_staff_read" ON "public"."profile_moderation_state" TO "uloggd_authenticated" USING (((profile_id = private.current_profile_id()) OR ( SELECT private.is_moderator() AS is_moderator)));

ALTER POLICY "profiles_owner_insert" ON "public"."profiles" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = id));

ALTER POLICY "profiles_owner_update" ON "public"."profiles" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = id));

ALTER POLICY "profiles_public_read" ON "public"."profiles" TO "uloggd_anon", "uloggd_authenticated" USING (true);

ALTER POLICY "push_subscriptions_owner_delete" ON "public"."push_subscriptions" TO PUBLIC USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "push_subscriptions_owner_read" ON "public"."push_subscriptions" TO PUBLIC USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "push_subscriptions_owner_update" ON "public"."push_subscriptions" TO PUBLIC USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "push_subscriptions_owner_write" ON "public"."push_subscriptions" TO PUBLIC WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "reports_owner_insert" ON "public"."reports" TO "uloggd_authenticated" WITH CHECK (((( SELECT private.current_profile_id() AS uid) = reporter_id) AND (status = 'OPEN'::"ReportStatus")));

ALTER POLICY "reports_owner_read" ON "public"."reports" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = reporter_id));

ALTER POLICY "reports_staff_read" ON "public"."reports" TO "uloggd_authenticated" USING (( SELECT private.is_moderator() AS is_moderator));

ALTER POLICY "reviews_owner_delete" ON "public"."reviews" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "reviews_owner_insert" ON "public"."reviews" TO "uloggd_authenticated" WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "reviews_owner_update" ON "public"."reviews" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "reviews_visible_read" ON "public"."reviews" TO "uloggd_anon", "uloggd_authenticated" USING (((NOT viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::"Visibility") OR (private.current_profile_id() = profile_id) OR ((visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
   FROM follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = reviews.profile_id))))))));

ALTER POLICY "screenshots_owner_delete" ON "public"."screenshots" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id()));

ALTER POLICY "screenshots_owner_insert" ON "public"."screenshots" TO "uloggd_authenticated" WITH CHECK ((profile_id = private.current_profile_id()));

ALTER POLICY "screenshots_owner_update" ON "public"."screenshots" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));

ALTER POLICY "screenshots_visible_read" ON "public"."screenshots" TO "uloggd_anon", "uloggd_authenticated" USING ((((deleted_at IS NULL) OR ( SELECT private.is_moderator() AS is_moderator)) AND (NOT viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::"Visibility") OR (profile_id = private.current_profile_id()) OR ((visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
   FROM follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = screenshots.profile_id))))))));

ALTER POLICY "tierlist_items_owner_write" ON "public"."tierlist_items" TO "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = tierlist_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = tierlist_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));

ALTER POLICY "tierlist_items_visible_read" ON "public"."tierlist_items" TO "uloggd_anon", "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = tierlist_items.list_id) AND ((game_lists.visibility = 'PUBLIC'::"Visibility") OR (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))));

ALTER POLICY "tierlist_tiers_owner_write" ON "public"."tierlist_tiers" TO "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = tierlist_tiers.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = tierlist_tiers.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));

ALTER POLICY "tierlist_tiers_visible_read" ON "public"."tierlist_tiers" TO "uloggd_anon", "uloggd_authenticated" USING ((EXISTS ( SELECT 1
   FROM game_lists
  WHERE ((game_lists.id = tierlist_tiers.list_id) AND ((game_lists.visibility = 'PUBLIC'::"Visibility") OR (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))));

ALTER POLICY "user_games_owner_all" ON "public"."user_games" TO "uloggd_authenticated" USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));

ALTER POLICY "user_games_visible_read" ON "public"."user_games" TO PUBLIC USING (((NOT viewer_blocked_with(profile_id)) AND ((profile_id = ( SELECT private.current_profile_id() AS uid)) OR (EXISTS ( SELECT 1
   FROM profiles owner
  WHERE ((owner.id = user_games.profile_id) AND ((owner.library_visibility = 'PUBLIC'::"Visibility") OR ((owner.library_visibility = 'FOLLOWERS'::"Visibility") AND (EXISTS ( SELECT 1
           FROM follows f
          WHERE ((f.following_id = owner.id) AND (f.follower_id = ( SELECT private.current_profile_id() AS uid)))))))))))));

ALTER POLICY "username_history_owner_read" ON "public"."username_change_history" TO "uloggd_authenticated" USING ((profile_id = private.current_profile_id()));

GRANT DELETE ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."api_keys" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."backloggd_imports" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."blocks" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."blocks" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."blocks" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."blocks" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."blocks" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."blocks" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."blocks" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."content_comments" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."content_comments" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."content_comments" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."content_likes" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."content_likes" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."content_likes" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."content_likes" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."content_likes" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."content_likes" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."content_likes" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."content_likes" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."content_likes" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."content_views" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."content_views" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."content_views" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."content_views" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."content_views" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."content_views" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."content_views" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."content_views" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."content_views" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."diary_entries" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."diary_entries" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."diary_entries" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."diary_entries" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."diary_entries" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."diary_entries" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."diary_entries" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."diary_entries" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."diary_entry_events" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."diary_entry_events" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."diary_entry_events" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."diary_entry_events" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."diary_entry_events" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."diary_entry_events" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."diary_entry_events" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."diary_entry_events" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."diary_entry_events" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."diary_entry_images" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."diary_entry_images" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."diary_entry_images" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."diary_entry_images" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."diary_entry_images" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."diary_entry_images" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."diary_entry_images" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."drafts" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."drafts" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."drafts" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."drafts" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."drafts" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."drafts" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."drafts" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."drafts" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."drafts" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."follow_requests" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."follow_requests" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."follow_requests" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."follow_requests" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."follow_requests" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."follow_requests" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."follow_requests" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."follow_requests" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."follow_requests" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."follows" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."follows" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."follows" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."follows" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."follows" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."follows" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."follows" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."follows" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."follows" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."follows" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."follows" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."follows" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."follows" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."follows" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."game_awards" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."game_awards" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."game_awards" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."game_awards" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."game_awards" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."game_awards" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."game_awards" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."game_awards" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."game_awards" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."game_list_items" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."game_list_items" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."game_list_items" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."game_list_items" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."game_list_items" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."game_list_items" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."game_list_items" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."game_list_items" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."game_list_items" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."game_lists" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."game_lists" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."game_lists" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."game_lists" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."game_lists" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."game_lists" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."game_lists" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."game_lists" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."game_lists" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."ignored_games" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."ignored_games" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."ignored_games" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."ignored_games" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."ignored_games" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."ignored_games" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."ignored_games" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."ignored_games" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."ignored_games" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."journeys" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."journeys" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."journeys" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."journeys" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."journeys" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."journeys" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."journeys" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."journeys" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."journeys" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."library_entries" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."library_entries" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."library_entries" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."library_entries" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."library_entries" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."library_entries" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."library_entries" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."library_entries" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."library_entries" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."list_folder_items" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."list_folder_items" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."list_folder_items" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."list_folder_items" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."list_folder_items" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."list_folder_items" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."list_folder_items" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."list_folder_items" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."list_folder_items" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."list_folders" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."list_folders" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."list_folders" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."list_folders" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."list_folders" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."list_folders" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."list_folders" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."list_folders" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."list_folders" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."media_delete_queue" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."media_migrations" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."mineral_grants" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."mineral_grants" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."mineral_grants" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."mineral_transfer_items" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."mineral_transfer_items" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."mineral_transfers" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."mineral_transfers" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."moderation_actions" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."moderation_actions" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."moderation_actions" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."moderation_actions" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."moderation_actions" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."moderation_actions" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."moderation_actions" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."moderation_actions" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."moderation_actions" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."notification_preferences" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."notification_preferences" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."notification_preferences" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."notification_preferences" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."notification_preferences" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."notification_preferences" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."notification_preferences" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."notification_preferences" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."notification_preferences" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."notifications" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."notifications" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."notifications" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."notifications" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."notifications" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."notifications" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."notifications" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."notifications" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."notifications" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."profile_comments" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."profile_comments" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."profile_comments" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."profile_comments" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."profile_comments" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."profile_comments" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."profile_comments" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."profile_comments" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."profile_image_changes" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."profile_image_history" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."profile_image_history" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."profile_infractions" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."profile_infractions" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."profile_infractions" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."profile_infractions" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."profile_infractions" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."profile_infractions" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."profile_infractions" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."profile_infractions" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."profile_infractions" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."profile_moderation_state" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."profile_moderation_state" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."profile_moderation_state" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."profile_moderation_state" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."profile_moderation_state" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."profile_moderation_state" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."profile_moderation_state" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."profile_moderation_state" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."profile_moderation_state" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."profiles" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."profiles" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."profiles" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."profiles" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."profiles" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."push_subscriptions" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."push_subscriptions" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."push_subscriptions" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."reports" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."reports" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."reports" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."reports" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."reports" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."reports" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."reports" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."reports" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."reports" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."reports" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."reports" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."reports" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."reports" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."reports" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."reports" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."reviews" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."reviews" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."reviews" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."reviews" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."reviews" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."reviews" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."reviews" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."reviews" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."reviews" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."screenshots" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."screenshots" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."screenshots" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."screenshots" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."screenshots" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."screenshots" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."screenshots" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."tierlist_items" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."tierlist_items" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."tierlist_items" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."tierlist_items" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."tierlist_items" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."tierlist_items" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."tierlist_items" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."tierlist_items" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."tierlist_items" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."tierlist_tiers" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."tierlist_tiers" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."tierlist_tiers" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."tierlist_tiers" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."tierlist_tiers" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."tierlist_tiers" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."tierlist_tiers" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."tierlist_tiers" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."tierlist_tiers" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."user_games" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."user_games" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."user_games" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."user_games" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."user_games" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."user_games" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."user_games" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."user_games" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."user_games" TO "uloggd_backend";

GRANT DELETE ON TABLE "public"."username_change_history" TO "uloggd_anon";

GRANT INSERT ON TABLE "public"."username_change_history" TO "uloggd_anon";

GRANT SELECT ON TABLE "public"."username_change_history" TO "uloggd_anon";

GRANT UPDATE ON TABLE "public"."username_change_history" TO "uloggd_anon";

GRANT DELETE ON TABLE "public"."username_change_history" TO "uloggd_authenticated";

GRANT INSERT ON TABLE "public"."username_change_history" TO "uloggd_authenticated";

GRANT SELECT ON TABLE "public"."username_change_history" TO "uloggd_authenticated";

GRANT UPDATE ON TABLE "public"."username_change_history" TO "uloggd_authenticated";

GRANT DELETE ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT INSERT ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT REFERENCES ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT SELECT ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT TRIGGER ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT TRUNCATE ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT UPDATE ON TABLE "public"."username_change_history" TO "uloggd_backend";

GRANT SELECT ("created_at", "expires_at", "id", "last_used_at", "name", "prefix", "profile_id", "revoked_at", "scopes") ON TABLE "public"."api_keys" TO "uloggd_authenticated";

GRANT UPDATE ("comments_scope", "contains_spoilers", "ended_on", "journey_id", "marks_finish", "marks_start", "minutes", "note", "played_on", "sensitive", "started_at", "updated_at", "visibility") ON TABLE "public"."diary_entries" TO "uloggd_authenticated";

GRANT SELECT ("created_at", "id", "image_url", "kind", "profile_id", "remote_id") ON TABLE "public"."profile_image_history" TO "uloggd_authenticated";

GRANT SELECT ("avatar_url", "banner_url", "bio", "content_comment_scope", "created_at", "custom_cover_scope", "display_name", "drawer", "id", "instagram_username", "is_private", "library_visibility", "locale", "profile_comment_scope", "profile_visibility", "pronouns", "steam_id", "steam_playing_visible", "steam_username", "thought", "twitch_live_visible", "twitch_user_id", "twitch_username", "twitter_username", "updated_at", "username", "username_changed_at", "verified", "verified_at", "verified_by", "youtube_username") ON TABLE "public"."profiles" TO "uloggd_anon";

GRANT SELECT ("avatar_url", "banner_url", "bio", "content_comment_scope", "created_at", "custom_cover_scope", "display_name", "drawer", "id", "instagram_username", "is_private", "library_visibility", "locale", "profile_comment_scope", "profile_visibility", "pronouns", "steam_id", "steam_playing_visible", "steam_username", "thought", "twitch_live_visible", "twitch_user_id", "twitch_username", "twitter_username", "updated_at", "username", "username_changed_at", "verified", "verified_at", "verified_by", "youtube_username") ON TABLE "public"."profiles" TO "uloggd_authenticated";

GRANT INSERT ("bio", "display_name", "id", "locale", "thought", "username") ON TABLE "public"."profiles" TO "uloggd_authenticated";

GRANT UPDATE ("bio", "content_comment_scope", "display_name", "drawer", "instagram_username", "locale", "profile_visibility", "pronouns", "thought", "twitter_username", "youtube_username") ON TABLE "public"."profiles" TO "uloggd_authenticated";

GRANT SELECT ("auth", "created_at", "device_label", "endpoint", "id", "last_used_at", "p256dh", "profile_id") ON TABLE "public"."push_subscriptions" TO "uloggd_authenticated";

GRANT UPDATE ("auth", "device_label", "endpoint", "last_used_at", "p256dh", "profile_id") ON TABLE "public"."push_subscriptions" TO "uloggd_authenticated";

GRANT UPDATE ("comments_scope", "contains_spoilers", "deleted_at", "description", "sensitive", "updated_at", "visibility") ON TABLE "public"."screenshots" TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."abandon_play_session"(session uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."abandon_play_session"(session uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."add_game_to_list"(target_list uuid, game_id integer, game_slug text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."add_game_to_list"(target_list uuid, game_id integer, game_slug text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."add_play_event"(session uuid, event_kind text, event_body text, event_marker text, shot uuid, happened_at timestamp with time zone) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."add_play_event"(session uuid, event_kind text, event_body text, event_marker text, shot uuid, happened_at timestamp with time zone) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."adopt_twitch_identity"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."adopt_twitch_identity"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."award_eligible_games"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."award_eligible_games"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."award_eligible_games"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."block_profile"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."block_profile"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."bulk_delete_diary_days"(game_id integer, days date[], entry_journey uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."bulk_delete_diary_days"(game_id integer, days date[], entry_journey uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."bulk_save_diary_days"(game_id integer, game_slug text, days date[], entry_journey uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."bulk_save_diary_days"(game_id integer, game_slug text, days date[], entry_journey uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."cancel_follow_request"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."cancel_follow_request"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."change_username"(candidate text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."change_username"(candidate text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."claim_api_rate_limit"(key_ref uuid, bucket_name text, allowance integer, window_size interval) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."claim_level_minerals"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."claim_level_minerals"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."claim_profile_image_change"(image_kind text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."claim_profile_image_change"(image_kind text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."claim_username"(candidate text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."claim_username"(candidate text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."cleanup_screenshot_notifications"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."close_play_session"(session uuid, session_minutes integer, session_note text, finished boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."close_play_session"(session uuid, session_minutes integer, session_note text, finished boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."commit_backloggd_import"(import_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."commit_backloggd_import"(import_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."connect_steam"(target uuid, steam_id text, persona text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."connect_twitch"(target uuid, handle text, channel_id text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."content_comments_owner"(target_type text, target_id uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."content_comments_owner"(target_type text, target_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."content_comments_owner"(target_type text, target_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."content_comments_scope"(target_type text, target_id uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."content_comments_scope"(target_type text, target_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."content_comments_scope"(target_type text, target_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."content_comments_visible"(target_type text, target_id uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."content_comments_visible"(target_type text, target_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."content_comments_visible"(target_type text, target_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."create_api_key"(key_name text, key_scopes text[], key_expires timestamp with time zone) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."create_api_key"(key_name text, key_scopes text[], key_expires timestamp with time zone) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."create_content_comment"(target_type text, target_id uuid, comment_body text, parent_comment uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."create_content_comment"(target_type text, target_id uuid, comment_body text, parent_comment uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."create_game_list"(list_name text, list_description text, list_visibility "Visibility", list_ranked boolean, list_kind text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."create_game_list"(list_name text, list_description text, list_visibility "Visibility", list_ranked boolean, list_kind text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."create_journey"(game_id integer, game_slug text, journey_title text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."create_journey"(game_id integer, game_slug text, journey_title text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."create_profile_comment"(target_profile uuid, comment_body text, parent_comment uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."create_profile_comment"(target_profile uuid, comment_body text, parent_comment uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."create_review"(game_id integer, game_slug text, review_rating integer, review_content text, spoilers boolean, review_visibility "Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."create_review"(game_id integer, game_slug text, review_rating integer, review_content text, spoilers boolean, review_visibility "Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_content_comment"(target_comment uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_content_comment"(target_comment uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_diary_entry"(entry_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_diary_entry"(entry_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_game_list"(target_list uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_game_list"(target_list uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_journey"(target_journey uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_journey"(target_journey uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_library_entry"(entry uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_library_entry"(entry uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_profile_comment"(target_comment uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_profile_comment"(target_comment uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."delete_review"(review_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."delete_review"(review_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."diary_entry_visible"(target_entry uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."diary_entry_visible"(target_entry uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."diary_entry_visible"(target_entry uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."disconnect_steam"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."disconnect_steam"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."disconnect_twitch"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."disconnect_twitch"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."enqueue_old_media"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."enqueue_old_media"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."enqueue_old_media"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."erase_account_data"(category text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."erase_account_data"(category text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."export_account_data"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."export_account_data"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."folder_has_visible_list"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."folder_has_visible_list"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."folder_has_visible_list"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."game_award_visible"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."game_award_visible"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."game_award_visible"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_community_game_ratings"(game_ids integer[]) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_community_game_ratings"(game_ids integer[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_community_game_ratings"(game_ids integer[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_content_comment_counts"(target_type text, target_ids uuid[]) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_content_comment_counts"(target_type text, target_ids uuid[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_content_comment_counts"(target_type text, target_ids uuid[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_content_comments"(target_type text, target_id uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_content_comments"(target_type text, target_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_content_comments"(target_type text, target_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_content_likes"(target_type text, target_ids uuid[]) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_content_likes"(target_type text, target_ids uuid[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_content_likes"(target_type text, target_ids uuid[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_list_preview_items"(target_lists uuid[], items_per_list integer) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_list_preview_items"(target_lists uuid[], items_per_list integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_list_preview_items"(target_lists uuid[], items_per_list integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_profile_block_state"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_profile_block_state"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_profile_comment_threads"(target_profile uuid, root_limit integer) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_profile_comment_threads"(target_profile uuid, root_limit integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_profile_comment_threads"(target_profile uuid, root_limit integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."get_review_workspace_index"(target_profile uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."get_review_workspace_index"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_review_workspace_index"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."is_recent_mutual_follow"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."is_recent_mutual_follow"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."journey_overview"(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."journey_overview"(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."journey_overview"(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."last_stop"(run uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."last_stop"(run uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."list_own_identities"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."list_own_identities"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."list_own_sessions"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."list_own_sessions"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."live_award_categories"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."live_award_categories"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."live_award_categories"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."mark_all_notifications_read"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."mark_all_notifications_read"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."mark_diary_sensitive"(entry uuid, value boolean, detected boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."mark_diary_sensitive"(entry uuid, value boolean, detected boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."media_is_referenced"(key text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."mineral_rates"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."mineral_rates"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."mineral_rates"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderate_content_comment"(target_comment uuid, reason text, target_report uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderate_content_comment"(target_comment uuid, reason text, target_report uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderate_post"(post_kind text, target_post uuid, reason text, target_report uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderate_post"(post_kind text, target_post uuid, reason text, target_report uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderate_profile"(target_profile uuid, moderation_action text, reason text, duration_days integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderate_profile"(target_profile uuid, moderation_action text, reason text, duration_days integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderate_profile_comment"(target_comment uuid, reason text, target_report uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderate_profile_comment"(target_comment uuid, reason text, target_report uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderate_report"(target_report uuid, next_status text, note text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderate_report"(target_report uuid, next_status text, note text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderate_screenshot"(target_screenshot uuid, reason text, target_report uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderate_screenshot"(target_screenshot uuid, reason text, target_report uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderation_account_content"(target_profile uuid, max_rows integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderation_account_content"(target_profile uuid, max_rows integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderation_profiles"(ids uuid[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderation_profiles"(ids uuid[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."moderation_search_accounts"(term text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."moderation_search_accounts"(term text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."move_list_item"(target_list uuid, item_id uuid, direction text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."move_list_item"(target_list uuid, item_id uuid, direction text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."new_public_id"(size integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."new_public_id"(size integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."normalize_comment_body"(comment_body text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."notification_preference_enabled"(owner_id uuid, preference_kind text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."notify_content_comment_activity"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."notify_content_like_activity"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."notify_follow_activity"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."notify_profile_comment_activity"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."notify_screenshot_comment_activity"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."open_play_session"(game_id integer, game_slug text, journey uuid, session_visibility "Visibility") TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."open_play_session"(game_id integer, game_slug text, journey uuid, session_visibility "Visibility") TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."own_account_role"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."own_account_role"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."own_age_profile"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."own_age_profile"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."own_library_entries"(game_id integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."own_library_entries"(game_id integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."own_play_events"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."own_play_events"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."own_play_session"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."own_play_session"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."place_list_item"(target_list uuid, item_id uuid, new_position integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."place_list_item"(target_list uuid, item_id uuid, new_position integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."prevent_birth_date_change"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_image_change_limit"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_image_change_limit"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_image_change_limit"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_image_change_window"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_image_change_window"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_image_change_window"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_image_history_limit"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_image_history_limit"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_image_history_limit"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_level"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_level"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_level"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_level_for_xp"(xp bigint) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_level_for_xp"(xp bigint) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_level_for_xp"(xp bigint) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_level_threshold"(level integer) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_level_threshold"(level integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_level_threshold"(level integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_levels"(targets uuid[]) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_levels"(targets uuid[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_levels"(targets uuid[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_library_xp_cap"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_library_xp_cap"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_library_xp_cap"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_minerals"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_minerals"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_minerals"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_suspension"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_suspension"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_suspension"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_verification"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_verification"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_verification"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_visible"(target uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_visible"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_visible"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_quarters"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_quarters"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_quarters"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_rates"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_rates"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_rates"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_tenths"() TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_tenths"() TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."profile_xp_tenths"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."record_content_view"(p_type text, p_game_igdb_id integer, p_game_slug text, p_profile_id uuid, p_list_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."record_content_view"(p_type text, p_game_igdb_id integer, p_game_slug text, p_profile_id uuid, p_list_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."remember_profile_image"(image_kind text, url text, remote text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."remember_profile_image"(image_kind text, url text, remote text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."remove_game_from_library"(game_id integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."remove_game_from_library"(game_id integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."remove_game_from_list"(target_list uuid, game_id integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."remove_game_from_list"(target_list uuid, game_id integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."rename_journey"(target_journey uuid, journey_title text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."rename_journey"(target_journey uuid, journey_title text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."reorder_diary_entry_images"(target_entry uuid, image_ids uuid[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."reorder_diary_entry_images"(target_entry uuid, image_ids uuid[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."replace_profile_media"(owner uuid, kind text, key text, reuse boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."request_follow"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."request_follow"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."resolve_api_key"(raw_token text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."resolve_username_alias"(candidate text) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."resolve_username_alias"(candidate text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."resolve_username_alias"(candidate text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."review_follow_request"(requester uuid, approve boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."review_follow_request"(requester uuid, approve boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."revoke_api_key"(key_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."revoke_api_key"(key_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."revoke_own_session"(target uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."revoke_own_session"(target uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."save_diary_entry"(game_id integer, game_slug text, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility "Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_journey uuid, entry_time time without time zone) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."save_diary_entry"(game_id integer, game_slug text, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility "Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_journey uuid, entry_time time without time zone) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."save_library_entry"(game_id integer, game_slug text, entry uuid, platform integer, platform_label text, entry_storefront text, entry_ownership text, entry_medium text, entry_edition text, entry_region text, entry_note text, acquired date) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."save_library_entry"(game_id integer, game_slug text, entry uuid, platform integer, platform_label text, entry_storefront text, entry_ownership text, entry_medium text, entry_edition text, entry_region text, entry_note text, acquired date) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."save_tierlist"(target_list uuid, tiers jsonb, items jsonb) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."save_tierlist"(target_list uuid, tiers jsonb, items jsonb) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."send_minerals"(recipient uuid, items jsonb, note text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."send_minerals"(recipient uuid, items jsonb, note text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_birth_date"(candidate date) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_birth_date"(candidate date) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_content_comments_scope"(target_type text, target_id uuid, next_scope text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_content_comments_scope"(target_type text, target_id uuid, next_scope text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_custom_cover_scope"(new_scope text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_custom_cover_scope"(new_scope text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_game_card_action"(game_id integer, game_slug text, action_name text, action_value boolean, game_status "GameStatus") TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_game_card_action"(game_id integer, game_slug text, action_name text, action_value boolean, game_status "GameStatus") TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_game_custom_cover"(game_id integer, game_slug text, cover_url text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_game_custom_cover"(game_id integer, game_slug text, cover_url text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_game_list_draft"(target_list uuid, is_draft boolean, next_visibility "Visibility") TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_game_list_draft"(target_list uuid, is_draft boolean, next_visibility "Visibility") TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_game_rating"(game_id integer, game_slug text, rating integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_game_rating"(game_id integer, game_slug text, rating integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_library_visibility"(new_visibility "Visibility") TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_library_visibility"(new_visibility "Visibility") TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_library_visibility"(next_visibility text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_library_visibility"(next_visibility text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_list_item_mark"(target_list uuid, item_id uuid, mode text, colour text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_list_item_mark"(target_list uuid, item_id uuid, mode text, colour text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_list_item_note"(target_list uuid, item_id uuid, item_note text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_list_item_note"(target_list uuid, item_id uuid, item_note text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_privacy_scopes"(comment_scope text, visibility text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_privacy_scopes"(comment_scope text, visibility text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_profile_comment_scope"(new_scope text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_profile_comment_scope"(new_scope text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_profile_privacy"(private boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_profile_privacy"(private boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_steam_playing_visible"(visible boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_steam_playing_visible"(visible boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."set_twitch_live_visible"(visible boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_twitch_live_visible"(visible boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."shared_library_counts"(targets uuid[]) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."shared_library_counts"(targets uuid[]) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."taste_neighbours"(max_rows integer) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."taste_neighbours"(max_rows integer) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."tierlist_live_ids"(target_list uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."tierlist_live_ids"(target_list uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."tierlist_live_ids"(target_list uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."toggle_content_like"(target_type text, target_id uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."toggle_content_like"(target_type text, target_id uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."unblock_profile"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."unblock_profile"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."unfollow_profile"(target_profile uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."unfollow_profile"(target_profile uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_content_comment"(target_comment uuid, comment_body text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_content_comment"(target_comment uuid, comment_body text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_diary_entry"(entry_id uuid, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility "Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_time time without time zone) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_diary_entry"(entry_id uuid, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility "Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_time time without time zone) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_game_list"(target_list uuid, list_name text, list_description text, list_visibility "Visibility", list_ranked boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_game_list"(target_list uuid, list_name text, list_description text, list_visibility "Visibility", list_ranked boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_journey_details"(target_journey uuid, journey_status text, started date, finished date, copy uuid, is_replay boolean, is_mastered boolean, journey_difficulty text, journey_progress text, clear_copy boolean) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_journey_details"(target_journey uuid, journey_status text, started date, finished date, copy uuid, is_replay boolean, is_mastered boolean, journey_difficulty text, journey_progress text, clear_copy boolean) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_profile_comment"(target_comment uuid, comment_body text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_profile_comment"(target_comment uuid, comment_body text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_profile_drawer"(new_drawer text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_profile_drawer"(new_drawer text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_profile_settings"(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text, new_instagram_username text, new_twitter_username text, new_thought text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_profile_settings"(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text, new_instagram_username text, new_twitter_username text, new_thought text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."update_review"(review_id uuid, review_rating integer, review_content text, spoilers boolean, review_visibility "Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_review"(review_id uuid, review_rating integer, review_content text, spoilers boolean, review_visibility "Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."username_available"(candidate text) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."username_available"(candidate text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."username_available"(candidate text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."users_blocked"(first_user uuid, second_user uuid) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."valid_media_reference"(value text, owner uuid, prefix text) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."valid_media_reference"(value text, owner uuid, prefix text) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."valid_media_reference"(value text, owner uuid, prefix text) TO "uloggd_backend";

GRANT EXECUTE ON FUNCTION "public"."viewer_blocked_with"(other_user uuid) TO "uloggd_anon";

GRANT EXECUTE ON FUNCTION "public"."viewer_blocked_with"(other_user uuid) TO "uloggd_authenticated";

GRANT EXECUTE ON FUNCTION "public"."viewer_blocked_with"(other_user uuid) TO "uloggd_backend";
