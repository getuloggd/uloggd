-- Portable PostgreSQL 17 baseline. No provider auth, SQL IGDB cache or database HTTP.
-- Generated from the verified migrated fixture; preserves domain constraints, RLS and grants.
DO $roles$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_anon') THEN CREATE ROLE uloggd_anon NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_authenticated') THEN CREATE ROLE uloggd_authenticated NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='uloggd_backend') THEN CREATE ROLE uloggd_backend NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  EXECUTE format('GRANT uloggd_anon,uloggd_authenticated TO uloggd_backend');
  EXECUTE format('GRANT uloggd_backend TO %I',current_user);
END $roles$;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
GRANT USAGE ON SCHEMA extensions TO uloggd_anon,uloggd_authenticated,uloggd_backend;
--
-- PostgreSQL database dump
--


-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.11

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = on;

--
-- Name: private; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA private;


--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--



--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: uloggd_auth; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA uloggd_auth;


--
-- Name: AccountRole; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."AccountRole" AS ENUM (
    'USER',
    'MODERATOR',
    'ADMIN'
);


--
-- Name: GameStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."GameStatus" AS ENUM (
    'WISHLIST',
    'BACKLOG',
    'PLAYING',
    'COMPLETED',
    'DROPPED',
    'ON_HOLD'
);


--
-- Name: MineralKind; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."MineralKind" AS ENUM (
    'COPPER',
    'IRON',
    'GOLD',
    'EMERALD',
    'DIAMOND',
    'RUBY'
);


--
-- Name: ProfileImageKind; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ProfileImageKind" AS ENUM (
    'AVATAR',
    'BANNER'
);


--
-- Name: ReportReason; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ReportReason" AS ENUM (
    'HARASSMENT',
    'HATE_SPEECH',
    'SPAM',
    'IMPERSONATION',
    'SEXUAL_CONTENT',
    'CHILD_SAFETY',
    'SELF_HARM',
    'VIOLENCE',
    'PRIVACY',
    'OTHER'
);


--
-- Name: ReportStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ReportStatus" AS ENUM (
    'OPEN',
    'REVIEWING',
    'RESOLVED',
    'DISMISSED'
);


--
-- Name: Visibility; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."Visibility" AS ENUM (
    'PUBLIC',
    'FOLLOWERS',
    'PRIVATE'
);


--
-- Name: assert_moderation_target(uuid); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.assert_moderation_target(target_profile uuid) RETURNS public."AccountRole"
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: award_played_ids(uuid, integer); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.award_played_ids(owner_id uuid, award_year integer) RETURNS SETOF integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select igdb_id from public.diary_entries where profile_id=owner_id
    and open_since is null
    and played_on < make_date(award_year+1,1,1)
    and coalesce(ended_on,played_on) >= make_date(award_year,1,1)
  union select igdb_id from public.reviews where profile_id=owner_id and (
    started_on >= make_date(award_year,1,1) and started_on < make_date(award_year+1,1,1)
    or finished_on >= make_date(award_year,1,1) and finished_on < make_date(award_year+1,1,1))
  union select igdb_id from public.journeys where profile_id=owner_id and (
    started_on >= make_date(award_year,1,1) and started_on < make_date(award_year+1,1,1)
    or finished_on >= make_date(award_year,1,1) and finished_on < make_date(award_year+1,1,1))
$$;


--
-- Name: claim_push_jobs(integer); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.claim_push_jobs(batch_size integer DEFAULT 8) RETURNS TABLE(notification_id uuid, lease_token uuid, attempts smallint)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH selected AS (
    SELECT job.notification_id FROM private.push_outbox job
    WHERE job.attempts<12 AND job.available_at<=now()
      AND (job.state='pending' OR (job.state='processing' AND job.locked_until<now()))
    ORDER BY job.available_at,job.created_at LIMIT greatest(1,least(batch_size,16)) FOR UPDATE SKIP LOCKED
  )
  UPDATE private.push_outbox job SET state='processing',attempts=job.attempts+1,
    lease_token=pg_catalog.gen_random_uuid(),locked_until=now()+interval '120 seconds'
  FROM selected WHERE selected.notification_id=job.notification_id
  RETURNING job.notification_id,job.lease_token,job.attempts;
$$;


--
-- Name: claim_rate_limit(text, integer, interval); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.claim_rate_limit(action_name text, allowance integer, window_size interval) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: complete_push_job(uuid, uuid); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.complete_push_job(job_id uuid, token uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH completed AS (
    UPDATE private.push_outbox SET state='delivered',completed_at=now(),locked_until=NULL,lease_token=NULL,last_error_code=NULL
    WHERE notification_id=job_id AND lease_token=token AND state='processing' RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM completed);
$$;


--
-- Name: current_mfa_verified(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.current_mfa_verified() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT coalesce(current_setting('uloggd.mfa_verified', true) = 'true', false);
$$;


--
-- Name: current_profile_id(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.current_profile_id() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT nullif(current_setting('uloggd.profile_id', true), '')::uuid;
$$;


--
-- Name: dispatch_push(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.dispatch_push() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  INSERT INTO private.push_outbox(notification_id) VALUES(new.id) ON CONFLICT(notification_id) DO NOTHING;
  RETURN NULL;
END
$$;


--
-- Name: draw_mineral(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.draw_mineral() RETURNS public."MineralKind"
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  total integer;
  roll numeric;
  running integer := 0;
  band record;
begin
  select sum(rate.weight) into total from public.mineral_rates() as rate;
  roll := random() * total;
  for band in
    select rate.mineral, rate.weight
      from public.mineral_rates() as rate
     order by rate.rank
  loop
    running := running + band.weight;
    if roll < running then
      return band.mineral;
    end if;
  end loop;
  -- Only reachable if the roll lands exactly on the total, which `random()`
  -- excludes; the common mineral is the safe answer rather than a null.
  return 'COPPER';
end;
$$;


--
-- Name: fail_push_job(uuid, uuid, text); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.fail_push_job(job_id uuid, token uuid, code text) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH failed AS (
    UPDATE private.push_outbox SET state=CASE WHEN attempts>=12 THEN 'dead' ELSE 'pending' END,
      available_at=now()+least(3600,power(2,attempts)::integer*5)*interval '1 second',
      completed_at=CASE WHEN attempts>=12 THEN now() ELSE NULL END,
      last_error_code=CASE WHEN code IN ('delivery_failed','request_timeout','service_unavailable') THEN code ELSE 'delivery_failed' END,
      locked_until=NULL,lease_token=NULL
    WHERE notification_id=job_id AND lease_token=token AND state='processing' RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM failed);
$$;


--
-- Name: forget_award_social(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.forget_award_social() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.content_likes where content_type = 'award' and content_id = old.id;
  delete from public.content_comments where content_type = 'award' and content_id = old.id;
  delete from public.notifications where kind = 'award_like' and target_id = old.id;
  return old;
end;
$$;


--
-- Name: grant_level_minerals(uuid); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.grant_level_minerals(target uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  current_level integer;
  paid integer;
  step integer;
begin
  if target is null then return; end if;

  select standing.level into current_level
    from public.profile_level(target) as standing;
  if current_level is null or current_level < 2 then return; end if;

  select coalesce(max(g.level), 1) into paid
    from public.mineral_grants g
   where g.profile_id = target;
  if paid >= current_level then return; end if;

  -- Capped per call so a pathological gap cannot hold a write open while it
  -- rolls; the next activity settles the rest.
  for step in (paid + 1)..least(current_level, paid + 50) loop
    insert into public.mineral_grants (profile_id, level, mineral)
    values (target, step, private.draw_mineral())
    -- Another writer got there first. Its draw stands: re-rolling would let a
    -- caller retry a level until it liked the result.
    on conflict (profile_id, level) do nothing;
  end loop;
end;
$$;


--
-- Name: guard_draft(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.guard_draft() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.drafts where profile_id = new.profile_id) >= 200 then
      raise exception 'draft limit reached' using errcode = '53400';
    end if;
  elsif new.profile_id <> old.profile_id or new.kind <> old.kind
    or new.public_id <> old.public_id or new.id <> old.id then
    raise exception 'draft identity is immutable' using errcode = '22023';
  end if;
  perform private.claim_rate_limit('draft.save', 120, interval '10 minutes');
  new.updated_at := now();
  return new;
end;
$$;


--
-- Name: is_moderator(uuid); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.is_moderator(user_id uuid DEFAULT private.current_profile_id()) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
    from public.profiles
    where id = user_id and role in ('MODERATOR', 'ADMIN')
  );
$$;


--
-- Name: moderation_actor_role(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.moderation_actor_role() RETURNS public."AccountRole"
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select role from public.profiles where id = private.current_profile_id()
$$;


--
-- Name: prune_push_jobs(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.prune_push_jobs() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  UPDATE private.push_outbox SET state='dead',completed_at=now(),lease_token=NULL,locked_until=NULL,last_error_code='request_timeout'
  WHERE notification_id IN (SELECT notification_id FROM private.push_outbox WHERE state='processing' AND attempts>=12 AND locked_until<now() LIMIT 128 FOR UPDATE SKIP LOCKED);
  DELETE FROM private.push_outbox WHERE notification_id IN (
    SELECT notification_id FROM private.push_outbox WHERE state IN ('delivered','dead') AND completed_at<now()-interval '7 days' ORDER BY completed_at LIMIT 128 FOR UPDATE SKIP LOCKED
  );
END
$$;


--
-- Name: push_delivery_payload(uuid, uuid); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.push_delivery_payload(job_id uuid, token uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT jsonb_build_object(
    'notification',jsonb_build_object('id',n.id,'recipient_id',n.recipient_id,'actor_id',n.actor_id,'kind',n.kind,'target_id',n.target_id,'target_title',n.target_title),
    'recipient',jsonb_build_object('locale',recipient.locale),
    'actor',CASE WHEN actor.id IS NULL THEN NULL ELSE jsonb_build_object('username',actor.username,'display_name',actor.display_name,'avatar_url',actor.avatar_url) END,
    'subscriptions',coalesce((SELECT jsonb_agg(device) FROM (
      SELECT s.id,s.endpoint,s.p256dh,s.auth FROM public.push_subscriptions s WHERE s.profile_id=n.recipient_id ORDER BY s.created_at DESC LIMIT 32
    ) device),'[]'::jsonb)
  )
  FROM private.push_outbox job JOIN public.notifications n ON n.id=job.notification_id
  JOIN public.profiles recipient ON recipient.id=n.recipient_id LEFT JOIN public.profiles actor ON actor.id=n.actor_id
  WHERE job.notification_id=job_id AND job.lease_token=token AND job.state='processing' AND job.locked_until>now();
$$;


--
-- Name: rate_limit_comment(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.rate_limit_comment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.claim_rate_limit('comment', 15, interval '5 minutes');
  return new;
end;
$$;


--
-- Name: rate_limit_follow(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.rate_limit_follow() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- Counts the follow, not the unfollow: the notification fires on the way in,
  -- so a follow and unfollow loop is what this is for.
  perform private.claim_rate_limit('follow', 30, interval '5 minutes');
  return new;
end;
$$;


--
-- Name: rate_limit_like(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.rate_limit_like() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.claim_rate_limit('like', 60, interval '5 minutes');
  return new;
end;
$$;


--
-- Name: rate_limit_list(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.rate_limit_list() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- Hourly rather than by the minute: making lists is deliberate work, and
  -- nobody makes ten in an hour by hand.
  perform private.claim_rate_limit('list', 10, interval '1 hour');
  return new;
end;
$$;


--
-- Name: remove_expired_push_devices(uuid, uuid, uuid[]); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.remove_expired_push_devices(job_id uuid, token uuid, ids uuid[]) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  DELETE FROM public.push_subscriptions s USING private.push_outbox job,public.notifications n
  WHERE job.notification_id=job_id AND job.lease_token=token AND job.state='processing'
    AND n.id=job.notification_id AND s.profile_id=n.recipient_id AND s.id=ANY(ids);
$$;


--
-- Name: require_mfa_for_mutation(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.require_mfa_for_mutation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: settle_minerals_after_activity(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.settle_minerals_after_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare owner uuid;
begin
  begin
    for owner in
      select distinct profile_id from inserted where profile_id is not null
    loop
      perform private.grant_level_minerals(owner);
    end loop;
  exception when others then
    -- Deliberately silent. The grant is idempotent and the next write or
    -- wallet visit will settle it.
    null;
  end;
  return null;
end;
$$;


--
-- Name: settle_minerals_after_comment(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.settle_minerals_after_comment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare owner uuid;
begin
  begin
    for owner in
      select distinct author_id from inserted where author_id is not null
    loop
      perform private.grant_level_minerals(owner);
    end loop;
  exception when others then
    null;
  end;
  return null;
end;
$$;


--
-- Name: validate_game_award(); Type: FUNCTION; Schema: private; Owner: -
--

CREATE FUNCTION private.validate_game_award() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare c jsonb; n jsonb; nominated integer; allowed integer[]; ids text[] := '{}'; category_id text;
begin
  if tg_op='UPDATE' and (new.id<>old.id or new.profile_id<>old.profile_id or new.public_id<>old.public_id) then
    raise exception 'award identity is immutable' using errcode='22023';
  end if;
  if jsonb_typeof(new.categories)<>'array' or jsonb_array_length(new.categories) not between 1 and 30 then
    raise exception 'invalid categories' using errcode='22023';
  end if;
  if new.source='LIST' then
    if not exists(select 1 from public.game_lists where id=new.source_list_id and profile_id=new.profile_id) then
      raise exception 'source list unavailable' using errcode='22023';
    end if;
    select coalesce(array_agg(igdb_id),'{}') into allowed from public.game_list_items where list_id=new.source_list_id;
  elsif new.source='PLAYED_YEAR' then
    select coalesce(array_agg(igdb_id),'{}') into allowed from private.award_played_ids(new.profile_id,new.year) as played(igdb_id);
  end if;
  for c in select value from jsonb_array_elements(new.categories) loop
    category_id:=c->>'id';
    if jsonb_typeof(c)<>'object' or category_id is null or category_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or lower(category_id)=any(ids) or coalesce(char_length(trim(c->>'name')),0) not between 1 and 100
      or coalesce(jsonb_typeof(c->'name'),'')<>'string' or coalesce(jsonb_typeof(c->'description'),'')<>'string'
      or char_length(c->>'description')>1000 or coalesce(c->>'max_nominees','') !~ '^[0-9]+$'
      or (c->>'max_nominees')::numeric not between 1 and 20 or coalesce(jsonb_typeof(c->'nominees'),'')<>'array'
      or jsonb_typeof(c->'max_nominees')<>'number' or not(c ? 'winner') then
      raise exception 'invalid category' using errcode='22023';
    end if;
    ids:=array_append(ids,lower(category_id));
    if jsonb_array_length(c->'nominees')>(c->>'max_nominees')::integer
      or (new.status='PUBLISHED' and jsonb_array_length(c->'nominees')=0)
      or (select count(*)<>count(distinct value) from jsonb_array_elements(c->'nominees')) then
      raise exception 'invalid nominees' using errcode='22023';
    end if;
    for n in select value from jsonb_array_elements(c->'nominees') loop
      if jsonb_typeof(n)<>'number' or n::text !~ '^[0-9]+$' or n::text::numeric not between 1 and 2147483647 then
        raise exception 'invalid game id' using errcode='22023';
      end if;
      nominated:=n::text::integer;
      if new.source<>'CATALOG' and not(nominated=any(allowed)) then
        raise exception 'game outside eligibility' using errcode='22023';
      end if;
    end loop;
    if c->'winner'<>'null'::jsonb and (jsonb_typeof(c->'winner')<>'number' or not(c->'nominees' @> jsonb_build_array(c->'winner'))) then
      raise exception 'winner must be nominated' using errcode='22023';
    end if;
  end loop;
  if tg_op='INSERT' then
    perform private.claim_rate_limit('award.create',20,interval '1 hour');
    new.version:=1;
  else
    perform private.claim_rate_limit('award.update',120,interval '10 minutes');
    new.version:=old.version+1;
  end if;
  new.updated_at:=now();
  return new;
end $_$;


--
-- Name: abandon_play_session(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.abandon_play_session(session uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: game_list_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_list_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    list_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug character varying(255) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    note character varying(300),
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    mark_mode text,
    mark_color text,
    CONSTRAINT game_list_items_mark_color_check CHECK (((mark_color IS NULL) OR (mark_color = ANY (ARRAY['RED'::text, 'ORANGE'::text, 'YELLOW'::text, 'GREEN'::text, 'CYAN'::text, 'BLUE'::text, 'PURPLE'::text, 'PINK'::text, 'NEUTRAL'::text])) OR (mark_color ~ '^#[0-9a-f]{6}$'::text))),
    CONSTRAINT game_list_items_mark_mode_check CHECK (((mark_mode IS NULL) OR (mark_mode = ANY (ARRAY['COLOR'::text, 'DIM'::text])))),
    CONSTRAINT game_list_items_mark_pair_check CHECK (((mark_color IS NULL) OR (mark_mode = 'COLOR'::text)))
);


--
-- Name: add_game_to_list(uuid, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.add_game_to_list(target_list uuid, game_id integer, game_slug text) RETURNS public.game_list_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: diary_entry_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diary_entry_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entry_id uuid NOT NULL,
    profile_id uuid NOT NULL,
    kind text NOT NULL,
    body character varying(500),
    marker character varying(80),
    screenshot_id uuid,
    at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT diary_entry_events_body_check CHECK (((body IS NULL) OR ((char_length((body)::text) >= 1) AND (char_length((body)::text) <= 500)))),
    CONSTRAINT diary_entry_events_kind_check CHECK ((kind = ANY (ARRAY['NOTE'::text, 'SHOT'::text, 'PROGRESS'::text, 'STOP'::text]))),
    CONSTRAINT diary_entry_events_marker_check CHECK (((marker IS NULL) OR ((char_length((marker)::text) >= 1) AND (char_length((marker)::text) <= 80)))),
    CONSTRAINT diary_entry_events_payload_check CHECK ((((kind = 'NOTE'::text) AND (body IS NOT NULL)) OR ((kind = 'STOP'::text) AND (body IS NOT NULL)) OR ((kind = 'PROGRESS'::text) AND (marker IS NOT NULL)) OR ((kind = 'SHOT'::text) AND (screenshot_id IS NOT NULL))))
);


--
-- Name: add_play_event(uuid, text, text, text, uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.add_play_event(session uuid, event_kind text, event_body text DEFAULT NULL::text, event_marker text DEFAULT NULL::text, shot uuid DEFAULT NULL::uuid, happened_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS public.diary_entry_events
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: adopt_twitch_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adopt_twitch_identity() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: award_eligible_games(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.award_eligible_games(target uuid) RETURNS TABLE(igdb_id integer, game_slug text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end $$;


--
-- Name: block_profile(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.block_profile(target_profile uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: bulk_delete_diary_days(integer, date[], uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.bulk_delete_diary_days(game_id integer, days date[], entry_journey uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: bulk_save_diary_days(integer, text, date[], uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.bulk_save_diary_days(game_id integer, game_slug text, days date[], entry_journey uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: cancel_follow_request(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cancel_follow_request(target_profile uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  delete from public.follow_requests
  where requester_id = private.current_profile_id() and target_id = target_profile;
  return true;
end;
$$;


--
-- Name: change_username(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.change_username(candidate text) RETURNS TABLE(username text, changed_at timestamp with time zone, next_change_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;


--
-- Name: claim_api_rate_limit(uuid, text, integer, interval); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_api_rate_limit(key_ref uuid, bucket_name text, allowance integer, window_size interval) RETURNS TABLE(allowed boolean, remaining integer, reset_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  used integer;
  oldest timestamptz;
begin
  -- Held for the rest of the transaction so two requests racing each other
  -- cannot both read one short of the ceiling and both write.
  perform 1 from public.api_keys where id = key_ref for update;

  delete from private.api_rate_events e
   where e.key_id = key_ref
     and e.bucket = bucket_name
     and e.created_at <= clock_timestamp() - window_size;

  select count(*), min(e.created_at) into used, oldest
    from private.api_rate_events e
   where e.key_id = key_ref and e.bucket = bucket_name;

  if used >= allowance then
    return query select false, 0, oldest + window_size;
    return;
  end if;

  insert into private.api_rate_events (key_id, bucket)
  values (key_ref, bucket_name);

  return query select
    true,
    allowance - used - 1,
    coalesce(oldest, clock_timestamp()) + window_size;
end;
$$;


--
-- Name: claim_level_minerals(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_level_minerals() RETURNS TABLE(level integer, mineral public."MineralKind")
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: claim_profile_image_change(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_profile_image_change(image_kind text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: claim_username(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_username(candidate text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;


--
-- Name: cleanup_screenshot_notifications(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_screenshot_notifications() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.notifications where
    (kind = 'screenshot_like' and target_id = old.id)
    or (kind in ('screenshot_comment', 'screenshot_comment_like') and target_id in (
      select id from public.content_comments where content_type = 'screenshot' and content_id = old.id
    ));
  delete from public.content_likes where
    (content_type = 'screenshot' and content_id = old.id)
    or (content_type = 'content_comment' and content_id in (
      select id from public.content_comments where content_type = 'screenshot' and content_id = old.id
    ));
  delete from public.content_comments where content_type = 'screenshot' and content_id = old.id;
  return old;
end;
$$;


--
-- Name: new_public_id(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.new_public_id(size integer DEFAULT 10) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
declare entropy bytea := extensions.gen_random_bytes(size);
declare result text := '';
declare position integer;
begin
  if size not between 8 and 24 then
    raise exception 'invalid public id size' using errcode = '22023';
  end if;
  for position in 0..size - 1 loop
    result := result || substr(alphabet, (get_byte(entropy, position) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end;
$$;


--
-- Name: diary_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diary_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug character varying(255) NOT NULL,
    played_on date DEFAULT CURRENT_DATE NOT NULL,
    minutes integer,
    note character varying(1000),
    contains_spoilers boolean DEFAULT false NOT NULL,
    visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility" NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    ended_on date,
    marks_start boolean DEFAULT false NOT NULL,
    marks_finish boolean DEFAULT false NOT NULL,
    journey_id uuid,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    comments_scope text DEFAULT 'EVERYONE'::text NOT NULL,
    started_at time(0) without time zone,
    sensitive boolean DEFAULT false NOT NULL,
    sensitive_detected boolean DEFAULT false NOT NULL,
    open_since timestamp with time zone,
    CONSTRAINT diary_entries_comments_scope_check CHECK ((comments_scope = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text, 'NOBODY'::text]))),
    CONSTRAINT diary_entries_game_check CHECK (((igdb_id > 0) AND ((char_length(TRIM(BOTH FROM game_slug)) >= 1) AND (char_length(TRIM(BOTH FROM game_slug)) <= 255)))),
    CONSTRAINT diary_entries_minutes_check CHECK (((minutes IS NULL) OR ((minutes >= 0) AND (minutes <= 100000)))),
    CONSTRAINT diary_entries_note_check CHECK (((note IS NULL) OR (char_length((note)::text) <= 1000))),
    CONSTRAINT diary_entries_range_check CHECK (((ended_on IS NULL) OR (ended_on >= played_on)))
);


--
-- Name: COLUMN diary_entries.sensitive; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.diary_entries.sensitive IS 'Cover the entry images until the reader asks for them. Separate from contains_spoilers, which is about a story rather than about who should see the pictures.';


--
-- Name: close_play_session(uuid, integer, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_play_session(session uuid, session_minutes integer DEFAULT NULL::integer, session_note text DEFAULT NULL::text, finished boolean DEFAULT NULL::boolean) RETURNS public.diary_entries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: commit_backloggd_import(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.commit_backloggd_import(import_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;


--
-- Name: connect_steam(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.connect_steam(target uuid, steam_id text, persona text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare cleaned_id text;
begin
  cleaned_id := nullif(btrim(coalesce(steam_id, '')), '');
  -- A SteamID64 is 17 digits and always will be: the format is a fixed-width
  -- packing of universe, type and account number, not a counter that grows.
  if cleaned_id is null or cleaned_id !~ '^[0-9]{17}$' then
    raise exception 'invalid steam id' using errcode = '22023';
  end if;

  update public.profiles
     set steam_id = cleaned_id,
         -- Nullable on purpose. The display name comes from the Steam Web API,
         -- which needs a key the deployment may not have; without it the link
         -- still works and the profile simply shows the numeric id.
         steam_username = nullif(btrim(coalesce(persona, '')), '')
   where id = target;
exception
  when unique_violation then
    raise exception 'steam account already linked' using errcode = '23505';
end;
$_$;


--
-- Name: connect_twitch(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.connect_twitch(target uuid, handle text, channel_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare cleaned text;
begin
  cleaned := nullif(trim(both '@' from btrim(coalesce(handle, ''))), '');
  if cleaned is null or cleaned !~ '^[A-Za-z0-9_]{4,25}$' then
    raise exception 'invalid twitch username' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(channel_id, '')), '') is null then
    raise exception 'twitch channel id is required' using errcode = '22023';
  end if;

  update public.profiles
     set twitch_username = cleaned,
         twitch_user_id = btrim(channel_id)
   where id = target;
exception
  -- Its own code, so the route can say "that channel is on another account"
  -- instead of "something went wrong". Somebody hitting this has usually
  -- forgotten which uloggd account they linked it to, and a generic failure
  -- gives them nothing to act on.
  when unique_violation then
    raise exception 'twitch channel already linked' using errcode = '23505';
end;
$_$;


--
-- Name: content_comments_owner(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.content_comments_owner(target_type text, target_id uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case target_type
    when 'list' then (select profile_id from public.game_lists where id = target_id)
    when 'review' then (select profile_id from public.reviews where id = target_id)
    when 'screenshot' then (select profile_id from public.screenshots where id = target_id)
    when 'diary' then (select profile_id from public.diary_entries where id = target_id)
    when 'award' then (select profile_id from public.game_awards where id = target_id)
  end
$$;


--
-- Name: content_comments_scope(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.content_comments_scope(target_type text, target_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case target_type
    when 'list' then (select comments_scope from public.game_lists where id = target_id)
    when 'review' then 'EVERYONE'::text
    when 'screenshot' then (select comments_scope from public.screenshots where id = target_id)
    when 'diary' then (select comments_scope from public.diary_entries where id = target_id)
    when 'award' then 'EVERYONE'::text
  end
$$;


--
-- Name: content_comments_visible(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.content_comments_visible(target_type text, target_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: create_api_key(text, text[], timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_api_key(key_name text, key_scopes text[] DEFAULT '{}'::text[], key_expires timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS TABLE(id uuid, token text, prefix text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: content_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    content_type text NOT NULL,
    content_id uuid NOT NULL,
    author_id uuid NOT NULL,
    parent_id uuid,
    body character varying(500) NOT NULL,
    deleted_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    CONSTRAINT content_comments_body_check CHECK ((((deleted_at IS NOT NULL) AND ((body)::text = ''::text)) OR ((deleted_at IS NULL) AND ((char_length(TRIM(BOTH FROM body)) >= 1) AND (char_length(TRIM(BOTH FROM body)) <= 500))))),
    CONSTRAINT content_comments_type_check CHECK ((content_type = ANY (ARRAY['list'::text, 'review'::text, 'screenshot'::text, 'diary'::text, 'award'::text])))
);


--
-- Name: create_content_comment(text, uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid DEFAULT NULL::uuid) RETURNS public.content_comments
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: game_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_lists (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    description character varying(500),
    visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility" NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    comments_scope text DEFAULT 'EVERYONE'::text NOT NULL,
    ranked boolean DEFAULT false NOT NULL,
    kind text DEFAULT 'COLLECTION'::text NOT NULL,
    draft boolean DEFAULT false NOT NULL,
    CONSTRAINT game_lists_comments_scope_check CHECK ((comments_scope = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text, 'NOBODY'::text]))),
    CONSTRAINT game_lists_draft_private CHECK (((NOT draft) OR (visibility = 'PRIVATE'::public."Visibility"))),
    CONSTRAINT game_lists_kind_check CHECK ((kind = ANY (ARRAY['COLLECTION'::text, 'TIERLIST'::text]))),
    CONSTRAINT game_lists_public_id_format CHECK ((public_id ~ '^[23456789A-HJ-NP-Za-km-z]{10}$'::text))
);


--
-- Name: create_game_list(text, text, public."Visibility", boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_game_list(list_name text, list_description text DEFAULT NULL::text, list_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", list_ranked boolean DEFAULT false, list_kind text DEFAULT 'COLLECTION'::text) RETURNS public.game_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: journeys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.journeys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug character varying(255) NOT NULL,
    title character varying(80) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    status text,
    started_on date,
    finished_on date,
    library_entry_id uuid,
    replay boolean,
    mastered boolean,
    difficulty character varying(60),
    progress character varying(160),
    CONSTRAINT journeys_game_check CHECK (((igdb_id > 0) AND ((char_length(TRIM(BOTH FROM game_slug)) >= 1) AND (char_length(TRIM(BOTH FROM game_slug)) <= 255)))),
    CONSTRAINT journeys_range_check CHECK (((finished_on IS NULL) OR (started_on IS NULL) OR (finished_on >= started_on))),
    CONSTRAINT journeys_status_check CHECK (((status IS NULL) OR (status = ANY (ARRAY['PLANNED'::text, 'PLAYING'::text, 'COMPLETED'::text, 'DROPPED'::text, 'ON_HOLD'::text])))),
    CONSTRAINT journeys_title_check CHECK (((char_length(TRIM(BOTH FROM title)) >= 1) AND (char_length(TRIM(BOTH FROM title)) <= 80)))
);


--
-- Name: create_journey(integer, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_journey(game_id integer, game_slug text, journey_title text) RETURNS public.journeys
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: profile_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body character varying(500) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    parent_id uuid,
    deleted_at timestamp(6) with time zone,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    CONSTRAINT profile_comments_body_check CHECK ((((deleted_at IS NOT NULL) AND ((body)::text = ''::text)) OR ((deleted_at IS NULL) AND ((char_length(TRIM(BOTH FROM body)) >= 1) AND (char_length(TRIM(BOTH FROM body)) <= 500)))))
);


--
-- Name: create_profile_comment(uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_profile_comment(target_profile uuid, comment_body text, parent_comment uuid DEFAULT NULL::uuid) RETURNS public.profile_comments
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug character varying(255) NOT NULL,
    rating integer,
    content text,
    contains_spoilers boolean DEFAULT false NOT NULL,
    visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility" NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    title character varying(80),
    rating_mode character varying(24) DEFAULT 'stars_5'::character varying NOT NULL,
    recommended boolean,
    mastered boolean DEFAULT false NOT NULL,
    replay boolean DEFAULT false NOT NULL,
    started_on date,
    finished_on date,
    platform character varying(80),
    aspect_ratings jsonb DEFAULT '[]'::jsonb NOT NULL,
    journey_id uuid,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    comments_scope text DEFAULT 'EVERYONE'::text NOT NULL,
    CONSTRAINT reviews_aspects_check CHECK (((jsonb_typeof(aspect_ratings) = 'array'::text) AND (jsonb_array_length(aspect_ratings) <= 8))),
    CONSTRAINT reviews_comments_scope_check CHECK ((comments_scope = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text, 'NOBODY'::text]))),
    CONSTRAINT reviews_dates_check CHECK (((started_on IS NULL) OR (finished_on IS NULL) OR (finished_on >= started_on))),
    CONSTRAINT reviews_public_id_format CHECK ((public_id ~ '^[23456789A-HJ-NP-Za-km-z]{10}$'::text)),
    CONSTRAINT reviews_rating_check CHECK (((rating IS NULL) OR ((rating >= 0) AND (rating <= 100)))),
    CONSTRAINT reviews_rating_mode_check CHECK (((rating_mode)::text = ANY (ARRAY[('stars_5'::character varying)::text, ('level_5'::character varying)::text, ('score_10'::character varying)::text, ('score_100'::character varying)::text, ('recommend'::character varying)::text])))
);


--
-- Name: create_review(integer, text, integer, text, boolean, public."Visibility", text, text, boolean, boolean, boolean, date, date, text, jsonb, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_review(game_id integer, game_slug text, review_rating integer DEFAULT NULL::integer, review_content text DEFAULT NULL::text, spoilers boolean DEFAULT false, review_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", review_title text DEFAULT NULL::text, review_rating_mode text DEFAULT 'stars_5'::text, review_recommended boolean DEFAULT NULL::boolean, review_mastered boolean DEFAULT false, review_replay boolean DEFAULT false, review_started_on date DEFAULT NULL::date, review_finished_on date DEFAULT NULL::date, review_platform text DEFAULT NULL::text, review_aspects jsonb DEFAULT '[]'::jsonb, review_journey uuid DEFAULT NULL::uuid) RETURNS public.reviews
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: delete_content_comment(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_content_comment(target_comment uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: delete_diary_entry(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_diary_entry(entry_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.diary_entries where id = entry_id and profile_id = private.current_profile_id();
  removed := found; return removed;
end; $$;


--
-- Name: delete_game_list(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_game_list(target_list uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.game_lists where id = target_list and profile_id = private.current_profile_id();
  removed := found; return removed;
end; $$;


--
-- Name: delete_journey(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_journey(target_journey uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.journeys where id = target_journey and profile_id = private.current_profile_id();
  removed := found;
  return removed;
end;
$$;


--
-- Name: delete_library_entry(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_library_entry(entry uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: delete_profile_comment(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_profile_comment(target_comment uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: delete_review(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_review(review_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end; $$;


--
-- Name: diary_entry_visible(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.diary_entry_visible(target_entry uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: disconnect_steam(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.disconnect_steam() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles
     set steam_id = null,
         steam_username = null
   where id = private.current_profile_id();
end;
$$;


--
-- Name: disconnect_twitch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.disconnect_twitch() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles
     set twitch_username = null,
         twitch_user_id = null
   where id = private.current_profile_id();
end;
$$;


--
-- Name: enqueue_old_media(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enqueue_old_media() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare owner uuid; candidate text;
begin
 owner := (to_jsonb(old)->>(case when tg_table_name='profiles' then 'id' else 'profile_id' end))::uuid;
 for candidate in select jsonb_extract_path_text(to_jsonb(old), v) from unnest(tg_argv) v loop
   if candidate is not null and public.valid_media_reference(candidate, owner, '(avatars|banners|screenshots|journal)') and candidate !~ '^https://' then
     insert into public.media_delete_queue(storage_key,profile_id) values(candidate,owner) on conflict do nothing;
   end if;
 end loop;
 return null;
end $$;


--
-- Name: erase_account_data(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.erase_account_data(category text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: export_account_data(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.export_account_data() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: folder_has_visible_list(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.folder_has_visible_list(target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: game_award_visible(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.game_award_visible(target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select coalesce(private.current_profile_id()=a.profile_id,false) or (
    a.status='PUBLISHED' and public.profile_visible(a.profile_id)
    and not exists(select 1 from public.profile_moderation_state state
      where state.profile_id=a.profile_id and (state.banned_until is null or state.banned_until>now()))
    and (a.visibility='PUBLIC' or (a.visibility='FOLLOWERS' and exists (
      select 1 from public.follows where follower_id=private.current_profile_id() and following_id=a.profile_id
    )))
  ) from public.game_awards a where a.id=target),false)
$$;


--
-- Name: get_community_game_ratings(integer[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_community_game_ratings(game_ids integer[]) RETURNS TABLE(igdb_id integer, rating integer, rating_count bigint, weighted_rating integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with rated as (
    select game.igdb_id, game.quick_rating
    from public.user_games game
    where game.quick_rating is not null
      and not exists (
        select 1
        from public.profile_moderation_state moderation
        where moderation.profile_id = game.profile_id
          and (moderation.banned_until is null
               or moderation.banned_until > now())
      )
  ),
  -- The mean of the game means, over the whole catalogue rather than over the
  -- games being asked about: a baseline that moved with the question would
  -- make two pages disagree about the same game.
  baseline as (
    select avg(game_mean) as centre from (
      select avg(quick_rating) as game_mean from rated group by igdb_id
    ) means
  )
  select
    asked.igdb_id,
    round(avg(asked.quick_rating))::integer,
    count(*)::bigint,
    round(
      (count(*)::numeric / (count(*) + 10))
        * avg(asked.quick_rating)
      + (10::numeric / (count(*) + 10))
        * coalesce((select centre from baseline), avg(asked.quick_rating))
    )::integer
  from rated asked
  where asked.igdb_id = any(coalesce(game_ids, '{}'::integer[]))
    and cardinality(coalesce(game_ids, '{}'::integer[])) <= 200
  group by asked.igdb_id
$$;


--
-- Name: get_content_comment_counts(text, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[]) RETURNS TABLE(content_id uuid, comment_count bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select ids.id, count(comment.id)::bigint
  from unnest(target_ids) as ids(id)
  left join public.content_comments comment
    on comment.content_type = target_type
   and comment.content_id = ids.id
   and comment.deleted_at is null
   and public.content_comments_visible(target_type, ids.id)
  group by ids.id
$$;


--
-- Name: FUNCTION get_content_comment_counts(target_type text, target_ids uuid[]); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[]) IS 'Comment counts for a batch of posts, for feeds. Mirrors the visibility of get_content_comments and excludes deleted rows.';


--
-- Name: get_content_comments(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_content_comments(target_type text, target_id uuid) RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: get_content_likes(text, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_content_likes(target_type text, target_ids uuid[]) RETURNS TABLE(content_id uuid, like_count bigint, liked_by_viewer boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select ids.id, count(likes.profile_id)::bigint,
    coalesce(bool_or(likes.profile_id = private.current_profile_id()), false)
  from unnest(target_ids) as ids(id)
  left join public.content_likes likes
    on likes.content_type = target_type and likes.content_id = ids.id
  group by ids.id
$$;


--
-- Name: get_list_preview_items(uuid[], integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_list_preview_items(target_lists uuid[], items_per_list integer DEFAULT 5) RETURNS TABLE(list_id uuid, igdb_id integer, item_position integer, item_count bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with ranked as (
    select
      item.list_id,
      item.igdb_id,
      item.position,
      count(*) over (partition by item.list_id) as item_count,
      row_number() over (
        partition by item.list_id
        order by item.position, item.id
      ) as item_rank
    from public.game_list_items as item
    where item.list_id = any(target_lists)
  )
  select ranked.list_id, ranked.igdb_id, ranked.position as item_position, ranked.item_count
  from ranked
  where ranked.item_rank <= greatest(1, least(items_per_list, 20))
  order by ranked.list_id, ranked.position;
$$;


--
-- Name: get_profile_block_state(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_profile_block_state(target_profile uuid) RETURNS TABLE(viewer_blocked boolean, blocked_by_target boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select
    exists(select 1 from public.blocks where blocker_id = private.current_profile_id() and blocked_id = target_profile),
    exists(select 1 from public.blocks where blocker_id = target_profile and blocked_id = private.current_profile_id())
$$;


--
-- Name: get_profile_comment_threads(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_profile_comment_threads(target_profile uuid, root_limit integer DEFAULT 30) RETURNS SETOF public.profile_comments
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with recursive roots as (
    select comment.*
    from public.profile_comments comment
    where comment.profile_id = target_profile
      and comment.parent_id is null
    order by comment.created_at desc
    limit least(greatest(root_limit, 1), 50)
  ), thread as (
    select root.* from roots root
    union all
    select reply.*
    from public.profile_comments reply
    join thread parent on parent.id = reply.parent_id
  )
  select * from thread
$$;


--
-- Name: get_review_workspace_index(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_review_workspace_index(target_profile uuid) RETURNS TABLE(entry_kind text, igdb_id integer, game_slug text, entry_count bigint, rated_count bigint, rating_sum bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select
    'review'::text as entry_kind,
    review.igdb_id,
    min(review.game_slug)::text as game_slug,
    count(*)::bigint as entry_count,
    count(review.rating)::bigint as rated_count,
    coalesce(sum(review.rating), 0)::bigint as rating_sum
  from public.reviews as review
  where review.profile_id = target_profile
  group by review.igdb_id

  union all

  select
    'diary'::text as entry_kind,
    diary.igdb_id,
    min(diary.game_slug)::text as game_slug,
    count(*)::bigint as entry_count,
    0::bigint as rated_count,
    0::bigint as rating_sum
  from public.diary_entries as diary
  where diary.profile_id = target_profile
  group by diary.igdb_id;
$$;


--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;


--
-- Name: is_recent_mutual_follow(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_recent_mutual_follow(target_profile uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: journey_overview(uuid, integer, integer, integer, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.journey_overview(owner uuid, game_id integer DEFAULT NULL::integer, page_limit integer DEFAULT 24, page_offset integer DEFAULT 0, target uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, public_id text, igdb_id integer, game_slug character varying, title character varying, status text, started_on date, finished_on date, replay boolean, mastered boolean, difficulty character varying, progress character varying, created_at timestamp with time zone, updated_at timestamp with time zone, minutes bigint, sessions bigint, last_played date, review_public_id text, review_rating integer, copy_id uuid, copy_platform_id integer, copy_platform_name character varying, copy_storefront text, copy_ownership text, copy_medium text, copy_edition character varying)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: last_stop(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.last_stop(run uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(event.body, event.marker)
  from public.diary_entry_events event
  join public.diary_entries entry on entry.id = event.entry_id
  where entry.journey_id = run
    and entry.profile_id = private.current_profile_id()
    and entry.open_since is null
    and event.kind in ('STOP', 'PROGRESS')
  order by event.at desc, event.created_at desc
  limit 1
$$;


--
-- Name: list_own_identities(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_own_identities() RETURNS TABLE(provider text, email text, created_at timestamp with time zone, last_sign_in_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN a.provider_id='credential' THEN 'email' ELSE a.provider_id END,
    coalesce(a.provider_email,u.email),a.created_at::timestamptz,a.last_sign_in_at
  FROM uloggd_auth.account a JOIN uloggd_auth."user" u ON u.id=a.user_id
  WHERE a.user_id=private.current_profile_id()
  ORDER BY a.last_sign_in_at DESC NULLS LAST,a.created_at;
$$;


--
-- Name: list_own_sessions(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_own_sessions() RETURNS TABLE(id uuid, created_at timestamp with time zone, refreshed_at timestamp with time zone, user_agent text, ip text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT s.id,s.created_at::timestamptz,s.updated_at::timestamptz,s.user_agent,s.ip_address
  FROM uloggd_auth.session s WHERE s.user_id=private.current_profile_id() AND s.expires_at>now()
  ORDER BY s.updated_at DESC;
$$;


--
-- Name: live_award_categories(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.live_award_categories(target uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare a public.game_awards; allowed integer[]; c jsonb; nominees jsonb; result jsonb := '[]';
begin
  select * into a from public.game_awards where id=target;
  if not found or not public.game_award_visible(target) then
    raise exception 'award not found' using errcode='P0002';
  end if;
  if a.source='CATALOG' then return a.categories; end if;
  if a.source='LIST' then
    select coalesce(array_agg(item.igdb_id),'{}') into allowed from public.game_list_items item
      join public.game_lists l on l.id=item.list_id where l.id=a.source_list_id and l.profile_id=a.profile_id;
  else
    select coalesce(array_agg(igdb_id),'{}') into allowed from private.award_played_ids(a.profile_id,a.year) as played(igdb_id);
  end if;
  for c in select value from jsonb_array_elements(a.categories) loop
    select coalesce(jsonb_agg(value order by position),'[]') into nominees
      from jsonb_array_elements(c->'nominees') with ordinality as chosen(value,position)
      where value::text::integer=any(allowed);
    result:=result || jsonb_build_array(c || jsonb_build_object('nominees',nominees,'winner',
      case when nominees @> jsonb_build_array(c->'winner') then c->'winner' else 'null'::jsonb end));
  end loop;
  return result;
end $$;


--
-- Name: mark_all_notifications_read(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_all_notifications_read() RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  update public.notifications
  set read_at = now()
  where recipient_id = private.current_profile_id() and read_at is null
$$;


--
-- Name: mark_diary_sensitive(uuid, boolean, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_diary_sensitive(entry uuid, value boolean, detected boolean DEFAULT false) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: media_is_referenced(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.media_is_referenced(key text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
$$;


--
-- Name: mineral_rates(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mineral_rates() RETURNS TABLE(mineral public."MineralKind", weight integer, rank integer)
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  values
    ('COPPER'::public."MineralKind", 450, 1),
    ('IRON'::public."MineralKind", 270, 2),
    ('GOLD'::public."MineralKind", 150, 3),
    ('EMERALD'::public."MineralKind", 80, 4),
    ('DIAMOND'::public."MineralKind", 48, 5),
    ('RUBY'::public."MineralKind", 2, 6)
$$;


--
-- Name: moderate_content_comment(uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderate_content_comment(target_comment uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: moderate_post(text, uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderate_post(post_kind text, target_post uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: moderate_profile(uuid, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderate_profile(target_profile uuid, moderation_action text, reason text DEFAULT NULL::text, duration_days integer DEFAULT NULL::integer) RETURNS TABLE(verified boolean, banned boolean, banned_until timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: moderate_profile_comment(uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderate_profile_comment(target_comment uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reporter_id uuid NOT NULL,
    target_profile_id uuid,
    content_type character varying(40),
    content_id uuid,
    reason public."ReportReason" NOT NULL,
    details character varying(1000),
    status public."ReportStatus" DEFAULT 'OPEN'::public."ReportStatus" NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    reviewed_by uuid,
    moderator_note character varying(1000),
    reviewed_at timestamp(6) with time zone
);


--
-- Name: moderate_report(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderate_report(target_report uuid, next_status text, note text DEFAULT NULL::text) RETURNS public.reports
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: moderate_screenshot(uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderate_screenshot(target_screenshot uuid, reason text DEFAULT NULL::text, target_report uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: moderation_account_content(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderation_account_content(target_profile uuid, max_rows integer DEFAULT 24) RETURNS TABLE(kind text, id uuid, body text, context text, created_at timestamp with time zone, removed boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select written.kind, written.id, written.body, written.context,
         written.created_at, written.removed
  from (
    select
      'REVIEW'::text as kind,
      review.id,
      coalesce(nullif(review.title, ''), review.content, '')::text as body,
      review.game_slug::text as context,
      review.created_at::timestamptz as created_at,
      false as removed
    from public.reviews review
    where review.profile_id = target_profile
    union all
    select
      'DIARY'::text,
      entry.id,
      coalesce(entry.note, '')::text,
      entry.game_slug::text,
      entry.created_at::timestamptz,
      false
    from public.diary_entries entry
    where entry.profile_id = target_profile
    union all
    select
      'LIST'::text,
      list.id,
      list.name::text,
      coalesce(list.description, '')::text,
      list.created_at::timestamptz,
      false
    from public.game_lists list
    where list.profile_id = target_profile
    union all
    select
      'PROFILE_COMMENT'::text,
      comment.id,
      comment.body::text,
      coalesce('@' || wall.username, '')::text,
      comment.created_at::timestamptz,
      comment.deleted_at is not null
    from public.profile_comments comment
    join public.profiles wall on wall.id = comment.profile_id
    where comment.author_id = target_profile
    union all
    select
      'CONTENT_COMMENT'::text,
      comment.id,
      comment.body::text,
      comment.content_type::text,
      comment.created_at::timestamptz,
      comment.deleted_at is not null
    from public.content_comments comment
    where comment.author_id = target_profile
    union all
    select
      'SCREENSHOT'::text,
      shot.id,
      coalesce(shot.description, '')::text,
      shot.game_slug::text,
      shot.created_at::timestamptz,
      shot.deleted_at is not null
    from public.screenshots shot
    where shot.profile_id = target_profile
  ) written
  where (select private.is_moderator())
  order by written.created_at desc
  limit least(greatest(coalesce(max_rows, 24), 1), 50)
$$;


--
-- Name: moderation_profiles(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderation_profiles(ids uuid[]) RETURNS TABLE(id uuid, username text, display_name text, avatar_url text, role public."AccountRole", verified boolean, created_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.id, p.username::text, p.display_name::text, p.avatar_url::text,
    p.role, p.verified, p.created_at
  from public.profiles p
  where (select private.is_moderator())
    and p.id = any(coalesce(ids, '{}'::uuid[]))
$$;


--
-- Name: moderation_search_accounts(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.moderation_search_accounts(term text) RETURNS TABLE(id uuid, username text, display_name text, avatar_url text, role public."AccountRole", verified boolean, created_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.id, p.username::text, p.display_name::text, p.avatar_url::text,
    p.role, p.verified, p.created_at
  from public.profiles p
  where (select private.is_moderator())
    and length(btrim(coalesce(term, ''))) >= 2
    -- `like` metacharacters in the term are escaped rather than stripped, so a
    -- search for a name containing an underscore matches that name instead of
    -- silently matching everything.
    and (
      p.username ilike '%' || replace(replace(replace(btrim(term), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      or p.display_name ilike '%' || replace(replace(replace(btrim(term), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    )
  order by p.created_at desc
  limit 20
$$;


--
-- Name: move_list_item(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.move_list_item(target_list uuid, item_id uuid, direction text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: normalize_comment_body(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.normalize_comment_body(comment_body text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare clean_body text;
begin
  clean_body := replace(
    replace(coalesce(comment_body, ''), chr(13) || chr(10), chr(10)),
    chr(13),
    chr(10)
  );
  clean_body := btrim(clean_body, E' \t\n\r');

  if char_length(clean_body) not between 1 and 500
    or regexp_replace(clean_body, E'[\t\n]', '', 'g') ~ '[[:cntrl:]]' then
    raise exception 'invalid comment' using errcode = '22023';
  end if;

  return clean_body;
end;
$$;


--
-- Name: notification_preference_enabled(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notification_preference_enabled(owner_id uuid, preference_kind text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case preference_kind
    when 'follow' then coalesce(p.follows_enabled, true)
    when 'review_like' then coalesce(p.review_likes_enabled, true)
    when 'list_like' then coalesce(p.list_likes_enabled, true)
    when 'award_like' then coalesce(p.list_likes_enabled, true)
    when 'journal_like' then coalesce(p.journal_likes_enabled, true)
    when 'profile_comment' then coalesce(p.comments_enabled, true)
    when 'profile_comment_like' then coalesce(p.comments_enabled, true)
    when 'post_comment' then coalesce(p.comments_enabled, true)
    when 'post_comment_like' then coalesce(p.comments_enabled, true)
    when 'screenshot_like' then coalesce(p.screenshots_enabled, true)
    when 'screenshot_comment' then coalesce(p.screenshots_enabled, true)
    when 'screenshot_comment_like' then coalesce(p.screenshots_enabled, true)
    when 'mineral_transfer' then true
    when 'moderation_comment_removed' then true
    when 'moderation_screenshot_removed' then true
    when 'moderation_review_removed' then true
    when 'moderation_entry_removed' then true
    when 'moderation_list_removed' then true
    when 'moderation_warning' then true
    when 'moderation_suspended' then true
    when 'moderation_reinstated' then true
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$$;


--
-- Name: notify_content_comment_activity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_content_comment_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare destination uuid;
declare event_kind text;
begin
  if new.content_type not in ('screenshot', 'review', 'list', 'diary', 'award') then
    return new;
  end if;
  event_kind := case
    when new.content_type = 'screenshot' then 'screenshot_comment'
    else 'post_comment'
  end;

  if new.parent_id is null then
    if new.content_type = 'screenshot' then
      select profile_id into destination from public.screenshots where id = new.content_id;
    elsif new.content_type = 'review' then
      select profile_id into destination from public.reviews where id = new.content_id;
    elsif new.content_type = 'list' then
      select profile_id into destination from public.game_lists where id = new.content_id;
    elsif new.content_type = 'award' then
      select profile_id into destination from public.game_awards where id = new.content_id;
    else
      select profile_id into destination from public.diary_entries where id = new.content_id;
    end if;
  else
    select author_id into destination from public.content_comments where id = new.parent_id;
  end if;

  if destination is not null and destination <> new.author_id
    and public.notification_preference_enabled(destination, event_kind) then
    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      destination, new.author_id, event_kind, new.id, left(new.body, 80)
    )
    on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      created_at = excluded.created_at,
      read_at = null,
      target_title = excluded.target_title;
  end if;
  return new;
end;
$$;


--
-- Name: notify_content_like_activity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_content_like_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare event_kind text;
declare owner_id uuid;
declare event_title text;
declare event_content_type text;
declare event_content_id uuid;
declare event_actor_id uuid;
declare parent_type text;
begin
  if tg_op = 'INSERT' then
    event_content_type := new.content_type;
    event_content_id := new.content_id;
    event_actor_id := new.profile_id;
  else
    event_content_type := old.content_type;
    event_content_id := old.content_id;
    event_actor_id := old.profile_id;
  end if;

  if event_content_type = 'review' then
    event_kind := 'review_like';
    select profile_id, coalesce(nullif(title, ''), game_slug)
      into owner_id, event_title
      from public.reviews where id = event_content_id;
  elsif event_content_type = 'list' then
    event_kind := 'list_like';
    select profile_id, name into owner_id, event_title
      from public.game_lists where id = event_content_id;
  elsif event_content_type = 'award' then
    event_kind := 'award_like';
    select profile_id, name into owner_id, event_title
      from public.game_awards where id = event_content_id;
  elsif event_content_type = 'diary' then
    event_kind := 'journal_like';
    select profile_id, game_slug into owner_id, event_title
      from public.diary_entries where id = event_content_id;
  elsif event_content_type = 'screenshot' then
    event_kind := 'screenshot_like';
    select profile_id, game_slug into owner_id, event_title
      from public.screenshots where id = event_content_id;
  elsif event_content_type = 'profile_comment' then
    event_kind := 'profile_comment_like';
    select author_id, left(body, 80) into owner_id, event_title
      from public.profile_comments where id = event_content_id;
  elsif event_content_type = 'content_comment' then
    select author_id, left(body, 80), content_type
      into owner_id, event_title, parent_type
      from public.content_comments where id = event_content_id;
    if parent_type = 'screenshot' then
      event_kind := 'screenshot_comment_like';
    elsif parent_type in ('review', 'list', 'diary', 'award') then
      event_kind := 'post_comment_like';
    end if;
  end if;

  if event_kind is null or owner_id is null or owner_id = event_actor_id then
    if tg_op = 'INSERT' then return new; else return old; end if;
  end if;

  if tg_op = 'INSERT' then
    if public.notification_preference_enabled(owner_id, event_kind) then
      insert into public.notifications(
        recipient_id, actor_id, kind, target_id, target_title
      ) values (
        owner_id, event_actor_id, event_kind, event_content_id, event_title
      )
      on conflict (recipient_id, actor_id, kind, target_id)
      do update set
        created_at = excluded.created_at,
        read_at = null,
        target_title = excluded.target_title;
    end if;
    return new;
  end if;

  delete from public.notifications
  where recipient_id = owner_id
    and actor_id = event_actor_id
    and kind = event_kind
    and target_id = event_content_id;
  return old;
end;
$$;


--
-- Name: notify_follow_activity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_follow_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' then
    if public.notification_preference_enabled(new.following_id, 'follow') then
      insert into public.notifications(recipient_id, actor_id, kind)
      values (new.following_id, new.follower_id, 'follow')
      on conflict (recipient_id, actor_id, kind, target_id)
        do update set created_at = excluded.created_at, read_at = null;
    end if;
    return new;
  end if;

  delete from public.notifications
  where recipient_id = old.following_id
    and actor_id = old.follower_id
    and kind = 'follow'
    and target_id is null;
  return old;
end;
$$;


--
-- Name: notify_profile_comment_activity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_profile_comment_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare destination uuid;
begin
  if new.parent_id is not null then
    select author_id into destination
    from public.profile_comments where id = new.parent_id;
  end if;
  destination := coalesce(destination, new.profile_id);
  if destination <> new.author_id
    and public.notification_preference_enabled(destination, 'profile_comment')
  then
    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      destination, new.author_id, 'profile_comment', new.id, left(new.body, 80)
    )
    on conflict (recipient_id, actor_id, kind, target_id)
      do update set created_at = excluded.created_at, read_at = null;
  end if;
  return new;
end;
$$;


--
-- Name: notify_screenshot_comment_activity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_screenshot_comment_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare destination uuid;
begin
  if new.content_type <> 'screenshot' then return new; end if;
  if new.parent_id is null then
    select profile_id into destination from public.screenshots where id = new.content_id;
  else
    select author_id into destination from public.content_comments where id = new.parent_id;
  end if;
  if destination is not null and destination <> new.author_id
    and public.notification_preference_enabled(destination, 'screenshot_comment') then
    insert into public.notifications(recipient_id, actor_id, kind, target_id, target_title)
    values(destination, new.author_id, 'screenshot_comment', new.id, left(new.body, 80))
    on conflict (recipient_id, actor_id, kind, target_id)
    do update set created_at = excluded.created_at, read_at = null, target_title = excluded.target_title;
  end if;
  return new;
end;
$$;


--
-- Name: open_play_session(integer, text, uuid, public."Visibility"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.open_play_session(game_id integer, game_slug text, journey uuid DEFAULT NULL::uuid, session_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility") RETURNS public.diary_entries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: own_account_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.own_account_role() RETURNS public."AccountRole"
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select role from public.profiles where id = private.current_profile_id()
$$;


--
-- Name: own_age_profile(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.own_age_profile() RETURNS TABLE(birth_date date, age_assured_at timestamp with time zone, age_assurance_method text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.birth_date, p.age_assured_at, p.age_assurance_method::text
  from public.profiles p
  where p.id = private.current_profile_id()
$$;


--
-- Name: library_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.library_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug character varying(255) NOT NULL,
    platform_id integer,
    platform_name character varying(120),
    storefront text,
    ownership text,
    medium text,
    edition character varying(120),
    region character varying(60),
    note character varying(300),
    acquired_on date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT library_entries_game_check CHECK (((igdb_id > 0) AND ((char_length(TRIM(BOTH FROM game_slug)) >= 1) AND (char_length(TRIM(BOTH FROM game_slug)) <= 255)))),
    CONSTRAINT library_entries_medium_check CHECK (((medium IS NULL) OR (medium = ANY (ARRAY['PHYSICAL'::text, 'DIGITAL'::text])))),
    CONSTRAINT library_entries_ownership_check CHECK (((ownership IS NULL) OR (ownership = ANY (ARRAY['OWNED'::text, 'SUBSCRIPTION'::text, 'BORROWED'::text, 'RENTED'::text, 'SHARED'::text, 'PREVIOUSLY_OWNED'::text])))),
    CONSTRAINT library_entries_storefront_check CHECK (((storefront IS NULL) OR (storefront = ANY (ARRAY['STEAM'::text, 'PLAYSTATION'::text, 'NINTENDO'::text, 'XBOX'::text, 'GOG'::text, 'EPIC'::text, 'ITCH'::text, 'NUUVEM'::text, 'BATTLE_NET'::text, 'UBISOFT'::text, 'EA'::text, 'AMAZON'::text, 'HUMBLE'::text, 'GOOGLE_PLAY'::text, 'APP_STORE'::text, 'RETAIL'::text, 'OTHER'::text]))))
);


--
-- Name: own_library_entries(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.own_library_entries(game_id integer DEFAULT NULL::integer) RETURNS SETOF public.library_entries
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select * from public.library_entries
  where profile_id = private.current_profile_id()
    and (game_id is null or igdb_id = game_id)
  order by created_at
$$;


--
-- Name: own_play_events(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.own_play_events() RETURNS SETOF public.diary_entry_events
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select event.* from public.diary_entry_events event
  join public.diary_entries entry on entry.id = event.entry_id
  where entry.profile_id = private.current_profile_id() and entry.open_since is not null
  order by event.at, event.created_at
$$;


--
-- Name: own_play_session(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.own_play_session() RETURNS SETOF public.diary_entries
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select * from public.diary_entries
  where profile_id = private.current_profile_id() and open_since is not null
  limit 1
$$;


--
-- Name: place_list_item(uuid, uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.place_list_item(target_list uuid, item_id uuid, new_position integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: prevent_birth_date_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_birth_date_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if old.birth_date is null and new.birth_date is null and (
    new.age_assurance_method is not null or new.age_assured_at is not null
  ) then
    raise exception 'age assurance requires a birth date' using errcode = '22023';
  end if;
  if old.birth_date is null and new.birth_date is not null and (
    new.age_assurance_method is distinct from 'self_declared'
    or new.age_assured_at is null
  ) then
    raise exception 'invalid age assurance record' using errcode = '22023';
  end if;
  if old.birth_date is not null and (
    new.birth_date is distinct from old.birth_date
    or new.age_assurance_method is distinct from old.age_assurance_method
    or new.age_assured_at is distinct from old.age_assured_at
  ) then
    raise exception 'birth date is immutable' using errcode = '22023';
  end if;
  return new;
end;
$$;


--
-- Name: profile_image_change_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_image_change_limit() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 5 $$;


--
-- Name: profile_image_change_window(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_image_change_window() RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select interval '10 minutes' $$;


--
-- Name: profile_image_history_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_image_history_limit() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 5 $$;


--
-- Name: profile_level(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_level(target uuid) RETURNS TABLE(level integer, xp bigint, level_floor bigint, next_level_at bigint, sources jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with counts as (
    select
      (select count(*) from public.reviews where profile_id = target) as reviews,
      (select count(*) from public.journeys where profile_id = target) as journeys,
      (select count(*) from public.game_lists where profile_id = target) as lists,
      (select count(*) from public.diary_entries where profile_id = target) as sessions,
      (select count(*) from public.screenshots where profile_id = target) as screenshots,
      -- Neither kind counts once deleted: XP that survives the thing that
      -- earned it is a score, not a record of activity.
      (
        (select count(*) from public.content_comments
          where author_id = target and deleted_at is null)
        + (select count(*) from public.profile_comments
            where author_id = target and deleted_at is null)
      ) as comments,
      (select count(*) from public.user_games where profile_id = target) as games
  ),
  -- One row per activity, from the single evaluation above.
  tallied as (
    select tally.activity, tally.total
      from counts,
           lateral (values
             ('REVIEW', counts.reviews),
             ('JOURNEY', counts.journeys),
             ('LIST', counts.lists),
             ('SESSION', counts.sessions),
             ('SCREENSHOT', counts.screenshots),
             ('COMMENT', counts.comments),
             ('GAME', counts.games)
           ) as tally(activity, total)
  ),
  entries as (
    select
      rate.activity,
      tallied.total,
      -- A library is capped; nothing else is. Kept beside the raw count so the
      -- dialog can say "12 of 1006" rather than showing the smaller number as
      -- though it were the whole library.
      case
        when rate.activity = 'GAME'
        then least(tallied.total, public.profile_library_xp_cap())
        else tallied.total
      end as scored,
      rate.tenths
    from public.profile_xp_rates() as rate
    join tallied on tallied.activity = rate.activity
  ),
  scored as (
    select
      -- Summed in tenths and divided once. Cast before dividing: `sum()` over
      -- bigint returns numeric, and numeric division would keep the decimals.
      sum(entries.scored * entries.tenths)::bigint
        / public.profile_xp_tenths() as xp,
      jsonb_agg(
        jsonb_build_object(
          'activity', entries.activity,
          'count', entries.total,
          'scored', entries.scored,
          'tenths', entries.tenths,
          'earned_tenths', entries.scored * entries.tenths
        )
        order by entries.tenths desc, entries.activity
      ) as sources
    from entries
  )
  select
    public.profile_level_for_xp(scored.xp) as level,
    scored.xp,
    public.profile_level_threshold(public.profile_level_for_xp(scored.xp)) as level_floor,
    public.profile_level_threshold(public.profile_level_for_xp(scored.xp) + 1) as next_level_at,
    scored.sources
  from scored
$$;


--
-- Name: profile_level_for_xp(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_level_for_xp(xp bigint) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select greatest(1, floor((2 + sqrt(4 + 8 * greatest(xp, 0))) / 4)::integer)
$$;


--
-- Name: profile_level_threshold(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_level_threshold(level integer) RETURNS bigint
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when level <= 1 then 0 else 2::bigint * (level - 1) * level end
$$;


--
-- Name: profile_levels(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_levels(targets uuid[]) RETURNS TABLE(profile_id uuid, level integer, xp bigint, level_floor bigint, next_level_at bigint, sources jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select target, standing.*
    from (select distinct unnest(targets) as target) as wanted,
         lateral public.profile_level(wanted.target) as standing
$$;


--
-- Name: profile_library_xp_cap(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_library_xp_cap() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 12 $$;


--
-- Name: profile_minerals(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_minerals(target uuid) RETURNS TABLE(mineral public."MineralKind", amount bigint, weight integer, rank integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select rate.mineral,
         coalesce((
           select count(*) from public.mineral_grants g
            where g.profile_id = target and g.mineral = rate.mineral
         ), 0)
         + coalesce((
           select sum(i.amount)
             from public.mineral_transfer_items i
             join public.mineral_transfers t on t.id = i.transfer_id
            where t.recipient_id = target and i.mineral = rate.mineral
         ), 0)
         - coalesce((
           select sum(i.amount)
             from public.mineral_transfer_items i
             join public.mineral_transfers t on t.id = i.transfer_id
            where t.sender_id = target and i.mineral = rate.mineral
         ), 0) as amount,
         rate.weight,
         rate.rank
    from public.mineral_rates() as rate
   order by rate.rank
$$;


--
-- Name: profile_suspension(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_suspension(target uuid) RETURNS TABLE(suspended boolean, banned_until timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select
    true,
    state.banned_until
  from public.profile_moderation_state state
  where state.profile_id = target
    and (state.banned_until is null or state.banned_until > now())
  limit 1;
$$;


--
-- Name: profile_verification(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_verification(target uuid) RETURNS TABLE(verified_at timestamp with time zone, verifier_username text, verifier_display_name text, verifier_avatar_url text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.verified_at,
         v.username::text,
         v.display_name::text,
         v.avatar_url::text
    from public.profiles p
    left join public.profiles v on v.id = p.verified_by
   where p.id = target
     and p.verified
$$;


--
-- Name: profile_visible(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_visible(target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: profile_xp_quarters(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_xp_quarters() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 4 $$;


--
-- Name: profile_xp_rates(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_xp_rates() RETURNS TABLE(activity text, tenths integer)
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  values
    ('REVIEW', 6),
    ('JOURNEY', 5),
    ('LIST', 4),
    ('SESSION', 3),
    ('SCREENSHOT', 3),
    -- The two cheapest things to produce here, and the two easiest to produce
    -- in bulk: worth having, not worth farming.
    ('COMMENT', 2),
    ('GAME', 1)
$$;


--
-- Name: profile_xp_tenths(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.profile_xp_tenths() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 10 $$;


--
-- Name: record_content_view(text, integer, text, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_content_view(p_type text, p_game_igdb_id integer DEFAULT NULL::integer, p_game_slug text DEFAULT NULL::text, p_profile_id uuid DEFAULT NULL::uuid, p_list_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: remember_profile_image(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remember_profile_image(image_kind text, url text, remote text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: remove_game_from_library(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remove_game_from_library(game_id integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: remove_game_from_list(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remove_game_from_list(target_list uuid, game_id integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end; $$;


--
-- Name: rename_journey(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rename_journey(target_journey uuid, journey_title text) RETURNS public.journeys
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare result public.journeys;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(coalesce(journey_title, ''))) not between 1 and 80 then raise exception 'invalid title' using errcode = '22023'; end if;
  update public.journeys set title = trim(journey_title), updated_at = now()
  where id = target_journey and profile_id = private.current_profile_id() returning * into result;
  if result.id is null then raise exception 'journey not found' using errcode = 'P0002'; end if;
  return result;
end;
$$;


--
-- Name: reorder_diary_entry_images(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reorder_diary_entry_images(target_entry uuid, image_ids uuid[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: replace_profile_media(uuid, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.replace_profile_media(owner uuid, kind text, key text, reuse boolean DEFAULT false) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare resolved public."ProfileImageKind";
begin
 if kind not in ('avatar','banner') then raise exception 'invalid kind' using errcode='22023'; end if;
 resolved := upper(kind)::public."ProfileImageKind";
 perform 1 from public.profiles where id=owner for update;
 if not found then raise exception 'profile not found' using errcode='P0002'; end if;
 if key is not null then
   if reuse then
     perform 1 from public.profile_image_history where profile_id=owner and profile_image_history.kind=resolved and image_url=key for update;
     if not found then raise exception 'unknown history image' using errcode='P0002'; end if;
   elsif not public.valid_media_reference(key,owner,case when kind='avatar' then 'avatars' else 'banners' end) or key ~ '^https://' then
     raise exception 'invalid media key' using errcode='22023';
   end if;
   insert into public.profile_image_history(profile_id,kind,image_url) values(owner,resolved,key)
    on conflict(profile_id,kind,image_url) do update set created_at=clock_timestamp();
   delete from public.profile_image_history where id in
    (select id from public.profile_image_history where profile_id=owner and profile_image_history.kind=resolved order by created_at desc,id desc offset 5);
 end if;
 if kind='avatar' then update public.profiles set avatar_url=key where id=owner;
 else update public.profiles set banner_url=key where id=owner; end if;
end $$;


--
-- Name: request_follow(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_follow(target_profile uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: resolve_api_key(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_api_key(raw_token text) RETURNS TABLE(key_id uuid, profile_id uuid, scopes text[])
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  presented text;
begin
  if raw_token is null or raw_token !~ '^ulg_live_[0-9a-f]{32}$' then
    return;
  end if;
  presented := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(raw_token, 'utf8')), 'hex'
  );

  return query
  update public.api_keys k
     set last_used_at = now()
   where k.token_hash = presented
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
  returning k.id, k.profile_id, k.scopes;
end;
$_$;


--
-- Name: resolve_username_alias(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_username_alias(candidate text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select profile.username
  from public.username_change_history history
  join public.profiles profile on profile.id = history.profile_id
  where lower(history.old_username) = lower(trim(candidate))
    and history.changed_at > now() - interval '30 days'
  order by history.changed_at desc
  limit 1
$$;


--
-- Name: review_follow_request(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_follow_request(requester uuid, approve boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: revoke_api_key(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.revoke_api_key(key_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: revoke_own_session(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.revoke_own_session(target uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE caller uuid := private.current_profile_id();
BEGIN
  IF caller IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.profile_moderation_state s WHERE s.profile_id=caller AND (s.banned_until IS NULL OR s.banned_until>now())) THEN
    RAISE EXCEPTION 'account suspended' USING errcode='42501';
  END IF;
  IF NOT private.current_mfa_verified() AND EXISTS(SELECT 1 FROM uloggd_auth."user" u WHERE u.id=caller AND (u.two_factor_enabled OR u.legacy_mfa_reenrollment)) THEN
    RAISE EXCEPTION 'second factor required' USING errcode='42501';
  END IF;
  DELETE FROM uloggd_auth.session WHERE id=target AND user_id=caller;
  IF NOT FOUND THEN RAISE EXCEPTION 'session not found' USING errcode='22023'; END IF;
END
$$;


--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


--
-- Name: save_diary_entry(integer, text, date, integer, text, boolean, public."Visibility", date, boolean, boolean, uuid, time without time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_diary_entry(game_id integer, game_slug text, entry_date date, entry_minutes integer DEFAULT NULL::integer, entry_note text DEFAULT NULL::text, spoilers boolean DEFAULT false, entry_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", entry_end date DEFAULT NULL::date, entry_marks_start boolean DEFAULT false, entry_marks_finish boolean DEFAULT false, entry_journey uuid DEFAULT NULL::uuid, entry_time time without time zone DEFAULT NULL::time without time zone) RETURNS public.diary_entries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: save_library_entry(integer, text, uuid, integer, text, text, text, text, text, text, text, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_library_entry(game_id integer, game_slug text, entry uuid DEFAULT NULL::uuid, platform integer DEFAULT NULL::integer, platform_label text DEFAULT NULL::text, entry_storefront text DEFAULT NULL::text, entry_ownership text DEFAULT NULL::text, entry_medium text DEFAULT NULL::text, entry_edition text DEFAULT NULL::text, entry_region text DEFAULT NULL::text, entry_note text DEFAULT NULL::text, acquired date DEFAULT NULL::date) RETURNS public.library_entries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: save_tierlist(uuid, jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;


--
-- Name: send_minerals(uuid, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.send_minerals(recipient uuid, items jsonb, note text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_birth_date(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_birth_date(candidate date) RETURNS date
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_content_comments_scope(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_content_comments_scope(target_type text, target_id uuid, next_scope text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_custom_cover_scope(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_custom_cover_scope(new_scope text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: user_games; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug character varying(255) NOT NULL,
    status public."GameStatus" DEFAULT 'BACKLOG'::public."GameStatus" NOT NULL,
    progress integer,
    playtime_minutes integer DEFAULT 0 NOT NULL,
    liked boolean DEFAULT false NOT NULL,
    favorite boolean DEFAULT false NOT NULL,
    started_at date,
    completed_at date,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    quick_rating integer,
    custom_cover_url text,
    playing boolean DEFAULT false NOT NULL,
    backlog boolean DEFAULT false NOT NULL,
    wishlist boolean DEFAULT false NOT NULL,
    previous_status public."GameStatus",
    CONSTRAINT user_games_custom_cover_check CHECK (((custom_cover_url IS NULL) OR ((char_length(custom_cover_url) <= 2048) AND (custom_cover_url ~ '^https://'::text)))),
    CONSTRAINT user_games_playtime_check CHECK ((playtime_minutes >= 0)),
    CONSTRAINT user_games_progress_check CHECK (((progress IS NULL) OR ((progress >= 0) AND (progress <= 100)))),
    CONSTRAINT user_games_quick_rating_check CHECK (((quick_rating IS NULL) OR ((quick_rating >= 0) AND (quick_rating <= 100))))
);


--
-- Name: set_game_card_action(integer, text, text, boolean, public."GameStatus"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_game_card_action(game_id integer, game_slug text, action_name text, action_value boolean DEFAULT NULL::boolean, game_status public."GameStatus" DEFAULT NULL::public."GameStatus") RETURNS public.user_games
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_game_custom_cover(integer, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_game_custom_cover(game_id integer, game_slug text, cover_url text) RETURNS public.user_games
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_game_list_draft(uuid, boolean, public."Visibility"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_game_list_draft(target_list uuid, is_draft boolean, next_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility") RETURNS public.game_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_game_rating(integer, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_game_rating(game_id integer, game_slug text, rating integer) RETURNS public.user_games
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_library_visibility(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_library_visibility(next_visibility text) RETURNS public."Visibility"
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_library_visibility(public."Visibility"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_library_visibility(new_visibility public."Visibility") RETURNS public."Visibility"
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_list_item_mark(uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_list_item_mark(target_list uuid, item_id uuid, mode text DEFAULT NULL::text, colour text DEFAULT NULL::text) RETURNS public.game_list_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;


--
-- Name: set_list_item_note(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_list_item_note(target_list uuid, item_id uuid, item_note text DEFAULT NULL::text) RETURNS public.game_list_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_privacy_scopes(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_privacy_scopes(comment_scope text DEFAULT NULL::text, visibility text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_profile_comment_scope(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_profile_comment_scope(new_scope text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_profile_privacy(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_profile_privacy(private boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: set_steam_playing_visible(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_steam_playing_visible(visible boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles set steam_playing_visible = coalesce(visible, true)
   where id = private.current_profile_id();
end;
$$;


--
-- Name: set_twitch_live_visible(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_twitch_live_visible(visible boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles set twitch_live_visible = coalesce(visible, true)
   where id = private.current_profile_id();
end;
$$;


--
-- Name: shared_library_counts(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.shared_library_counts(targets uuid[]) RETURNS TABLE(profile_id uuid, shared_games integer)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: FUNCTION shared_library_counts(targets uuid[]); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.shared_library_counts(targets uuid[]) IS 'Games the caller has in common with each given profile. Security invoker: row level security on user_games decides whose library may be counted.';


--
-- Name: taste_neighbours(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.taste_neighbours(max_rows integer DEFAULT 12) RETURNS TABLE(profile_id uuid, shared_games integer, affinity real, follows_viewer boolean)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: FUNCTION taste_neighbours(max_rows integer); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.taste_neighbours(max_rows integer) IS 'People whose library overlaps the caller''s, ranked by cosine similarity. Security invoker on purpose: row level security on user_games is what keeps private libraries and blocked accounts out of the result.';


--
-- Name: tierlist_live_ids(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tierlist_live_ids(target_list uuid) RETURNS SETOF integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: toggle_content_like(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.toggle_content_like(target_type text, target_id uuid) RETURNS TABLE(liked boolean, like_count bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: unblock_profile(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.unblock_profile(target_profile uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  delete from public.blocks where blocker_id = private.current_profile_id() and blocked_id = target_profile;
  removed := found;
  return removed;
end;
$$;


--
-- Name: unfollow_profile(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.unfollow_profile(target_profile uuid) RETURNS TABLE(unfollowed boolean, reciprocal_removed boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: update_content_comment(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_content_comment(target_comment uuid, comment_body text) RETURNS public.content_comments
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: update_diary_entry(uuid, date, integer, text, boolean, public."Visibility", date, boolean, boolean, time without time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_diary_entry(entry_id uuid, entry_date date, entry_minutes integer DEFAULT NULL::integer, entry_note text DEFAULT NULL::text, spoilers boolean DEFAULT false, entry_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", entry_end date DEFAULT NULL::date, entry_marks_start boolean DEFAULT false, entry_marks_finish boolean DEFAULT false, entry_time time without time zone DEFAULT NULL::time without time zone) RETURNS public.diary_entries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: update_game_list(uuid, text, text, public."Visibility", boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_game_list(target_list uuid, list_name text, list_description text DEFAULT NULL::text, list_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", list_ranked boolean DEFAULT NULL::boolean) RETURNS public.game_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: update_journey_details(uuid, text, date, date, uuid, boolean, boolean, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_journey_details(target_journey uuid, journey_status text DEFAULT NULL::text, started date DEFAULT NULL::date, finished date DEFAULT NULL::date, copy uuid DEFAULT NULL::uuid, is_replay boolean DEFAULT NULL::boolean, is_mastered boolean DEFAULT NULL::boolean, journey_difficulty text DEFAULT NULL::text, journey_progress text DEFAULT NULL::text, clear_copy boolean DEFAULT false) RETURNS public.journeys
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: update_profile_comment(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_profile_comment(target_comment uuid, comment_body text) RETURNS public.profile_comments
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    username character varying(32),
    display_name character varying(80),
    bio character varying(2000),
    avatar_url text,
    locale character varying(10) DEFAULT 'pt-BR'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    banner_url text,
    thought character varying(160),
    role public."AccountRole" DEFAULT 'USER'::public."AccountRole" NOT NULL,
    verified boolean DEFAULT false NOT NULL,
    verified_at timestamp(6) with time zone,
    verified_by uuid,
    pronouns character varying(30),
    birth_date date,
    age_assurance_method text,
    age_assured_at timestamp(6) with time zone,
    library_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility" NOT NULL,
    youtube_username character varying(100),
    instagram_username character varying(30),
    twitter_username character varying(15),
    custom_cover_scope text DEFAULT 'OWN'::text NOT NULL,
    profile_comment_scope text DEFAULT 'EVERYONE'::text NOT NULL,
    username_changed_at timestamp(6) with time zone,
    drawer character varying(10000),
    is_private boolean DEFAULT false NOT NULL,
    content_comment_scope text DEFAULT 'EVERYONE'::text NOT NULL,
    profile_visibility text DEFAULT 'EVERYONE'::text NOT NULL,
    twitch_username character varying(25),
    twitch_user_id text,
    twitch_live_visible boolean DEFAULT true NOT NULL,
    steam_id text,
    steam_username character varying(64),
    steam_playing_visible boolean DEFAULT true NOT NULL,
    CONSTRAINT profiles_age_assurance_method_check CHECK (((age_assurance_method IS NULL) OR (age_assurance_method = 'self_declared'::text))),
    CONSTRAINT profiles_birth_date_range_check CHECK (((birth_date IS NULL) OR ((birth_date <= (CURRENT_DATE - '12 years'::interval)) AND (birth_date >= (CURRENT_DATE - '120 years'::interval))))),
    CONSTRAINT profiles_comment_scope_check CHECK ((profile_comment_scope = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text, 'NOBODY'::text]))),
    CONSTRAINT profiles_content_comment_scope_check CHECK ((content_comment_scope = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text, 'NOBODY'::text]))),
    CONSTRAINT profiles_custom_cover_scope_check CHECK ((custom_cover_scope = ANY (ARRAY['OWN'::text, 'EVERYONE'::text]))),
    CONSTRAINT profiles_instagram_username_check CHECK (((instagram_username IS NULL) OR ((instagram_username)::text ~ '^[A-Za-z0-9._]{1,30}$'::text))),
    CONSTRAINT profiles_profile_visibility_check CHECK ((profile_visibility = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text]))),
    CONSTRAINT profiles_pronouns_format_check CHECK (((pronouns IS NULL) OR ((char_length(TRIM(BOTH FROM pronouns)) >= 1) AND (char_length(TRIM(BOTH FROM pronouns)) <= 30) AND ((pronouns)::text !~ '[\r\n]'::text)))),
    CONSTRAINT profiles_thought_check CHECK (((thought IS NULL) OR ((char_length(TRIM(BOTH FROM thought)) >= 1) AND (char_length(TRIM(BOTH FROM thought)) <= 100) AND ((thought)::text !~ '[\r\n]'::text)))),
    CONSTRAINT profiles_twitter_username_check CHECK (((twitter_username IS NULL) OR ((twitter_username)::text ~ '^[A-Za-z0-9_]{1,15}$'::text))),
    CONSTRAINT profiles_username_format_check CHECK (((username IS NULL) OR (((username)::text = lower((username)::text)) AND ((char_length((username)::text) >= 3) AND (char_length((username)::text) <= 32)) AND ((username)::text ~ '^[a-z0-9][a-z0-9_]*[a-z0-9]$'::text) AND (POSITION(('__'::text) IN (username)) = 0)))),
    CONSTRAINT profiles_verified_state_check CHECK ((((verified = true) AND (verified_at IS NOT NULL)) OR ((verified = false) AND (verified_at IS NULL) AND (verified_by IS NULL)))),
    CONSTRAINT profiles_youtube_username_check CHECK (((youtube_username IS NULL) OR ((youtube_username)::text ~ '^[A-Za-z0-9._-]{1,100}$'::text)))
);


--
-- Name: COLUMN profiles.twitch_live_visible; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.profiles.twitch_live_visible IS 'Show the live card on the profile while this channel is streaming. Separate from the handle: linking an account is not the same as agreeing to be broadcast.';


--
-- Name: COLUMN profiles.steam_playing_visible; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.profiles.steam_playing_visible IS 'Show what this account is playing on Steam right now. Separate from the connection: linking an account is not the same as agreeing to be watched while you play.';


--
-- Name: update_profile_drawer(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_profile_drawer(new_drawer text) RETURNS public.profiles
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: update_profile_settings(text, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_profile_settings(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text DEFAULT NULL::text, new_instagram_username text DEFAULT NULL::text, new_twitter_username text DEFAULT NULL::text, new_thought text DEFAULT NULL::text) RETURNS public.profiles
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;


--
-- Name: update_review(uuid, integer, text, boolean, public."Visibility", text, text, boolean, boolean, boolean, date, date, text, jsonb, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_review(review_id uuid, review_rating integer DEFAULT NULL::integer, review_content text DEFAULT NULL::text, spoilers boolean DEFAULT false, review_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", review_title text DEFAULT NULL::text, review_rating_mode text DEFAULT 'stars_5'::text, review_recommended boolean DEFAULT NULL::boolean, review_mastered boolean DEFAULT false, review_replay boolean DEFAULT false, review_started_on date DEFAULT NULL::date, review_finished_on date DEFAULT NULL::date, review_platform text DEFAULT NULL::text, review_aspects jsonb DEFAULT '[]'::jsonb, review_journey uuid DEFAULT NULL::uuid) RETURNS public.reviews
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;


--
-- Name: username_available(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.username_available(candidate text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select
    lower(trim(candidate)) ~ '^[a-z0-9][a-z0-9_]*[a-z0-9]$'
    and char_length(lower(trim(candidate))) between 3 and 32
    and position('__' in lower(trim(candidate))) = 0
    and lower(trim(candidate)) <> all(array[
      'admin','administrator','api','auth','callback','help','legal','login',
      'logout','moderator','onboarding','privacy','profile','reset-password',
      'settings','support','terms','uloggd','www'
    ])
    and not exists(
      select 1 from public.profiles
      where lower(username) = lower(trim(candidate))
    )
    and not exists(
      select 1 from public.username_change_history
      where lower(old_username) = lower(trim(candidate))
        and changed_at > now() - interval '30 days'
    )
$_$;


--
-- Name: users_blocked(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.users_blocked(first_user uuid, second_user uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select first_user is not null and second_user is not null and exists (
    select 1 from public.blocks
    where (blocker_id = first_user and blocked_id = second_user)
       or (blocker_id = second_user and blocked_id = first_user)
  )
$$;


--
-- Name: valid_media_reference(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.valid_media_reference(value text, owner uuid, prefix text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
 select value ~ '^https://(cdn\.)?imgchest\.com/' or
 value ~ ('^' || prefix || '/' || owner::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(avif|webp)$')
$_$;


--
-- Name: viewer_blocked_with(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.viewer_blocked_with(other_user uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.current_profile_id() is not null and public.users_blocked(private.current_profile_id(), other_user)
$$;


--
-- Name: api_rate_events; Type: TABLE; Schema: private; Owner: -
--

CREATE TABLE private.api_rate_events (
    id bigint NOT NULL,
    key_id uuid NOT NULL,
    bucket text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: api_rate_events_id_seq; Type: SEQUENCE; Schema: private; Owner: -
--

CREATE SEQUENCE private.api_rate_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: api_rate_events_id_seq; Type: SEQUENCE OWNED BY; Schema: private; Owner: -
--

ALTER SEQUENCE private.api_rate_events_id_seq OWNED BY private.api_rate_events.id;


--
-- Name: push_outbox; Type: TABLE; Schema: private; Owner: -
--

CREATE TABLE private.push_outbox (
    notification_id uuid NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    attempts smallint DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_token uuid,
    locked_until timestamp with time zone,
    last_error_code character varying(32),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT push_outbox_attempts_check CHECK (((attempts >= 0) AND (attempts <= 12))),
    CONSTRAINT push_outbox_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'processing'::text, 'delivered'::text, 'dead'::text])))
);


--
-- Name: rate_events; Type: TABLE; Schema: private; Owner: -
--

CREATE TABLE private.rate_events (
    id bigint NOT NULL,
    profile_id uuid NOT NULL,
    action text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: rate_events_id_seq; Type: SEQUENCE; Schema: private; Owner: -
--

CREATE SEQUENCE private.rate_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: rate_events_id_seq; Type: SEQUENCE OWNED BY; Schema: private; Owner: -
--

ALTER SEQUENCE private.rate_events_id_seq OWNED BY private.rate_events.id;


--
-- Name: api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    name character varying(60) NOT NULL,
    prefix character(8) NOT NULL,
    token_hash text NOT NULL,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    last_used_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone,
    revoked_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT api_keys_name_present CHECK (((char_length(TRIM(BOTH FROM name)) >= 1) AND (char_length(TRIM(BOTH FROM name)) <= 60))),
    CONSTRAINT api_keys_scopes_known CHECK ((scopes <@ ARRAY['profile.read'::text, 'profile.write'::text, 'library.read'::text, 'library.write'::text, 'reviews.read'::text, 'reviews.write'::text, 'journal.read'::text, 'journal.write'::text, 'lists.read'::text, 'lists.write'::text, 'screenshots.read'::text, 'screenshots.write'::text, 'social.read'::text, 'social.write'::text, 'comments.read'::text, 'comments.write'::text, 'likes.write'::text, 'catalog.read'::text]))
);


--
-- Name: backloggd_imports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.backloggd_imports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    source_username character varying(32) NOT NULL,
    status text DEFAULT 'FETCHING'::text NOT NULL,
    source_count integer DEFAULT 0 NOT NULL,
    validated_count integer DEFAULT 0 NOT NULL,
    imported_count integer DEFAULT 0 NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    error_code character varying(40),
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    expires_at timestamp(6) with time zone DEFAULT (now() + '00:30:00'::interval) NOT NULL,
    committed_at timestamp(6) with time zone,
    CONSTRAINT backloggd_imports_counts_check CHECK (((source_count >= 0) AND (source_count <= 2000) AND ((validated_count >= 0) AND (validated_count <= source_count)) AND ((imported_count >= 0) AND (imported_count <= validated_count)))),
    CONSTRAINT backloggd_imports_items_check CHECK (
CASE
    WHEN (jsonb_typeof(items) = 'array'::text) THEN (jsonb_array_length(items) <= 2000)
    ELSE false
END),
    CONSTRAINT backloggd_imports_status_check CHECK ((status = ANY (ARRAY['FETCHING'::text, 'PREVIEWED'::text, 'COMPLETED'::text, 'FAILED'::text]))),
    CONSTRAINT backloggd_imports_username_check CHECK (((source_username)::text ~ '^[A-Za-z0-9_-]{1,32}$'::text))
);


--
-- Name: blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocks (
    blocker_id uuid NOT NULL,
    blocked_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT blocks_no_self_check CHECK ((blocker_id <> blocked_id))
);


--
-- Name: content_likes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_likes (
    profile_id uuid NOT NULL,
    content_type text NOT NULL,
    content_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_likes_type_check CHECK ((content_type = ANY (ARRAY['review'::text, 'diary'::text, 'list'::text, 'profile_comment'::text, 'content_comment'::text, 'screenshot'::text, 'award'::text])))
);


--
-- Name: content_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    viewer_id uuid NOT NULL,
    content_type text NOT NULL,
    game_igdb_id integer,
    game_slug text,
    target_profile_id uuid,
    list_id uuid,
    viewed_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_views_content_type_check CHECK ((content_type = ANY (ARRAY['game'::text, 'profile'::text, 'list'::text]))),
    CONSTRAINT content_views_ref_check CHECK ((((content_type = 'game'::text) AND (game_igdb_id IS NOT NULL) AND (target_profile_id IS NULL) AND (list_id IS NULL)) OR ((content_type = 'profile'::text) AND (target_profile_id IS NOT NULL) AND (game_igdb_id IS NULL) AND (list_id IS NULL)) OR ((content_type = 'list'::text) AND (list_id IS NOT NULL) AND (game_igdb_id IS NULL) AND (target_profile_id IS NULL))))
);


--
-- Name: diary_entry_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diary_entry_images (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entry_id uuid NOT NULL,
    profile_id uuid NOT NULL,
    caption character varying(200),
    width integer NOT NULL,
    height integer NOT NULL,
    "position" smallint DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    image_url text NOT NULL,
    remote_id text,
    CONSTRAINT diary_entry_images_position_check CHECK ((("position" >= 0) AND ("position" <= 11))),
    CONSTRAINT diary_entry_images_size_check CHECK (((width >= 1) AND (width <= 20000) AND ((height >= 1) AND (height <= 20000)))),
    CONSTRAINT diary_entry_images_url_check CHECK (public.valid_media_reference(image_url, profile_id, 'journal'::text))
);


--
-- Name: drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    profile_id uuid NOT NULL,
    kind text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    igdb_id integer NOT NULL,
    game_slug text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    image_url text,
    image_width integer,
    image_height integer,
    image_sensitive_detected boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT drafts_check CHECK (((image_url IS NULL) OR (kind = 'screenshot'::text))),
    CONSTRAINT drafts_game_slug_check CHECK ((game_slug ~ '^[a-z0-9-]{1,80}$'::text)),
    CONSTRAINT drafts_igdb_id_check CHECK ((igdb_id > 0)),
    CONSTRAINT drafts_kind_check CHECK ((kind = ANY (ARRAY['review'::text, 'session'::text, 'screenshot'::text]))),
    CONSTRAINT drafts_payload_check CHECK (((jsonb_typeof(payload) = 'object'::text) AND (pg_column_size(payload) <= 131072))),
    CONSTRAINT drafts_title_check CHECK ((char_length(title) <= 200))
);


--
-- Name: follow_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.follow_requests (
    requester_id uuid NOT NULL,
    target_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT follow_requests_not_self CHECK ((requester_id <> target_id))
);


--
-- Name: follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.follows (
    follower_id uuid NOT NULL,
    following_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT follows_no_self_check CHECK ((follower_id <> following_id))
);


--
-- Name: game_awards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_awards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    profile_id uuid NOT NULL,
    name text NOT NULL,
    year integer NOT NULL,
    mode text NOT NULL,
    rules text DEFAULT ''::text NOT NULL,
    source text DEFAULT 'CATALOG'::text NOT NULL,
    source_list_id uuid,
    visibility public."Visibility" DEFAULT 'PRIVATE'::public."Visibility" NOT NULL,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    categories jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT game_awards_check CHECK (((source = 'LIST'::text) = (source_list_id IS NOT NULL))),
    CONSTRAINT game_awards_mode_check CHECK ((mode = ANY (ARRAY['PERSONAL'::text, 'PREDICTIONS'::text]))),
    CONSTRAINT game_awards_name_check CHECK (((char_length(TRIM(BOTH FROM name)) >= 1) AND (char_length(TRIM(BOTH FROM name)) <= 100))),
    CONSTRAINT game_awards_rules_check CHECK ((char_length(rules) <= 5000)),
    CONSTRAINT game_awards_source_check CHECK ((source = ANY (ARRAY['CATALOG'::text, 'LIST'::text, 'PLAYED_YEAR'::text]))),
    CONSTRAINT game_awards_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'PUBLISHED'::text]))),
    CONSTRAINT game_awards_year_check CHECK (((year >= 1970) AND (year <= 9999)))
);


--
-- Name: ignored_games; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ignored_games (
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ignored_games_note_length CHECK (((note IS NULL) OR (char_length(note) <= 140)))
);


--
-- Name: list_folder_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.list_folder_items (
    folder_id uuid NOT NULL,
    list_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: list_folders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.list_folders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    name text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    CONSTRAINT list_folders_name_length CHECK (((char_length(TRIM(BOTH FROM name)) >= 1) AND (char_length(TRIM(BOTH FROM name)) <= 60))),
    CONSTRAINT list_folders_public_id_format CHECK ((public_id ~ '^[0-9A-Za-z]{8,24}$'::text))
);


--
-- Name: media_delete_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_delete_queue (
    storage_key text NOT NULL,
    profile_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_delete_queue_check CHECK ((public.valid_media_reference(storage_key, profile_id, '(avatars|banners|screenshots|journal)'::text) AND (storage_key !~ '^https://'::text)))
);


--
-- Name: media_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.media_migrations (
    profile_id uuid NOT NULL,
    kind text NOT NULL,
    legacy_url text NOT NULL,
    storage_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT media_migrations_check CHECK ((public.valid_media_reference(storage_key, profile_id, '(avatars|banners|screenshots|journal)'::text) AND (storage_key !~ '^https://'::text)))
);


--
-- Name: mineral_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mineral_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    level integer NOT NULL,
    mineral public."MineralKind" NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: mineral_transfer_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mineral_transfer_items (
    transfer_id uuid NOT NULL,
    mineral public."MineralKind" NOT NULL,
    amount integer NOT NULL,
    CONSTRAINT mineral_transfer_items_amount_check CHECK ((amount > 0))
);


--
-- Name: mineral_transfers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mineral_transfers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sender_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT mineral_transfers_not_self CHECK ((sender_id <> recipient_id)),
    CONSTRAINT mineral_transfers_note_check CHECK (((note IS NULL) OR ((char_length(btrim(note)) >= 1) AND (char_length(btrim(note)) <= 140))))
);


--
-- Name: moderation_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.moderation_actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    moderator_id uuid NOT NULL,
    target_profile_id uuid,
    report_id uuid,
    action character varying(40) NOT NULL,
    reason character varying(1000),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT moderation_actions_type_check CHECK (((action)::text = ANY (ARRAY[('REPORT_REVIEWING'::character varying)::text, ('REPORT_RESOLVED'::character varying)::text, ('REPORT_DISMISSED'::character varying)::text, ('USER_WARNED'::character varying)::text, ('USER_BANNED'::character varying)::text, ('USER_UNBANNED'::character varying)::text, ('USER_VERIFIED'::character varying)::text, ('USER_UNVERIFIED'::character varying)::text, ('USER_ORG_REVOKED'::character varying)::text, ('COMMENT_REMOVED'::character varying)::text, ('SCREENSHOT_REMOVED'::character varying)::text, ('REVIEW_REMOVED'::character varying)::text, ('ENTRY_REMOVED'::character varying)::text, ('LIST_REMOVED'::character varying)::text])))
);


--
-- Name: notification_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_preferences (
    profile_id uuid NOT NULL,
    follows_enabled boolean DEFAULT true NOT NULL,
    review_likes_enabled boolean DEFAULT true NOT NULL,
    list_likes_enabled boolean DEFAULT true NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    comments_enabled boolean DEFAULT true NOT NULL,
    screenshots_enabled boolean DEFAULT true NOT NULL,
    journal_likes_enabled boolean DEFAULT true NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    recipient_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    kind text NOT NULL,
    target_id uuid,
    target_title text,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    read_at timestamp(6) with time zone,
    CONSTRAINT notifications_kind_check CHECK ((kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text]))),
    CONSTRAINT notifications_not_self_check CHECK ((recipient_id <> actor_id))
);


--
-- Name: profile_image_changes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_image_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    kind public."ProfileImageKind" NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: profile_image_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_image_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    kind public."ProfileImageKind" NOT NULL,
    image_url text NOT NULL,
    remote_id text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: profile_infractions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_infractions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    reason character varying(160) NOT NULL,
    details character varying(1000),
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: profile_moderation_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_moderation_state (
    profile_id uuid NOT NULL,
    banned_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    banned_until timestamp(6) with time zone,
    reason character varying(500) NOT NULL,
    moderated_by uuid NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT moderation_state_future_check CHECK (((banned_until IS NULL) OR (banned_until > banned_at))),
    CONSTRAINT moderation_state_reason_check CHECK (((char_length(TRIM(BOTH FROM reason)) >= 3) AND (char_length(TRIM(BOTH FROM reason)) <= 500)))
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    device_label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);


--
-- Name: screenshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screenshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    public_id text DEFAULT public.new_public_id() NOT NULL,
    profile_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug text NOT NULL,
    description character varying(2200),
    contains_spoilers boolean DEFAULT false NOT NULL,
    visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility" NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    comments_scope text DEFAULT 'EVERYONE'::text NOT NULL,
    deleted_at timestamp(6) with time zone,
    image_url text NOT NULL,
    remote_id text,
    sensitive boolean DEFAULT false NOT NULL,
    sensitive_detected boolean DEFAULT false NOT NULL,
    CONSTRAINT screenshots_comments_scope_check CHECK ((comments_scope = ANY (ARRAY['EVERYONE'::text, 'FOLLOWERS'::text, 'NOBODY'::text]))),
    CONSTRAINT screenshots_description_check CHECK (((description IS NULL) OR ((char_length(TRIM(BOTH FROM description)) >= 1) AND (char_length(TRIM(BOTH FROM description)) <= 2200)))),
    CONSTRAINT screenshots_game_slug_check CHECK ((game_slug ~ '^[a-z0-9-]{1,80}$'::text)),
    CONSTRAINT screenshots_height_check CHECK (((height >= 1) AND (height <= 2560))),
    CONSTRAINT screenshots_igdb_id_check CHECK ((igdb_id > 0)),
    CONSTRAINT screenshots_image_url_check CHECK (((image_url IS NULL) OR public.valid_media_reference(image_url, profile_id, 'screenshots'::text))),
    CONSTRAINT screenshots_public_id_format CHECK ((public_id ~ '^[23456789A-HJ-NP-Za-km-z]{10}$'::text)),
    CONSTRAINT screenshots_width_check CHECK (((width >= 1) AND (width <= 2560)))
);


--
-- Name: COLUMN screenshots.sensitive; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.screenshots.sensitive IS 'Cover the image until the viewer asks for it. Separate from contains_spoilers, which is about a story rather than about who should see the picture.';


--
-- Name: COLUMN screenshots.sensitive_detected; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.screenshots.sensitive_detected IS 'The automatic check set this, not the author. Read-only to the author so a false positive stays distinguishable from a deliberate mark.';


--
-- Name: tierlist_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tierlist_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    list_id uuid NOT NULL,
    tier_id uuid NOT NULL,
    igdb_id integer NOT NULL,
    game_slug text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: tierlist_tiers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tierlist_tiers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    list_id uuid NOT NULL,
    label text NOT NULL,
    color text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: username_change_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.username_change_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    old_username character varying(32) NOT NULL,
    new_username character varying(32) NOT NULL,
    changed_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT username_history_different_check CHECK (((old_username)::text <> (new_username)::text))
);


--
-- Name: account; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth.account (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id text NOT NULL,
    provider_id text NOT NULL,
    user_id uuid NOT NULL,
    access_token text,
    refresh_token text,
    id_token text,
    access_token_expires_at timestamp without time zone,
    refresh_token_expires_at timestamp without time zone,
    scope text,
    password text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone NOT NULL,
    provider_email text,
    provider_username text,
    last_sign_in_at timestamp with time zone
);


--
-- Name: passkey; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth.passkey (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text,
    public_key text NOT NULL,
    user_id uuid NOT NULL,
    credential_id text NOT NULL,
    counter integer NOT NULL,
    device_type text NOT NULL,
    backed_up boolean NOT NULL,
    transports text,
    created_at timestamp without time zone,
    aaguid text
);


--
-- Name: rate_limit; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth.rate_limit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    count integer NOT NULL,
    last_request bigint NOT NULL
);


--
-- Name: session; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth.session (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    token text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone NOT NULL,
    ip_address text,
    user_agent text,
    user_id uuid NOT NULL,
    mfa_verified boolean DEFAULT false NOT NULL
);


--
-- Name: two_factor; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth.two_factor (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    secret text NOT NULL,
    backup_codes text NOT NULL,
    user_id uuid NOT NULL,
    verified boolean DEFAULT true,
    failed_verification_count integer DEFAULT 0,
    locked_until timestamp without time zone
);


--
-- Name: user; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth."user" (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    image text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    two_factor_enabled boolean DEFAULT false,
    legacy_mfa_reenrollment boolean DEFAULT false NOT NULL,
    legacy_passkey_reenrollment boolean DEFAULT false NOT NULL
);


--
-- Name: verification; Type: TABLE; Schema: uloggd_auth; Owner: -
--

CREATE TABLE uloggd_auth.verification (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    identifier text NOT NULL,
    value text NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: api_rate_events id; Type: DEFAULT; Schema: private; Owner: -
--

ALTER TABLE ONLY private.api_rate_events ALTER COLUMN id SET DEFAULT nextval('private.api_rate_events_id_seq'::regclass);


--
-- Name: rate_events id; Type: DEFAULT; Schema: private; Owner: -
--

ALTER TABLE ONLY private.rate_events ALTER COLUMN id SET DEFAULT nextval('private.rate_events_id_seq'::regclass);


--
-- Name: api_rate_events api_rate_events_pkey; Type: CONSTRAINT; Schema: private; Owner: -
--

ALTER TABLE ONLY private.api_rate_events
    ADD CONSTRAINT api_rate_events_pkey PRIMARY KEY (id);


--
-- Name: push_outbox push_outbox_pkey; Type: CONSTRAINT; Schema: private; Owner: -
--

ALTER TABLE ONLY private.push_outbox
    ADD CONSTRAINT push_outbox_pkey PRIMARY KEY (notification_id);


--
-- Name: rate_events rate_events_pkey; Type: CONSTRAINT; Schema: private; Owner: -
--

ALTER TABLE ONLY private.rate_events
    ADD CONSTRAINT rate_events_pkey PRIMARY KEY (id);


--
-- Name: api_keys api_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);


--
-- Name: api_keys api_keys_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_token_hash_key UNIQUE (token_hash);


--
-- Name: backloggd_imports backloggd_imports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.backloggd_imports
    ADD CONSTRAINT backloggd_imports_pkey PRIMARY KEY (id);


--
-- Name: blocks blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_pkey PRIMARY KEY (blocker_id, blocked_id);


--
-- Name: content_comments content_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_comments
    ADD CONSTRAINT content_comments_pkey PRIMARY KEY (id);


--
-- Name: content_likes content_likes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_likes
    ADD CONSTRAINT content_likes_pkey PRIMARY KEY (profile_id, content_type, content_id);


--
-- Name: content_views content_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_views
    ADD CONSTRAINT content_views_pkey PRIMARY KEY (id);


--
-- Name: diary_entries diary_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entries
    ADD CONSTRAINT diary_entries_pkey PRIMARY KEY (id);


--
-- Name: diary_entry_events diary_entry_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_events
    ADD CONSTRAINT diary_entry_events_pkey PRIMARY KEY (id);


--
-- Name: diary_entry_images diary_entry_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_images
    ADD CONSTRAINT diary_entry_images_pkey PRIMARY KEY (id);


--
-- Name: drafts drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drafts
    ADD CONSTRAINT drafts_pkey PRIMARY KEY (id);


--
-- Name: drafts drafts_public_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drafts
    ADD CONSTRAINT drafts_public_id_key UNIQUE (public_id);


--
-- Name: follow_requests follow_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follow_requests
    ADD CONSTRAINT follow_requests_pkey PRIMARY KEY (requester_id, target_id);


--
-- Name: follows follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_pkey PRIMARY KEY (follower_id, following_id);


--
-- Name: game_awards game_awards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_awards
    ADD CONSTRAINT game_awards_pkey PRIMARY KEY (id);


--
-- Name: game_awards game_awards_public_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_awards
    ADD CONSTRAINT game_awards_public_id_key UNIQUE (public_id);


--
-- Name: game_list_items game_list_items_list_id_igdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_list_items
    ADD CONSTRAINT game_list_items_list_id_igdb_id_key UNIQUE (list_id, igdb_id);


--
-- Name: game_list_items game_list_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_list_items
    ADD CONSTRAINT game_list_items_pkey PRIMARY KEY (id);


--
-- Name: game_lists game_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_lists
    ADD CONSTRAINT game_lists_pkey PRIMARY KEY (id);


--
-- Name: ignored_games ignored_games_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ignored_games
    ADD CONSTRAINT ignored_games_pkey PRIMARY KEY (profile_id, igdb_id);


--
-- Name: journeys journeys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journeys
    ADD CONSTRAINT journeys_pkey PRIMARY KEY (id);


--
-- Name: library_entries library_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.library_entries
    ADD CONSTRAINT library_entries_pkey PRIMARY KEY (id);


--
-- Name: list_folder_items list_folder_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_folder_items
    ADD CONSTRAINT list_folder_items_pkey PRIMARY KEY (folder_id, list_id);


--
-- Name: list_folders list_folders_name_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_folders
    ADD CONSTRAINT list_folders_name_unique UNIQUE (profile_id, name);


--
-- Name: list_folders list_folders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_folders
    ADD CONSTRAINT list_folders_pkey PRIMARY KEY (id);


--
-- Name: media_delete_queue media_delete_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_delete_queue
    ADD CONSTRAINT media_delete_queue_pkey PRIMARY KEY (storage_key);


--
-- Name: media_migrations media_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.media_migrations
    ADD CONSTRAINT media_migrations_pkey PRIMARY KEY (profile_id, kind, legacy_url);


--
-- Name: mineral_grants mineral_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_grants
    ADD CONSTRAINT mineral_grants_pkey PRIMARY KEY (id);


--
-- Name: mineral_grants mineral_grants_profile_id_level_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_grants
    ADD CONSTRAINT mineral_grants_profile_id_level_key UNIQUE (profile_id, level);


--
-- Name: mineral_transfer_items mineral_transfer_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_transfer_items
    ADD CONSTRAINT mineral_transfer_items_pkey PRIMARY KEY (transfer_id, mineral);


--
-- Name: mineral_transfers mineral_transfers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_transfers
    ADD CONSTRAINT mineral_transfers_pkey PRIMARY KEY (id);


--
-- Name: moderation_actions moderation_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_actions
    ADD CONSTRAINT moderation_actions_pkey PRIMARY KEY (id);


--
-- Name: notification_preferences notification_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_pkey PRIMARY KEY (profile_id);


--
-- Name: notifications notifications_event_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_event_key UNIQUE NULLS NOT DISTINCT (recipient_id, actor_id, kind, target_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: profile_comments profile_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_comments
    ADD CONSTRAINT profile_comments_pkey PRIMARY KEY (id);


--
-- Name: profile_image_changes profile_image_changes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_image_changes
    ADD CONSTRAINT profile_image_changes_pkey PRIMARY KEY (id);


--
-- Name: profile_image_history profile_image_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_image_history
    ADD CONSTRAINT profile_image_history_pkey PRIMARY KEY (id);


--
-- Name: profile_image_history profile_image_history_profile_id_kind_image_url_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_image_history
    ADD CONSTRAINT profile_image_history_profile_id_kind_image_url_key UNIQUE (profile_id, kind, image_url);


--
-- Name: profile_infractions profile_infractions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_infractions
    ADD CONSTRAINT profile_infractions_pkey PRIMARY KEY (id);


--
-- Name: profile_moderation_state profile_moderation_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_moderation_state
    ADD CONSTRAINT profile_moderation_state_pkey PRIMARY KEY (profile_id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);


--
-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (id);


--
-- Name: screenshots screenshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screenshots
    ADD CONSTRAINT screenshots_pkey PRIMARY KEY (id);


--
-- Name: screenshots screenshots_public_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screenshots
    ADD CONSTRAINT screenshots_public_id_key UNIQUE (public_id);


--
-- Name: tierlist_items tierlist_items_list_id_igdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tierlist_items
    ADD CONSTRAINT tierlist_items_list_id_igdb_id_key UNIQUE (list_id, igdb_id);


--
-- Name: tierlist_items tierlist_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tierlist_items
    ADD CONSTRAINT tierlist_items_pkey PRIMARY KEY (id);


--
-- Name: tierlist_tiers tierlist_tiers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tierlist_tiers
    ADD CONSTRAINT tierlist_tiers_pkey PRIMARY KEY (id);


--
-- Name: user_games user_games_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_games
    ADD CONSTRAINT user_games_pkey PRIMARY KEY (id);


--
-- Name: user_games user_games_profile_id_igdb_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_games
    ADD CONSTRAINT user_games_profile_id_igdb_id_key UNIQUE (profile_id, igdb_id);


--
-- Name: username_change_history username_change_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.username_change_history
    ADD CONSTRAINT username_change_history_pkey PRIMARY KEY (id);


--
-- Name: account account_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.account
    ADD CONSTRAINT account_pkey PRIMARY KEY (id);


--
-- Name: passkey passkey_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.passkey
    ADD CONSTRAINT passkey_pkey PRIMARY KEY (id);


--
-- Name: rate_limit rate_limit_key_unique; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.rate_limit
    ADD CONSTRAINT rate_limit_key_unique UNIQUE (key);


--
-- Name: rate_limit rate_limit_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.rate_limit
    ADD CONSTRAINT rate_limit_pkey PRIMARY KEY (id);


--
-- Name: session session_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.session
    ADD CONSTRAINT session_pkey PRIMARY KEY (id);


--
-- Name: session session_token_unique; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.session
    ADD CONSTRAINT session_token_unique UNIQUE (token);


--
-- Name: two_factor two_factor_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.two_factor
    ADD CONSTRAINT two_factor_pkey PRIMARY KEY (id);


--
-- Name: user user_email_unique; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth."user"
    ADD CONSTRAINT user_email_unique UNIQUE (email);


--
-- Name: user user_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth."user"
    ADD CONSTRAINT user_pkey PRIMARY KEY (id);


--
-- Name: verification verification_pkey; Type: CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.verification
    ADD CONSTRAINT verification_pkey PRIMARY KEY (id);


--
-- Name: api_rate_events_window_idx; Type: INDEX; Schema: private; Owner: -
--

CREATE INDEX api_rate_events_window_idx ON private.api_rate_events USING btree (key_id, bucket, created_at DESC);


--
-- Name: push_outbox_available_idx; Type: INDEX; Schema: private; Owner: -
--

CREATE INDEX push_outbox_available_idx ON private.push_outbox USING btree (available_at, created_at) WHERE (state = ANY (ARRAY['pending'::text, 'processing'::text]));


--
-- Name: push_outbox_completed_idx; Type: INDEX; Schema: private; Owner: -
--

CREATE INDEX push_outbox_completed_idx ON private.push_outbox USING btree (completed_at) WHERE (state = ANY (ARRAY['delivered'::text, 'dead'::text]));


--
-- Name: rate_events_window_idx; Type: INDEX; Schema: private; Owner: -
--

CREATE INDEX rate_events_window_idx ON private.rate_events USING btree (profile_id, action, created_at DESC);


--
-- Name: api_keys_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX api_keys_profile_idx ON public.api_keys USING btree (profile_id, created_at DESC);


--
-- Name: backloggd_imports_profile_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX backloggd_imports_profile_created_idx ON public.backloggd_imports USING btree (profile_id, created_at DESC);


--
-- Name: blocks_blocked_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_blocked_id_idx ON public.blocks USING btree (blocked_id);


--
-- Name: content_comments_author_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX content_comments_author_created_idx ON public.content_comments USING btree (author_id, created_at DESC);


--
-- Name: content_comments_parent_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX content_comments_parent_created_idx ON public.content_comments USING btree (parent_id, created_at);


--
-- Name: content_comments_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX content_comments_public_id_key ON public.content_comments USING btree (public_id);


--
-- Name: content_comments_target_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX content_comments_target_created_idx ON public.content_comments USING btree (content_type, content_id, created_at);


--
-- Name: content_likes_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX content_likes_target_idx ON public.content_likes USING btree (content_type, content_id);


--
-- Name: content_views_game_uk; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX content_views_game_uk ON public.content_views USING btree (viewer_id, game_igdb_id) WHERE (content_type = 'game'::text);


--
-- Name: content_views_list_uk; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX content_views_list_uk ON public.content_views USING btree (viewer_id, list_id) WHERE (content_type = 'list'::text);


--
-- Name: content_views_profile_uk; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX content_views_profile_uk ON public.content_views USING btree (viewer_id, target_profile_id) WHERE (content_type = 'profile'::text);


--
-- Name: content_views_recent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX content_views_recent_idx ON public.content_views USING btree (viewer_id, content_type, viewed_at DESC);


--
-- Name: diary_entries_game_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_game_created_idx ON public.diary_entries USING btree (igdb_id, created_at DESC);


--
-- Name: diary_entries_journey_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_journey_idx ON public.diary_entries USING btree (journey_id);


--
-- Name: diary_entries_one_open_per_profile; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX diary_entries_one_open_per_profile ON public.diary_entries USING btree (profile_id) WHERE (open_since IS NOT NULL);


--
-- Name: diary_entries_profile_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_profile_created_idx ON public.diary_entries USING btree (profile_id, created_at DESC);


--
-- Name: diary_entries_profile_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_profile_date_idx ON public.diary_entries USING btree (profile_id, played_on DESC, created_at DESC);


--
-- Name: diary_entries_profile_game_day_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_profile_game_day_idx ON public.diary_entries USING btree (profile_id, igdb_id, played_on, started_at);


--
-- Name: diary_entries_profile_game_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_profile_game_idx ON public.diary_entries USING btree (profile_id, igdb_id);


--
-- Name: diary_entries_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_profile_idx ON public.diary_entries USING btree (profile_id);


--
-- Name: diary_entries_public_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_public_created_idx ON public.diary_entries USING btree (created_at DESC) WHERE (visibility = 'PUBLIC'::public."Visibility");


--
-- Name: diary_entries_public_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_public_date_idx ON public.diary_entries USING btree (played_on DESC, created_at DESC) WHERE (visibility = 'PUBLIC'::public."Visibility");


--
-- Name: diary_entries_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX diary_entries_public_id_key ON public.diary_entries USING btree (public_id);


--
-- Name: diary_entries_search_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entries_search_trgm_idx ON public.diary_entries USING gin (game_slug public.gin_trgm_ops, note public.gin_trgm_ops);


--
-- Name: diary_entry_events_entry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entry_events_entry_idx ON public.diary_entry_events USING btree (entry_id, at);


--
-- Name: diary_entry_images_entry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX diary_entry_images_entry_idx ON public.diary_entry_images USING btree (entry_id, "position");


--
-- Name: drafts_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX drafts_owner_idx ON public.drafts USING btree (profile_id, updated_at DESC, id DESC);


--
-- Name: follow_requests_target_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX follow_requests_target_created_idx ON public.follow_requests USING btree (target_id, created_at DESC);


--
-- Name: follows_follower_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX follows_follower_created_idx ON public.follows USING btree (follower_id, created_at DESC);


--
-- Name: follows_following_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX follows_following_id_created_at_idx ON public.follows USING btree (following_id, created_at);


--
-- Name: game_awards_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_awards_owner_idx ON public.game_awards USING btree (profile_id, updated_at DESC, id DESC);


--
-- Name: game_awards_public_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_awards_public_idx ON public.game_awards USING btree (updated_at DESC, id DESC) WHERE ((status = 'PUBLISHED'::text) AND (visibility = 'PUBLIC'::public."Visibility"));


--
-- Name: game_list_items_list_id_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_list_items_list_id_position_idx ON public.game_list_items USING btree (list_id, "position");


--
-- Name: game_lists_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_lists_name_trgm_idx ON public.game_lists USING gin (name public.gin_trgm_ops);


--
-- Name: game_lists_profile_id_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_lists_profile_id_updated_at_idx ON public.game_lists USING btree (profile_id, updated_at);


--
-- Name: game_lists_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_lists_profile_idx ON public.game_lists USING btree (profile_id);


--
-- Name: game_lists_profile_visibility_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX game_lists_profile_visibility_updated_idx ON public.game_lists USING btree (profile_id, visibility, updated_at DESC);


--
-- Name: game_lists_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX game_lists_public_id_key ON public.game_lists USING btree (public_id);


--
-- Name: journeys_library_entry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journeys_library_entry_idx ON public.journeys USING btree (library_entry_id) WHERE (library_entry_id IS NOT NULL);


--
-- Name: journeys_profile_game_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journeys_profile_game_idx ON public.journeys USING btree (profile_id, igdb_id, created_at);


--
-- Name: journeys_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journeys_profile_idx ON public.journeys USING btree (profile_id);


--
-- Name: journeys_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX journeys_public_id_key ON public.journeys USING btree (public_id);


--
-- Name: journeys_title_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journeys_title_trgm_idx ON public.journeys USING gin (title public.gin_trgm_ops);


--
-- Name: library_entries_platform_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX library_entries_platform_idx ON public.library_entries USING btree (profile_id, platform_id) WHERE (platform_id IS NOT NULL);


--
-- Name: library_entries_profile_game_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX library_entries_profile_game_idx ON public.library_entries USING btree (profile_id, igdb_id);


--
-- Name: library_entries_profile_recent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX library_entries_profile_recent_idx ON public.library_entries USING btree (profile_id, created_at DESC, id DESC);


--
-- Name: library_entries_search_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX library_entries_search_trgm_idx ON public.library_entries USING gin (game_slug public.gin_trgm_ops, lower((COALESCE(edition, ''::character varying))::text) public.gin_trgm_ops, lower((COALESCE(platform_name, ''::character varying))::text) public.gin_trgm_ops);


--
-- Name: list_folder_items_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX list_folder_items_list_idx ON public.list_folder_items USING btree (list_id);


--
-- Name: list_folders_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX list_folders_profile_idx ON public.list_folders USING btree (profile_id, "position", created_at);


--
-- Name: list_folders_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX list_folders_public_id_key ON public.list_folders USING btree (public_id);


--
-- Name: mineral_grants_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mineral_grants_profile_idx ON public.mineral_grants USING btree (profile_id, created_at DESC);


--
-- Name: mineral_transfers_recipient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mineral_transfers_recipient_idx ON public.mineral_transfers USING btree (recipient_id, created_at DESC);


--
-- Name: mineral_transfers_sender_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mineral_transfers_sender_idx ON public.mineral_transfers USING btree (sender_id, created_at DESC);


--
-- Name: moderation_actions_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX moderation_actions_created_idx ON public.moderation_actions USING btree (created_at DESC);


--
-- Name: moderation_actions_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX moderation_actions_target_idx ON public.moderation_actions USING btree (target_profile_id, created_at DESC);


--
-- Name: moderation_state_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX moderation_state_active_idx ON public.profile_moderation_state USING btree (banned_until);


--
-- Name: notifications_recipient_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_recipient_created_idx ON public.notifications USING btree (recipient_id, created_at DESC);


--
-- Name: notifications_recipient_unread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_recipient_unread_idx ON public.notifications USING btree (recipient_id, created_at DESC) WHERE (read_at IS NULL);


--
-- Name: profile_comments_author_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_comments_author_created_idx ON public.profile_comments USING btree (author_id, created_at DESC);


--
-- Name: profile_comments_author_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_comments_author_idx ON public.profile_comments USING btree (author_id);


--
-- Name: profile_comments_parent_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_comments_parent_created_idx ON public.profile_comments USING btree (parent_id, created_at);


--
-- Name: profile_comments_profile_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_comments_profile_created_idx ON public.profile_comments USING btree (profile_id, created_at DESC);


--
-- Name: profile_comments_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX profile_comments_public_id_key ON public.profile_comments USING btree (public_id);


--
-- Name: profile_image_changes_window_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_image_changes_window_idx ON public.profile_image_changes USING btree (profile_id, created_at DESC);


--
-- Name: profile_image_history_lookup_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_image_history_lookup_idx ON public.profile_image_history USING btree (profile_id, kind, created_at DESC);


--
-- Name: profile_infractions_profile_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profile_infractions_profile_id_created_at_idx ON public.profile_infractions USING btree (profile_id, created_at DESC);


--
-- Name: profiles_discovery_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profiles_discovery_created_idx ON public.profiles USING btree (created_at DESC) WHERE (username IS NOT NULL);


--
-- Name: profiles_search_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profiles_search_trgm_idx ON public.profiles USING gin (username public.gin_trgm_ops, display_name public.gin_trgm_ops) WHERE (username IS NOT NULL);


--
-- Name: profiles_steam_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX profiles_steam_id_key ON public.profiles USING btree (steam_id) WHERE (steam_id IS NOT NULL);


--
-- Name: profiles_twitch_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX profiles_twitch_user_id_key ON public.profiles USING btree (twitch_user_id) WHERE (twitch_user_id IS NOT NULL);


--
-- Name: profiles_username_lower_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX profiles_username_lower_unique ON public.profiles USING btree (lower((username)::text)) WHERE (username IS NOT NULL);


--
-- Name: profiles_verified_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX profiles_verified_idx ON public.profiles USING btree (verified) WHERE (verified = true);


--
-- Name: push_subscriptions_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_subscriptions_profile_idx ON public.push_subscriptions USING btree (profile_id);


--
-- Name: reports_one_open_profile_comment_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reports_one_open_profile_comment_idx ON public.reports USING btree (reporter_id, content_id) WHERE (((content_type)::text = 'PROFILE_COMMENT'::text) AND (status = ANY (ARRAY['OPEN'::public."ReportStatus", 'REVIEWING'::public."ReportStatus"])));


--
-- Name: reports_one_open_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reports_one_open_profile_idx ON public.reports USING btree (reporter_id, target_profile_id) WHERE (((content_type)::text = 'PROFILE'::text) AND (status = ANY (ARRAY['OPEN'::public."ReportStatus", 'REVIEWING'::public."ReportStatus"])));


--
-- Name: reports_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_status_created_at_idx ON public.reports USING btree (status, created_at);


--
-- Name: reports_target_profile_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_target_profile_id_idx ON public.reports USING btree (target_profile_id);


--
-- Name: reviews_igdb_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_igdb_id_created_at_idx ON public.reviews USING btree (igdb_id, created_at);


--
-- Name: reviews_journey_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_journey_idx ON public.reviews USING btree (journey_id);


--
-- Name: reviews_profile_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_profile_created_idx ON public.reviews USING btree (profile_id, created_at DESC);


--
-- Name: reviews_profile_game_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_profile_game_created_idx ON public.reviews USING btree (profile_id, igdb_id, created_at DESC);


--
-- Name: reviews_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_profile_idx ON public.reviews USING btree (profile_id);


--
-- Name: reviews_public_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_public_created_idx ON public.reviews USING btree (created_at DESC) WHERE (visibility = 'PUBLIC'::public."Visibility");


--
-- Name: reviews_public_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reviews_public_id_key ON public.reviews USING btree (public_id);


--
-- Name: reviews_search_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_search_trgm_idx ON public.reviews USING gin (game_slug public.gin_trgm_ops, title public.gin_trgm_ops, content public.gin_trgm_ops, platform public.gin_trgm_ops);


--
-- Name: screenshots_game_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_game_created_idx ON public.screenshots USING btree (igdb_id, created_at DESC);


--
-- Name: screenshots_live_profile_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_live_profile_created_idx ON public.screenshots USING btree (profile_id, created_at DESC) WHERE (deleted_at IS NULL);


--
-- Name: screenshots_profile_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_profile_created_idx ON public.screenshots USING btree (profile_id, created_at DESC);


--
-- Name: screenshots_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_profile_idx ON public.screenshots USING btree (profile_id);


--
-- Name: screenshots_public_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_public_created_idx ON public.screenshots USING btree (created_at DESC) WHERE (visibility = 'PUBLIC'::public."Visibility");


--
-- Name: screenshots_public_live_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_public_live_created_idx ON public.screenshots USING btree (created_at DESC) WHERE ((visibility = 'PUBLIC'::public."Visibility") AND (deleted_at IS NULL));


--
-- Name: screenshots_search_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screenshots_search_trgm_idx ON public.screenshots USING gin (game_slug public.gin_trgm_ops, description public.gin_trgm_ops);


--
-- Name: tierlist_items_tier_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tierlist_items_tier_position_idx ON public.tierlist_items USING btree (tier_id, "position");


--
-- Name: tierlist_tiers_list_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tierlist_tiers_list_position_idx ON public.tierlist_tiers USING btree (list_id, "position");


--
-- Name: user_games_community_rating_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_community_rating_idx ON public.user_games USING btree (igdb_id) INCLUDE (profile_id, quick_rating) WHERE (quick_rating IS NOT NULL);


--
-- Name: user_games_igdb_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_igdb_id_idx ON public.user_games USING btree (igdb_id);


--
-- Name: user_games_profile_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_profile_id_status_idx ON public.user_games USING btree (profile_id, status);


--
-- Name: user_games_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_profile_idx ON public.user_games USING btree (profile_id);


--
-- Name: user_games_profile_igdb_card_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_profile_igdb_card_state_idx ON public.user_games USING btree (profile_id, igdb_id) INCLUDE (status, playing, backlog, wishlist, liked, quick_rating, custom_cover_url);


--
-- Name: user_games_profile_rated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_profile_rated_idx ON public.user_games USING btree (profile_id) WHERE (quick_rating IS NOT NULL);


--
-- Name: user_games_profile_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_profile_updated_idx ON public.user_games USING btree (profile_id, updated_at DESC);


--
-- Name: user_games_rated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_games_rated_idx ON public.user_games USING btree (igdb_id) INCLUDE (quick_rating) WHERE (quick_rating IS NOT NULL);


--
-- Name: username_history_old_changed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX username_history_old_changed_idx ON public.username_change_history USING btree (lower((old_username)::text), changed_at DESC);


--
-- Name: username_history_profile_changed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX username_history_profile_changed_idx ON public.username_change_history USING btree (profile_id, changed_at DESC);


--
-- Name: account_provider_identity_unique; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE UNIQUE INDEX account_provider_identity_unique ON uloggd_auth.account USING btree (provider_id, account_id);


--
-- Name: account_userId_idx; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE INDEX "account_userId_idx" ON uloggd_auth.account USING btree (user_id);


--
-- Name: passkey_credentialID_unique; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE UNIQUE INDEX "passkey_credentialID_unique" ON uloggd_auth.passkey USING btree (credential_id);


--
-- Name: passkey_userId_idx; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE INDEX "passkey_userId_idx" ON uloggd_auth.passkey USING btree (user_id);


--
-- Name: session_userId_idx; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE INDEX "session_userId_idx" ON uloggd_auth.session USING btree (user_id);


--
-- Name: twoFactor_secret_idx; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE INDEX "twoFactor_secret_idx" ON uloggd_auth.two_factor USING btree (secret);


--
-- Name: twoFactor_userId_unique; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE UNIQUE INDEX "twoFactor_userId_unique" ON uloggd_auth.two_factor USING btree (user_id);


--
-- Name: verification_identifier_idx; Type: INDEX; Schema: uloggd_auth; Owner: -
--

CREATE INDEX verification_identifier_idx ON uloggd_auth.verification USING btree (identifier);


--
-- Name: screenshots cleanup_screenshot_notifications; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER cleanup_screenshot_notifications BEFORE DELETE ON public.screenshots FOR EACH ROW EXECUTE FUNCTION public.cleanup_screenshot_notifications();


--
-- Name: content_comments content_comment_notification_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER content_comment_notification_activity AFTER INSERT ON public.content_comments FOR EACH ROW EXECUTE FUNCTION public.notify_content_comment_activity();


--
-- Name: content_likes content_likes_notification_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER content_likes_notification_activity AFTER INSERT OR DELETE ON public.content_likes FOR EACH ROW EXECUTE FUNCTION public.notify_content_like_activity();


--
-- Name: drafts draft_media_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER draft_media_cleanup AFTER DELETE OR UPDATE OF image_url ON public.drafts FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('image_url');


--
-- Name: drafts drafts_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER drafts_guard BEFORE INSERT OR UPDATE ON public.drafts FOR EACH ROW EXECUTE FUNCTION private.guard_draft();


--
-- Name: follows follows_notification_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER follows_notification_activity AFTER INSERT OR DELETE ON public.follows FOR EACH ROW EXECUTE FUNCTION public.notify_follow_activity();


--
-- Name: game_awards game_awards_forget_social; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER game_awards_forget_social AFTER DELETE ON public.game_awards FOR EACH ROW EXECUTE FUNCTION private.forget_award_social();


--
-- Name: game_awards game_awards_validate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER game_awards_validate BEFORE INSERT OR UPDATE ON public.game_awards FOR EACH ROW EXECUTE FUNCTION private.validate_game_award();


--
-- Name: diary_entry_images journal_media_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER journal_media_cleanup AFTER DELETE OR UPDATE OF image_url ON public.diary_entry_images FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('image_url');


--
-- Name: notifications notifications_dispatch_push; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER notifications_dispatch_push AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION private.dispatch_push();


--
-- Name: profile_comments profile_comments_notification_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER profile_comments_notification_activity AFTER INSERT ON public.profile_comments FOR EACH ROW EXECUTE FUNCTION public.notify_profile_comment_activity();


--
-- Name: profile_image_history profile_history_media_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER profile_history_media_cleanup AFTER DELETE OR UPDATE OF image_url ON public.profile_image_history FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('image_url');


--
-- Name: profiles profile_media_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER profile_media_cleanup AFTER DELETE OR UPDATE OF avatar_url, banner_url ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('avatar_url', 'banner_url');


--
-- Name: profiles profiles_birth_date_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER profiles_birth_date_immutable BEFORE UPDATE OF birth_date, age_assurance_method, age_assured_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.prevent_birth_date_change();


--
-- Name: content_comments rate_limit_content_comments; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER rate_limit_content_comments BEFORE INSERT ON public.content_comments FOR EACH ROW EXECUTE FUNCTION private.rate_limit_comment();


--
-- Name: content_likes rate_limit_content_likes; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER rate_limit_content_likes BEFORE INSERT ON public.content_likes FOR EACH ROW EXECUTE FUNCTION private.rate_limit_like();


--
-- Name: follow_requests rate_limit_follow_requests; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER rate_limit_follow_requests BEFORE INSERT ON public.follow_requests FOR EACH ROW EXECUTE FUNCTION private.rate_limit_follow();


--
-- Name: follows rate_limit_follows; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER rate_limit_follows BEFORE INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION private.rate_limit_follow();


--
-- Name: game_lists rate_limit_game_lists; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER rate_limit_game_lists BEFORE INSERT ON public.game_lists FOR EACH ROW EXECUTE FUNCTION private.rate_limit_list();


--
-- Name: blocks require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.blocks FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: content_likes require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.content_likes FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: diary_entries require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.diary_entries FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: drafts require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.drafts FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: follows require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.follows FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: game_awards require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.game_awards FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: game_list_items require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.game_list_items FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: game_lists require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.game_lists FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: profile_comments require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.profile_comments FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: profiles require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: reports require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: reviews require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: user_games require_mfa_for_mutation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER require_mfa_for_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.user_games FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();


--
-- Name: screenshots screenshot_media_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER screenshot_media_cleanup AFTER DELETE OR UPDATE OF image_url ON public.screenshots FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('image_url');


--
-- Name: content_comments settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.content_comments REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_comment();


--
-- Name: diary_entries settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.diary_entries REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_activity();


--
-- Name: game_lists settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.game_lists REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_activity();


--
-- Name: journeys settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.journeys REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_activity();


--
-- Name: profile_comments settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.profile_comments REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_comment();


--
-- Name: reviews settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.reviews REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_activity();


--
-- Name: screenshots settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.screenshots REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_activity();


--
-- Name: user_games settle_minerals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER settle_minerals AFTER INSERT ON public.user_games REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION private.settle_minerals_after_activity();


--
-- Name: user on_uloggd_user_created; Type: TRIGGER; Schema: uloggd_auth; Owner: -
--

CREATE TRIGGER on_uloggd_user_created AFTER INSERT ON uloggd_auth."user" FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


--
-- Name: push_outbox push_outbox_notification_id_fkey; Type: FK CONSTRAINT; Schema: private; Owner: -
--

ALTER TABLE ONLY private.push_outbox
    ADD CONSTRAINT push_outbox_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE CASCADE;


--
-- Name: api_keys api_keys_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: backloggd_imports backloggd_imports_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.backloggd_imports
    ADD CONSTRAINT backloggd_imports_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: blocks blocks_blocked_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: blocks blocks_blocker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: content_comments content_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_comments
    ADD CONSTRAINT content_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: content_comments content_comments_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_comments
    ADD CONSTRAINT content_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.content_comments(id) ON DELETE CASCADE;


--
-- Name: content_likes content_likes_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_likes
    ADD CONSTRAINT content_likes_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: content_views content_views_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_views
    ADD CONSTRAINT content_views_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.game_lists(id) ON DELETE CASCADE;


--
-- Name: content_views content_views_target_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_views
    ADD CONSTRAINT content_views_target_profile_id_fkey FOREIGN KEY (target_profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: content_views content_views_viewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_views
    ADD CONSTRAINT content_views_viewer_id_fkey FOREIGN KEY (viewer_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: diary_entries diary_entries_journey_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entries
    ADD CONSTRAINT diary_entries_journey_id_fkey FOREIGN KEY (journey_id) REFERENCES public.journeys(id) ON DELETE CASCADE;


--
-- Name: diary_entries diary_entries_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entries
    ADD CONSTRAINT diary_entries_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: diary_entry_events diary_entry_events_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_events
    ADD CONSTRAINT diary_entry_events_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.diary_entries(id) ON DELETE CASCADE;


--
-- Name: diary_entry_events diary_entry_events_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_events
    ADD CONSTRAINT diary_entry_events_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: diary_entry_events diary_entry_events_screenshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_events
    ADD CONSTRAINT diary_entry_events_screenshot_id_fkey FOREIGN KEY (screenshot_id) REFERENCES public.screenshots(id) ON DELETE SET NULL;


--
-- Name: diary_entry_images diary_entry_images_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_images
    ADD CONSTRAINT diary_entry_images_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.diary_entries(id) ON DELETE CASCADE;


--
-- Name: diary_entry_images diary_entry_images_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry_images
    ADD CONSTRAINT diary_entry_images_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: drafts drafts_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drafts
    ADD CONSTRAINT drafts_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: follow_requests follow_requests_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follow_requests
    ADD CONSTRAINT follow_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: follow_requests follow_requests_target_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follow_requests
    ADD CONSTRAINT follow_requests_target_id_fkey FOREIGN KEY (target_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: follows follows_follower_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_follower_id_fkey FOREIGN KEY (follower_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: follows follows_following_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_following_id_fkey FOREIGN KEY (following_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: game_awards game_awards_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_awards
    ADD CONSTRAINT game_awards_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: game_list_items game_list_items_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_list_items
    ADD CONSTRAINT game_list_items_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.game_lists(id) ON DELETE CASCADE;


--
-- Name: game_lists game_lists_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_lists
    ADD CONSTRAINT game_lists_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: ignored_games ignored_games_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ignored_games
    ADD CONSTRAINT ignored_games_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: journeys journeys_library_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journeys
    ADD CONSTRAINT journeys_library_entry_id_fkey FOREIGN KEY (library_entry_id) REFERENCES public.library_entries(id) ON DELETE SET NULL;


--
-- Name: journeys journeys_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journeys
    ADD CONSTRAINT journeys_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: library_entries library_entries_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.library_entries
    ADD CONSTRAINT library_entries_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: list_folder_items list_folder_items_folder_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_folder_items
    ADD CONSTRAINT list_folder_items_folder_id_fkey FOREIGN KEY (folder_id) REFERENCES public.list_folders(id) ON DELETE CASCADE;


--
-- Name: list_folder_items list_folder_items_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_folder_items
    ADD CONSTRAINT list_folder_items_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.game_lists(id) ON DELETE CASCADE;


--
-- Name: list_folders list_folders_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.list_folders
    ADD CONSTRAINT list_folders_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: mineral_grants mineral_grants_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_grants
    ADD CONSTRAINT mineral_grants_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: mineral_transfer_items mineral_transfer_items_transfer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_transfer_items
    ADD CONSTRAINT mineral_transfer_items_transfer_id_fkey FOREIGN KEY (transfer_id) REFERENCES public.mineral_transfers(id) ON DELETE CASCADE;


--
-- Name: mineral_transfers mineral_transfers_recipient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_transfers
    ADD CONSTRAINT mineral_transfers_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: mineral_transfers mineral_transfers_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mineral_transfers
    ADD CONSTRAINT mineral_transfers_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: moderation_actions moderation_actions_moderator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_actions
    ADD CONSTRAINT moderation_actions_moderator_id_fkey FOREIGN KEY (moderator_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;


--
-- Name: moderation_actions moderation_actions_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_actions
    ADD CONSTRAINT moderation_actions_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE SET NULL;


--
-- Name: moderation_actions moderation_actions_target_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_actions
    ADD CONSTRAINT moderation_actions_target_profile_id_fkey FOREIGN KEY (target_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: notification_preferences notification_preferences_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_recipient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profile_comments profile_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_comments
    ADD CONSTRAINT profile_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profile_comments profile_comments_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_comments
    ADD CONSTRAINT profile_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.profile_comments(id) ON DELETE CASCADE;


--
-- Name: profile_comments profile_comments_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_comments
    ADD CONSTRAINT profile_comments_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profile_image_changes profile_image_changes_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_image_changes
    ADD CONSTRAINT profile_image_changes_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profile_image_history profile_image_history_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_image_history
    ADD CONSTRAINT profile_image_history_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profile_infractions profile_infractions_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_infractions
    ADD CONSTRAINT profile_infractions_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profile_moderation_state profile_moderation_state_moderated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_moderation_state
    ADD CONSTRAINT profile_moderation_state_moderated_by_fkey FOREIGN KEY (moderated_by) REFERENCES public.profiles(id) ON DELETE RESTRICT;


--
-- Name: profile_moderation_state profile_moderation_state_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_moderation_state
    ADD CONSTRAINT profile_moderation_state_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES uloggd_auth."user"(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: push_subscriptions push_subscriptions_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: reports reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: reports reports_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: reports reports_target_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_target_profile_id_fkey FOREIGN KEY (target_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: reviews reviews_journey_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_journey_id_fkey FOREIGN KEY (journey_id) REFERENCES public.journeys(id) ON DELETE SET NULL;


--
-- Name: reviews reviews_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: screenshots screenshots_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screenshots
    ADD CONSTRAINT screenshots_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: tierlist_items tierlist_items_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tierlist_items
    ADD CONSTRAINT tierlist_items_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.game_lists(id) ON DELETE CASCADE;


--
-- Name: tierlist_items tierlist_items_tier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tierlist_items
    ADD CONSTRAINT tierlist_items_tier_id_fkey FOREIGN KEY (tier_id) REFERENCES public.tierlist_tiers(id) ON DELETE CASCADE;


--
-- Name: tierlist_tiers tierlist_tiers_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tierlist_tiers
    ADD CONSTRAINT tierlist_tiers_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.game_lists(id) ON DELETE CASCADE;


--
-- Name: user_games user_games_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_games
    ADD CONSTRAINT user_games_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: username_change_history username_change_history_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.username_change_history
    ADD CONSTRAINT username_change_history_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: account account_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.account
    ADD CONSTRAINT account_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES uloggd_auth."user"(id) ON DELETE CASCADE;


--
-- Name: passkey passkey_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.passkey
    ADD CONSTRAINT passkey_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES uloggd_auth."user"(id) ON DELETE CASCADE;


--
-- Name: session session_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.session
    ADD CONSTRAINT session_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES uloggd_auth."user"(id) ON DELETE CASCADE;


--
-- Name: two_factor two_factor_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: uloggd_auth; Owner: -
--

ALTER TABLE ONLY uloggd_auth.two_factor
    ADD CONSTRAINT two_factor_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES uloggd_auth."user"(id) ON DELETE CASCADE;


--
-- Name: api_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: api_keys api_keys_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY api_keys_read ON public.api_keys FOR SELECT USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: diary_entry_images backend_owned_diary_images; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY backend_owned_diary_images ON public.diary_entry_images TO uloggd_backend USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: drafts backend_owned_drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY backend_owned_drafts ON public.drafts TO uloggd_backend USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: backloggd_imports backend_owned_imports; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY backend_owned_imports ON public.backloggd_imports TO uloggd_backend USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: screenshots backend_owned_screenshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY backend_owned_screenshots ON public.screenshots TO uloggd_backend USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: backloggd_imports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.backloggd_imports ENABLE ROW LEVEL SECURITY;

--
-- Name: blocks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

--
-- Name: blocks blocks_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY blocks_owner_delete ON public.blocks FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = blocker_id));


--
-- Name: blocks blocks_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY blocks_owner_insert ON public.blocks FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = blocker_id));


--
-- Name: blocks blocks_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY blocks_owner_read ON public.blocks FOR SELECT TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = blocker_id));


--
-- Name: content_comments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.content_comments ENABLE ROW LEVEL SECURITY;

--
-- Name: content_comments content_comments_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY content_comments_visible_read ON public.content_comments FOR SELECT TO uloggd_anon, uloggd_authenticated USING (public.content_comments_visible(content_type, content_id));


--
-- Name: content_likes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.content_likes ENABLE ROW LEVEL SECURITY;

--
-- Name: content_likes content_likes_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY content_likes_read ON public.content_likes FOR SELECT TO uloggd_anon, uloggd_authenticated USING (true);


--
-- Name: content_views; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.content_views ENABLE ROW LEVEL SECURITY;

--
-- Name: content_views content_views_own_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY content_views_own_read ON public.content_views FOR SELECT TO uloggd_authenticated USING ((viewer_id = ( SELECT private.current_profile_id() AS uid)));


--
-- Name: content_views content_views_own_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY content_views_own_write ON public.content_views TO uloggd_authenticated USING ((viewer_id = ( SELECT private.current_profile_id() AS uid))) WITH CHECK ((viewer_id = ( SELECT private.current_profile_id() AS uid)));


--
-- Name: diary_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.diary_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: diary_entry_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.diary_entry_events ENABLE ROW LEVEL SECURITY;

--
-- Name: diary_entry_images; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.diary_entry_images ENABLE ROW LEVEL SECURITY;

--
-- Name: diary_entry_events diary_events_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_events_visible_read ON public.diary_entry_events FOR SELECT TO uloggd_anon, uloggd_authenticated USING (public.diary_entry_visible(entry_id));


--
-- Name: diary_entry_images diary_images_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_images_owner_delete ON public.diary_entry_images FOR DELETE TO uloggd_authenticated USING ((profile_id = ( SELECT private.current_profile_id() AS uid)));


--
-- Name: diary_entry_images diary_images_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_images_owner_insert ON public.diary_entry_images FOR INSERT TO uloggd_authenticated WITH CHECK (((profile_id = ( SELECT private.current_profile_id() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.diary_entries entry
  WHERE ((entry.id = diary_entry_images.entry_id) AND (entry.profile_id = ( SELECT private.current_profile_id() AS uid)))))));


--
-- Name: diary_entry_images diary_images_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_images_owner_update ON public.diary_entry_images FOR UPDATE TO uloggd_authenticated USING ((profile_id = ( SELECT private.current_profile_id() AS uid))) WITH CHECK ((profile_id = ( SELECT private.current_profile_id() AS uid)));


--
-- Name: diary_entry_images diary_images_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_images_visible_read ON public.diary_entry_images FOR SELECT TO uloggd_anon, uloggd_authenticated USING (public.diary_entry_visible(entry_id));


--
-- Name: diary_entries diary_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_owner_delete ON public.diary_entries FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: diary_entries diary_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_owner_insert ON public.diary_entries FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: diary_entries diary_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_owner_update ON public.diary_entries FOR UPDATE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: diary_entries diary_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY diary_visible_read ON public.diary_entries FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((open_since IS NULL) AND (NOT public.viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::public."Visibility") OR (private.current_profile_id() = profile_id) OR ((visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
   FROM public.follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = diary_entries.profile_id))))))));


--
-- Name: drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: drafts drafts_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY drafts_owner_delete ON public.drafts FOR DELETE TO uloggd_authenticated USING ((profile_id = private.current_profile_id()));


--
-- Name: drafts drafts_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY drafts_owner_insert ON public.drafts FOR INSERT TO uloggd_authenticated WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: drafts drafts_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY drafts_owner_read ON public.drafts FOR SELECT TO uloggd_authenticated USING ((profile_id = private.current_profile_id()));


--
-- Name: drafts drafts_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY drafts_owner_update ON public.drafts FOR UPDATE TO uloggd_authenticated USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: follow_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.follow_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: follow_requests follow_requests_participants_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY follow_requests_participants_read ON public.follow_requests FOR SELECT TO uloggd_authenticated USING (((private.current_profile_id() = target_id) OR (private.current_profile_id() = requester_id)));


--
-- Name: follows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

--
-- Name: follows follows_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY follows_owner_delete ON public.follows FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = follower_id));


--
-- Name: follows follows_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY follows_public_read ON public.follows FOR SELECT TO uloggd_anon, uloggd_authenticated USING (true);


--
-- Name: game_awards; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.game_awards ENABLE ROW LEVEL SECURITY;

--
-- Name: game_awards game_awards_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_awards_delete ON public.game_awards FOR DELETE TO uloggd_authenticated USING ((private.current_profile_id() = profile_id));


--
-- Name: game_awards game_awards_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_awards_insert ON public.game_awards FOR INSERT TO uloggd_authenticated WITH CHECK ((private.current_profile_id() = profile_id));


--
-- Name: game_awards game_awards_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_awards_read ON public.game_awards FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((private.current_profile_id() = profile_id) OR public.game_award_visible(id)));


--
-- Name: game_awards game_awards_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_awards_update ON public.game_awards FOR UPDATE TO uloggd_authenticated USING ((private.current_profile_id() = profile_id)) WITH CHECK ((private.current_profile_id() = profile_id));


--
-- Name: game_list_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.game_list_items ENABLE ROW LEVEL SECURITY;

--
-- Name: game_list_items game_list_items_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_list_items_owner_delete ON public.game_list_items FOR DELETE TO uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));


--
-- Name: game_list_items game_list_items_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_list_items_owner_insert ON public.game_list_items FOR INSERT TO uloggd_authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));


--
-- Name: game_list_items game_list_items_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_list_items_owner_update ON public.game_list_items FOR UPDATE TO uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));


--
-- Name: game_list_items game_list_items_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_list_items_visible_read ON public.game_list_items FOR SELECT TO uloggd_anon, uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = game_list_items.list_id) AND ((game_lists.visibility = 'PUBLIC'::public."Visibility") OR (game_lists.profile_id = private.current_profile_id()) OR ((game_lists.visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
           FROM public.follows
          WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = game_lists.profile_id))))))))));


--
-- Name: game_lists; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.game_lists ENABLE ROW LEVEL SECURITY;

--
-- Name: game_lists game_lists_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_lists_owner_delete ON public.game_lists FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: game_lists game_lists_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_lists_owner_insert ON public.game_lists FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: game_lists game_lists_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_lists_owner_update ON public.game_lists FOR UPDATE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: game_lists game_lists_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY game_lists_visible_read ON public.game_lists FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((NOT public.viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::public."Visibility") OR (private.current_profile_id() = profile_id) OR ((visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
   FROM public.follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = game_lists.profile_id))))))));


--
-- Name: ignored_games; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ignored_games ENABLE ROW LEVEL SECURITY;

--
-- Name: ignored_games ignored_games_own_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ignored_games_own_delete ON public.ignored_games FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: ignored_games ignored_games_own_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ignored_games_own_insert ON public.ignored_games FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: ignored_games ignored_games_own_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ignored_games_own_read ON public.ignored_games FOR SELECT TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: ignored_games ignored_games_own_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ignored_games_own_update ON public.ignored_games FOR UPDATE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: journeys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.journeys ENABLE ROW LEVEL SECURITY;

--
-- Name: journeys journeys_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY journeys_read ON public.journeys FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((NOT public.viewer_blocked_with(profile_id)) AND ((profile_id = ( SELECT private.current_profile_id() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.diary_entries entry
  WHERE ((entry.journey_id = journeys.id) AND (entry.open_since IS NULL) AND ((entry.visibility = 'PUBLIC'::public."Visibility") OR ((entry.visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
           FROM public.follows
          WHERE ((follows.follower_id = ( SELECT private.current_profile_id() AS uid)) AND (follows.following_id = journeys.profile_id))))))))))));


--
-- Name: library_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.library_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: library_entries library_entries_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY library_entries_owner_all ON public.library_entries TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: library_entries library_entries_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY library_entries_visible_read ON public.library_entries FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((NOT public.viewer_blocked_with(profile_id)) AND ((profile_id = ( SELECT private.current_profile_id() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.profiles owner
  WHERE ((owner.id = library_entries.profile_id) AND ((owner.library_visibility = 'PUBLIC'::public."Visibility") OR ((owner.library_visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
           FROM public.follows f
          WHERE ((f.following_id = owner.id) AND (f.follower_id = ( SELECT private.current_profile_id() AS uid)))))))))))));


--
-- Name: list_folder_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.list_folder_items ENABLE ROW LEVEL SECURITY;

--
-- Name: list_folder_items list_folder_items_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folder_items_owner_delete ON public.list_folder_items FOR DELETE TO uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.list_folders f
  WHERE ((f.id = list_folder_items.folder_id) AND (f.profile_id = ( SELECT private.current_profile_id() AS uid))))));


--
-- Name: list_folder_items list_folder_items_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folder_items_owner_insert ON public.list_folder_items FOR INSERT TO uloggd_authenticated WITH CHECK (((EXISTS ( SELECT 1
   FROM public.list_folders f
  WHERE ((f.id = list_folder_items.folder_id) AND (f.profile_id = ( SELECT private.current_profile_id() AS uid))))) AND (EXISTS ( SELECT 1
   FROM public.game_lists l
  WHERE ((l.id = list_folder_items.list_id) AND (l.profile_id = ( SELECT private.current_profile_id() AS uid)))))));


--
-- Name: list_folder_items list_folder_items_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folder_items_visible_read ON public.list_folder_items FOR SELECT TO uloggd_anon, uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists l
  WHERE (l.id = list_folder_items.list_id))));


--
-- Name: list_folders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.list_folders ENABLE ROW LEVEL SECURITY;

--
-- Name: list_folders list_folders_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folders_owner_delete ON public.list_folders FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: list_folders list_folders_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folders_owner_insert ON public.list_folders FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: list_folders list_folders_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folders_owner_update ON public.list_folders FOR UPDATE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: list_folders list_folders_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY list_folders_visible_read ON public.list_folders FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((( SELECT private.current_profile_id() AS uid) = profile_id) OR public.folder_has_visible_list(id)));


--
-- Name: media_delete_queue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_delete_queue ENABLE ROW LEVEL SECURITY;

--
-- Name: media_migrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.media_migrations ENABLE ROW LEVEL SECURITY;

--
-- Name: mineral_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mineral_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: mineral_grants mineral_grants_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mineral_grants_read ON public.mineral_grants FOR SELECT USING (true);


--
-- Name: mineral_transfer_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mineral_transfer_items ENABLE ROW LEVEL SECURITY;

--
-- Name: mineral_transfer_items mineral_transfer_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mineral_transfer_items_read ON public.mineral_transfer_items FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.mineral_transfers t
  WHERE ((t.id = mineral_transfer_items.transfer_id) AND ((( SELECT private.current_profile_id() AS uid) = t.sender_id) OR (( SELECT private.current_profile_id() AS uid) = t.recipient_id))))));


--
-- Name: mineral_transfers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mineral_transfers ENABLE ROW LEVEL SECURITY;

--
-- Name: mineral_transfers mineral_transfers_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mineral_transfers_read ON public.mineral_transfers FOR SELECT USING (((( SELECT private.current_profile_id() AS uid) = sender_id) OR (( SELECT private.current_profile_id() AS uid) = recipient_id)));


--
-- Name: moderation_actions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;

--
-- Name: moderation_actions moderation_actions_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY moderation_actions_staff_read ON public.moderation_actions FOR SELECT TO uloggd_authenticated USING (( SELECT private.is_moderator() AS is_moderator));


--
-- Name: profile_moderation_state moderation_state_owner_or_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY moderation_state_owner_or_staff_read ON public.profile_moderation_state FOR SELECT TO uloggd_authenticated USING (((profile_id = private.current_profile_id()) OR ( SELECT private.is_moderator() AS is_moderator)));


--
-- Name: notification_preferences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

--
-- Name: notification_preferences notification_preferences_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notification_preferences_insert_own ON public.notification_preferences FOR INSERT TO uloggd_authenticated WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: notification_preferences notification_preferences_read_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notification_preferences_read_own ON public.notification_preferences FOR SELECT TO uloggd_authenticated USING ((profile_id = private.current_profile_id()));


--
-- Name: notification_preferences notification_preferences_update_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notification_preferences_update_own ON public.notification_preferences FOR UPDATE TO uloggd_authenticated USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications notifications_delete_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_delete_own ON public.notifications FOR DELETE TO uloggd_authenticated USING ((recipient_id = private.current_profile_id()));


--
-- Name: notifications notifications_read_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_read_own ON public.notifications FOR SELECT TO uloggd_authenticated USING ((recipient_id = private.current_profile_id()));


--
-- Name: notifications notifications_update_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_update_own ON public.notifications FOR UPDATE TO uloggd_authenticated USING ((recipient_id = private.current_profile_id())) WITH CHECK ((recipient_id = private.current_profile_id()));


--
-- Name: profile_comments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profile_comments ENABLE ROW LEVEL SECURITY;

--
-- Name: profile_comments profile_comments_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_comments_staff_read ON public.profile_comments FOR SELECT TO uloggd_authenticated USING (( SELECT private.is_moderator() AS is_moderator));


--
-- Name: profile_comments profile_comments_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_comments_visible_read ON public.profile_comments FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((NOT public.viewer_blocked_with(author_id)) AND (NOT public.viewer_blocked_with(profile_id))));


--
-- Name: profile_image_changes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profile_image_changes ENABLE ROW LEVEL SECURITY;

--
-- Name: profile_image_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profile_image_history ENABLE ROW LEVEL SECURITY;

--
-- Name: profile_image_history profile_image_history_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_image_history_owner_delete ON public.profile_image_history FOR DELETE USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: profile_image_history profile_image_history_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_image_history_owner_read ON public.profile_image_history FOR SELECT USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: profile_infractions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profile_infractions ENABLE ROW LEVEL SECURITY;

--
-- Name: profile_infractions profile_infractions_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_infractions_owner_read ON public.profile_infractions FOR SELECT TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: profile_infractions profile_infractions_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profile_infractions_staff_read ON public.profile_infractions FOR SELECT TO uloggd_authenticated USING (( SELECT private.is_moderator() AS is_moderator));


--
-- Name: profile_moderation_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profile_moderation_state ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles profiles_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profiles_owner_insert ON public.profiles FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = id));


--
-- Name: profiles profiles_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profiles_owner_update ON public.profiles FOR UPDATE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = id));


--
-- Name: profiles profiles_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profiles_public_read ON public.profiles FOR SELECT TO uloggd_anon, uloggd_authenticated USING (true);


--
-- Name: push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: push_subscriptions push_subscriptions_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_subscriptions_owner_delete ON public.push_subscriptions FOR DELETE USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: push_subscriptions push_subscriptions_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_subscriptions_owner_read ON public.push_subscriptions FOR SELECT USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: push_subscriptions push_subscriptions_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_subscriptions_owner_update ON public.push_subscriptions FOR UPDATE USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: push_subscriptions push_subscriptions_owner_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_subscriptions_owner_write ON public.push_subscriptions FOR INSERT WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

--
-- Name: reports reports_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_owner_insert ON public.reports FOR INSERT TO uloggd_authenticated WITH CHECK (((( SELECT private.current_profile_id() AS uid) = reporter_id) AND (status = 'OPEN'::public."ReportStatus")));


--
-- Name: reports reports_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_owner_read ON public.reports FOR SELECT TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = reporter_id));


--
-- Name: reports reports_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_staff_read ON public.reports FOR SELECT TO uloggd_authenticated USING (( SELECT private.is_moderator() AS is_moderator));


--
-- Name: reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: reviews reviews_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_owner_delete ON public.reviews FOR DELETE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: reviews reviews_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_owner_insert ON public.reviews FOR INSERT TO uloggd_authenticated WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: reviews reviews_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_owner_update ON public.reviews FOR UPDATE TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: reviews reviews_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_visible_read ON public.reviews FOR SELECT TO uloggd_anon, uloggd_authenticated USING (((NOT public.viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::public."Visibility") OR (private.current_profile_id() = profile_id) OR ((visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
   FROM public.follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = reviews.profile_id))))))));


--
-- Name: screenshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.screenshots ENABLE ROW LEVEL SECURITY;

--
-- Name: screenshots screenshots_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY screenshots_owner_delete ON public.screenshots FOR DELETE TO uloggd_authenticated USING ((profile_id = private.current_profile_id()));


--
-- Name: screenshots screenshots_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY screenshots_owner_insert ON public.screenshots FOR INSERT TO uloggd_authenticated WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: screenshots screenshots_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY screenshots_owner_update ON public.screenshots FOR UPDATE TO uloggd_authenticated USING ((profile_id = private.current_profile_id())) WITH CHECK ((profile_id = private.current_profile_id()));


--
-- Name: screenshots screenshots_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY screenshots_visible_read ON public.screenshots FOR SELECT TO uloggd_anon, uloggd_authenticated USING ((((deleted_at IS NULL) OR ( SELECT private.is_moderator() AS is_moderator)) AND (NOT public.viewer_blocked_with(profile_id)) AND ((visibility = 'PUBLIC'::public."Visibility") OR (profile_id = private.current_profile_id()) OR ((visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
   FROM public.follows
  WHERE ((follows.follower_id = private.current_profile_id()) AND (follows.following_id = screenshots.profile_id))))))));


--
-- Name: tierlist_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tierlist_items ENABLE ROW LEVEL SECURITY;

--
-- Name: tierlist_items tierlist_items_owner_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tierlist_items_owner_write ON public.tierlist_items TO uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = tierlist_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = tierlist_items.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));


--
-- Name: tierlist_items tierlist_items_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tierlist_items_visible_read ON public.tierlist_items FOR SELECT TO uloggd_anon, uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = tierlist_items.list_id) AND ((game_lists.visibility = 'PUBLIC'::public."Visibility") OR (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))));


--
-- Name: tierlist_tiers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tierlist_tiers ENABLE ROW LEVEL SECURITY;

--
-- Name: tierlist_tiers tierlist_tiers_owner_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tierlist_tiers_owner_write ON public.tierlist_tiers TO uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = tierlist_tiers.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = tierlist_tiers.list_id) AND (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid))))));


--
-- Name: tierlist_tiers tierlist_tiers_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tierlist_tiers_visible_read ON public.tierlist_tiers FOR SELECT TO uloggd_anon, uloggd_authenticated USING ((EXISTS ( SELECT 1
   FROM public.game_lists
  WHERE ((game_lists.id = tierlist_tiers.list_id) AND ((game_lists.visibility = 'PUBLIC'::public."Visibility") OR (game_lists.profile_id = ( SELECT private.current_profile_id() AS uid)))))));


--
-- Name: user_games; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_games ENABLE ROW LEVEL SECURITY;

--
-- Name: user_games user_games_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_games_owner_all ON public.user_games TO uloggd_authenticated USING ((( SELECT private.current_profile_id() AS uid) = profile_id)) WITH CHECK ((( SELECT private.current_profile_id() AS uid) = profile_id));


--
-- Name: user_games user_games_visible_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_games_visible_read ON public.user_games FOR SELECT USING (((NOT public.viewer_blocked_with(profile_id)) AND ((profile_id = ( SELECT private.current_profile_id() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.profiles owner
  WHERE ((owner.id = user_games.profile_id) AND ((owner.library_visibility = 'PUBLIC'::public."Visibility") OR ((owner.library_visibility = 'FOLLOWERS'::public."Visibility") AND (EXISTS ( SELECT 1
           FROM public.follows f
          WHERE ((f.following_id = owner.id) AND (f.follower_id = ( SELECT private.current_profile_id() AS uid)))))))))))));


--
-- Name: username_change_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.username_change_history ENABLE ROW LEVEL SECURITY;

--
-- Name: username_change_history username_history_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY username_history_owner_read ON public.username_change_history FOR SELECT TO uloggd_authenticated USING ((profile_id = private.current_profile_id()));


--
-- Name: SCHEMA private; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA private TO uloggd_anon;
GRANT USAGE ON SCHEMA private TO uloggd_authenticated;
GRANT USAGE ON SCHEMA private TO uloggd_backend;


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO uloggd_anon;
GRANT USAGE ON SCHEMA public TO uloggd_authenticated;
GRANT USAGE ON SCHEMA public TO uloggd_backend;


--
-- Name: SCHEMA uloggd_auth; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA uloggd_auth TO uloggd_backend;


--
-- Name: FUNCTION assert_moderation_target(target_profile uuid); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.assert_moderation_target(target_profile uuid) FROM PUBLIC;


--
-- Name: FUNCTION award_played_ids(owner_id uuid, award_year integer); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.award_played_ids(owner_id uuid, award_year integer) FROM PUBLIC;


--
-- Name: FUNCTION claim_push_jobs(batch_size integer); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.claim_push_jobs(batch_size integer) FROM PUBLIC;
GRANT ALL ON FUNCTION private.claim_push_jobs(batch_size integer) TO uloggd_backend;


--
-- Name: FUNCTION claim_rate_limit(action_name text, allowance integer, window_size interval); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.claim_rate_limit(action_name text, allowance integer, window_size interval) FROM PUBLIC;


--
-- Name: FUNCTION complete_push_job(job_id uuid, token uuid); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.complete_push_job(job_id uuid, token uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.complete_push_job(job_id uuid, token uuid) TO uloggd_backend;


--
-- Name: FUNCTION current_mfa_verified(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.current_mfa_verified() FROM PUBLIC;
GRANT ALL ON FUNCTION private.current_mfa_verified() TO uloggd_anon;
GRANT ALL ON FUNCTION private.current_mfa_verified() TO uloggd_authenticated;
GRANT ALL ON FUNCTION private.current_mfa_verified() TO uloggd_backend;


--
-- Name: FUNCTION current_profile_id(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.current_profile_id() FROM PUBLIC;
GRANT ALL ON FUNCTION private.current_profile_id() TO uloggd_anon;
GRANT ALL ON FUNCTION private.current_profile_id() TO uloggd_authenticated;
GRANT ALL ON FUNCTION private.current_profile_id() TO uloggd_backend;


--
-- Name: FUNCTION dispatch_push(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.dispatch_push() FROM PUBLIC;


--
-- Name: FUNCTION draw_mineral(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.draw_mineral() FROM PUBLIC;


--
-- Name: FUNCTION fail_push_job(job_id uuid, token uuid, code text); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.fail_push_job(job_id uuid, token uuid, code text) FROM PUBLIC;
GRANT ALL ON FUNCTION private.fail_push_job(job_id uuid, token uuid, code text) TO uloggd_backend;


--
-- Name: FUNCTION forget_award_social(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.forget_award_social() FROM PUBLIC;


--
-- Name: FUNCTION grant_level_minerals(target uuid); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.grant_level_minerals(target uuid) FROM PUBLIC;


--
-- Name: FUNCTION guard_draft(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.guard_draft() FROM PUBLIC;


--
-- Name: FUNCTION is_moderator(user_id uuid); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.is_moderator(user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.is_moderator(user_id uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION private.is_moderator(user_id uuid) TO uloggd_authenticated;


--
-- Name: FUNCTION moderation_actor_role(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.moderation_actor_role() FROM PUBLIC;


--
-- Name: FUNCTION prune_push_jobs(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.prune_push_jobs() FROM PUBLIC;
GRANT ALL ON FUNCTION private.prune_push_jobs() TO uloggd_backend;


--
-- Name: FUNCTION push_delivery_payload(job_id uuid, token uuid); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.push_delivery_payload(job_id uuid, token uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION private.push_delivery_payload(job_id uuid, token uuid) TO uloggd_backend;


--
-- Name: FUNCTION rate_limit_comment(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.rate_limit_comment() FROM PUBLIC;


--
-- Name: FUNCTION rate_limit_follow(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.rate_limit_follow() FROM PUBLIC;


--
-- Name: FUNCTION rate_limit_like(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.rate_limit_like() FROM PUBLIC;


--
-- Name: FUNCTION rate_limit_list(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.rate_limit_list() FROM PUBLIC;


--
-- Name: FUNCTION remove_expired_push_devices(job_id uuid, token uuid, ids uuid[]); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.remove_expired_push_devices(job_id uuid, token uuid, ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION private.remove_expired_push_devices(job_id uuid, token uuid, ids uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION require_mfa_for_mutation(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.require_mfa_for_mutation() FROM PUBLIC;


--
-- Name: FUNCTION settle_minerals_after_activity(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.settle_minerals_after_activity() FROM PUBLIC;


--
-- Name: FUNCTION settle_minerals_after_comment(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.settle_minerals_after_comment() FROM PUBLIC;


--
-- Name: FUNCTION validate_game_award(); Type: ACL; Schema: private; Owner: -
--

REVOKE ALL ON FUNCTION private.validate_game_award() FROM PUBLIC;


--
-- Name: FUNCTION abandon_play_session(session uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.abandon_play_session(session uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.abandon_play_session(session uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.abandon_play_session(session uuid) TO uloggd_backend;


--
-- Name: TABLE game_list_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.game_list_items TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.game_list_items TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.game_list_items TO uloggd_backend;


--
-- Name: FUNCTION add_game_to_list(target_list uuid, game_id integer, game_slug text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.add_game_to_list(target_list uuid, game_id integer, game_slug text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_game_to_list(target_list uuid, game_id integer, game_slug text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.add_game_to_list(target_list uuid, game_id integer, game_slug text) TO uloggd_backend;


--
-- Name: TABLE diary_entry_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.diary_entry_events TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.diary_entry_events TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.diary_entry_events TO uloggd_backend;


--
-- Name: FUNCTION add_play_event(session uuid, event_kind text, event_body text, event_marker text, shot uuid, happened_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.add_play_event(session uuid, event_kind text, event_body text, event_marker text, shot uuid, happened_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_play_event(session uuid, event_kind text, event_body text, event_marker text, shot uuid, happened_at timestamp with time zone) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.add_play_event(session uuid, event_kind text, event_body text, event_marker text, shot uuid, happened_at timestamp with time zone) TO uloggd_backend;


--
-- Name: FUNCTION adopt_twitch_identity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.adopt_twitch_identity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.adopt_twitch_identity() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.adopt_twitch_identity() TO uloggd_backend;


--
-- Name: FUNCTION award_eligible_games(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.award_eligible_games(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.award_eligible_games(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.award_eligible_games(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.award_eligible_games(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION block_profile(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.block_profile(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.block_profile(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.block_profile(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION bulk_delete_diary_days(game_id integer, days date[], entry_journey uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.bulk_delete_diary_days(game_id integer, days date[], entry_journey uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.bulk_delete_diary_days(game_id integer, days date[], entry_journey uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.bulk_delete_diary_days(game_id integer, days date[], entry_journey uuid) TO uloggd_backend;


--
-- Name: FUNCTION bulk_save_diary_days(game_id integer, game_slug text, days date[], entry_journey uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.bulk_save_diary_days(game_id integer, game_slug text, days date[], entry_journey uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.bulk_save_diary_days(game_id integer, game_slug text, days date[], entry_journey uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.bulk_save_diary_days(game_id integer, game_slug text, days date[], entry_journey uuid) TO uloggd_backend;


--
-- Name: FUNCTION cancel_follow_request(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cancel_follow_request(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_follow_request(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.cancel_follow_request(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION change_username(candidate text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.change_username(candidate text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.change_username(candidate text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.change_username(candidate text) TO uloggd_backend;


--
-- Name: FUNCTION claim_api_rate_limit(key_ref uuid, bucket_name text, allowance integer, window_size interval); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.claim_api_rate_limit(key_ref uuid, bucket_name text, allowance integer, window_size interval) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_api_rate_limit(key_ref uuid, bucket_name text, allowance integer, window_size interval) TO uloggd_backend;


--
-- Name: FUNCTION claim_level_minerals(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.claim_level_minerals() FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_level_minerals() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.claim_level_minerals() TO uloggd_backend;


--
-- Name: FUNCTION claim_profile_image_change(image_kind text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.claim_profile_image_change(image_kind text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_profile_image_change(image_kind text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.claim_profile_image_change(image_kind text) TO uloggd_backend;


--
-- Name: FUNCTION claim_username(candidate text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.claim_username(candidate text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_username(candidate text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.claim_username(candidate text) TO uloggd_backend;


--
-- Name: FUNCTION cleanup_screenshot_notifications(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cleanup_screenshot_notifications() FROM PUBLIC;
GRANT ALL ON FUNCTION public.cleanup_screenshot_notifications() TO uloggd_backend;


--
-- Name: FUNCTION new_public_id(size integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.new_public_id(size integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.new_public_id(size integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.new_public_id(size integer) TO uloggd_backend;


--
-- Name: TABLE diary_entries; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.diary_entries TO uloggd_anon;
GRANT SELECT,INSERT,DELETE ON TABLE public.diary_entries TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.diary_entries TO uloggd_backend;


--
-- Name: COLUMN diary_entries.played_on; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(played_on) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.minutes; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(minutes) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.note; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(note) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.contains_spoilers; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(contains_spoilers) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.visibility; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(visibility) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.ended_on; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(ended_on) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.marks_start; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(marks_start) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.marks_finish; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(marks_finish) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.journey_id; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(journey_id) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.comments_scope; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(comments_scope) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.started_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(started_at) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: COLUMN diary_entries.sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(sensitive) ON TABLE public.diary_entries TO uloggd_authenticated;


--
-- Name: FUNCTION close_play_session(session uuid, session_minutes integer, session_note text, finished boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.close_play_session(session uuid, session_minutes integer, session_note text, finished boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_play_session(session uuid, session_minutes integer, session_note text, finished boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.close_play_session(session uuid, session_minutes integer, session_note text, finished boolean) TO uloggd_backend;


--
-- Name: FUNCTION commit_backloggd_import(import_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.commit_backloggd_import(import_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.commit_backloggd_import(import_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.commit_backloggd_import(import_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION connect_steam(target uuid, steam_id text, persona text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.connect_steam(target uuid, steam_id text, persona text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.connect_steam(target uuid, steam_id text, persona text) TO uloggd_backend;


--
-- Name: FUNCTION connect_twitch(target uuid, handle text, channel_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.connect_twitch(target uuid, handle text, channel_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.connect_twitch(target uuid, handle text, channel_id text) TO uloggd_backend;


--
-- Name: FUNCTION content_comments_owner(target_type text, target_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.content_comments_owner(target_type text, target_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.content_comments_owner(target_type text, target_id uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.content_comments_owner(target_type text, target_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.content_comments_owner(target_type text, target_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION content_comments_scope(target_type text, target_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.content_comments_scope(target_type text, target_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.content_comments_scope(target_type text, target_id uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.content_comments_scope(target_type text, target_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.content_comments_scope(target_type text, target_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION content_comments_visible(target_type text, target_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.content_comments_visible(target_type text, target_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.content_comments_visible(target_type text, target_id uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.content_comments_visible(target_type text, target_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.content_comments_visible(target_type text, target_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION create_api_key(key_name text, key_scopes text[], key_expires timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_api_key(key_name text, key_scopes text[], key_expires timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_api_key(key_name text, key_scopes text[], key_expires timestamp with time zone) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.create_api_key(key_name text, key_scopes text[], key_expires timestamp with time zone) TO uloggd_backend;


--
-- Name: TABLE content_comments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.content_comments TO uloggd_anon;
GRANT SELECT ON TABLE public.content_comments TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.content_comments TO uloggd_backend;


--
-- Name: FUNCTION create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid) TO uloggd_backend;


--
-- Name: TABLE game_lists; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.game_lists TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.game_lists TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.game_lists TO uloggd_backend;


--
-- Name: FUNCTION create_game_list(list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean, list_kind text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_game_list(list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean, list_kind text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_game_list(list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean, list_kind text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.create_game_list(list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean, list_kind text) TO uloggd_backend;


--
-- Name: TABLE journeys; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.journeys TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.journeys TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.journeys TO uloggd_backend;


--
-- Name: FUNCTION create_journey(game_id integer, game_slug text, journey_title text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_journey(game_id integer, game_slug text, journey_title text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_journey(game_id integer, game_slug text, journey_title text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.create_journey(game_id integer, game_slug text, journey_title text) TO uloggd_backend;


--
-- Name: TABLE profile_comments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profile_comments TO uloggd_anon;
GRANT SELECT,INSERT,UPDATE ON TABLE public.profile_comments TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.profile_comments TO uloggd_backend;


--
-- Name: FUNCTION create_profile_comment(target_profile uuid, comment_body text, parent_comment uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_profile_comment(target_profile uuid, comment_body text, parent_comment uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_profile_comment(target_profile uuid, comment_body text, parent_comment uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.create_profile_comment(target_profile uuid, comment_body text, parent_comment uuid) TO uloggd_backend;


--
-- Name: TABLE reviews; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reviews TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reviews TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.reviews TO uloggd_backend;


--
-- Name: FUNCTION create_review(game_id integer, game_slug text, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_review(game_id integer, game_slug text, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_review(game_id integer, game_slug text, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.create_review(game_id integer, game_slug text, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_content_comment(target_comment uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_content_comment(target_comment uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_content_comment(target_comment uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_content_comment(target_comment uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_diary_entry(entry_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_diary_entry(entry_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_diary_entry(entry_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_diary_entry(entry_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_game_list(target_list uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_game_list(target_list uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_game_list(target_list uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_game_list(target_list uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_journey(target_journey uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_journey(target_journey uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_journey(target_journey uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_journey(target_journey uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_library_entry(entry uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_library_entry(entry uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_library_entry(entry uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_library_entry(entry uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_profile_comment(target_comment uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_profile_comment(target_comment uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_profile_comment(target_comment uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_profile_comment(target_comment uuid) TO uloggd_backend;


--
-- Name: FUNCTION delete_review(review_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_review(review_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_review(review_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.delete_review(review_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION diary_entry_visible(target_entry uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.diary_entry_visible(target_entry uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.diary_entry_visible(target_entry uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.diary_entry_visible(target_entry uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.diary_entry_visible(target_entry uuid) TO uloggd_backend;


--
-- Name: FUNCTION disconnect_steam(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.disconnect_steam() FROM PUBLIC;
GRANT ALL ON FUNCTION public.disconnect_steam() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.disconnect_steam() TO uloggd_backend;


--
-- Name: FUNCTION disconnect_twitch(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.disconnect_twitch() FROM PUBLIC;
GRANT ALL ON FUNCTION public.disconnect_twitch() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.disconnect_twitch() TO uloggd_backend;


--
-- Name: FUNCTION enqueue_old_media(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.enqueue_old_media() TO uloggd_anon;
GRANT ALL ON FUNCTION public.enqueue_old_media() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.enqueue_old_media() TO uloggd_backend;


--
-- Name: FUNCTION erase_account_data(category text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.erase_account_data(category text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.erase_account_data(category text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.erase_account_data(category text) TO uloggd_backend;


--
-- Name: FUNCTION export_account_data(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.export_account_data() FROM PUBLIC;
GRANT ALL ON FUNCTION public.export_account_data() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.export_account_data() TO uloggd_backend;


--
-- Name: FUNCTION folder_has_visible_list(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.folder_has_visible_list(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.folder_has_visible_list(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.folder_has_visible_list(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.folder_has_visible_list(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION game_award_visible(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.game_award_visible(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_award_visible(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.game_award_visible(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.game_award_visible(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION get_community_game_ratings(game_ids integer[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_community_game_ratings(game_ids integer[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_community_game_ratings(game_ids integer[]) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_community_game_ratings(game_ids integer[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_community_game_ratings(game_ids integer[]) TO uloggd_backend;


--
-- Name: FUNCTION get_content_comment_counts(target_type text, target_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[]) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION get_content_comments(target_type text, target_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_content_comments(target_type text, target_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_content_comments(target_type text, target_id uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_content_comments(target_type text, target_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_content_comments(target_type text, target_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION get_content_likes(target_type text, target_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_content_likes(target_type text, target_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_content_likes(target_type text, target_ids uuid[]) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_content_likes(target_type text, target_ids uuid[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_content_likes(target_type text, target_ids uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION get_list_preview_items(target_lists uuid[], items_per_list integer); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.get_list_preview_items(target_lists uuid[], items_per_list integer) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_list_preview_items(target_lists uuid[], items_per_list integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_list_preview_items(target_lists uuid[], items_per_list integer) TO uloggd_backend;


--
-- Name: FUNCTION get_profile_block_state(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_profile_block_state(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_profile_block_state(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_profile_block_state(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION get_profile_comment_threads(target_profile uuid, root_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_profile_comment_threads(target_profile uuid, root_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_profile_comment_threads(target_profile uuid, root_limit integer) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_profile_comment_threads(target_profile uuid, root_limit integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_profile_comment_threads(target_profile uuid, root_limit integer) TO uloggd_backend;


--
-- Name: FUNCTION get_review_workspace_index(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.get_review_workspace_index(target_profile uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.get_review_workspace_index(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.get_review_workspace_index(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION handle_new_user(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
GRANT ALL ON FUNCTION public.handle_new_user() TO uloggd_backend;


--
-- Name: FUNCTION is_recent_mutual_follow(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_recent_mutual_follow(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_recent_mutual_follow(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.is_recent_mutual_follow(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION journey_overview(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.journey_overview(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.journey_overview(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.journey_overview(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.journey_overview(owner uuid, game_id integer, page_limit integer, page_offset integer, target uuid) TO uloggd_backend;


--
-- Name: FUNCTION last_stop(run uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.last_stop(run uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.last_stop(run uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.last_stop(run uuid) TO uloggd_backend;


--
-- Name: FUNCTION list_own_identities(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.list_own_identities() FROM PUBLIC;
GRANT ALL ON FUNCTION public.list_own_identities() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.list_own_identities() TO uloggd_backend;


--
-- Name: FUNCTION list_own_sessions(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.list_own_sessions() FROM PUBLIC;
GRANT ALL ON FUNCTION public.list_own_sessions() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.list_own_sessions() TO uloggd_backend;


--
-- Name: FUNCTION live_award_categories(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.live_award_categories(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_award_categories(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.live_award_categories(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.live_award_categories(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION mark_all_notifications_read(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_all_notifications_read() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.mark_all_notifications_read() TO uloggd_backend;


--
-- Name: FUNCTION mark_diary_sensitive(entry uuid, value boolean, detected boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.mark_diary_sensitive(entry uuid, value boolean, detected boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_diary_sensitive(entry uuid, value boolean, detected boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.mark_diary_sensitive(entry uuid, value boolean, detected boolean) TO uloggd_backend;


--
-- Name: FUNCTION media_is_referenced(key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.media_is_referenced(key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.media_is_referenced(key text) TO uloggd_backend;


--
-- Name: FUNCTION mineral_rates(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.mineral_rates() TO uloggd_anon;
GRANT ALL ON FUNCTION public.mineral_rates() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.mineral_rates() TO uloggd_backend;


--
-- Name: FUNCTION moderate_content_comment(target_comment uuid, reason text, target_report uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderate_content_comment(target_comment uuid, reason text, target_report uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderate_content_comment(target_comment uuid, reason text, target_report uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderate_content_comment(target_comment uuid, reason text, target_report uuid) TO uloggd_backend;


--
-- Name: FUNCTION moderate_post(post_kind text, target_post uuid, reason text, target_report uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderate_post(post_kind text, target_post uuid, reason text, target_report uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderate_post(post_kind text, target_post uuid, reason text, target_report uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderate_post(post_kind text, target_post uuid, reason text, target_report uuid) TO uloggd_backend;


--
-- Name: FUNCTION moderate_profile(target_profile uuid, moderation_action text, reason text, duration_days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderate_profile(target_profile uuid, moderation_action text, reason text, duration_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderate_profile(target_profile uuid, moderation_action text, reason text, duration_days integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderate_profile(target_profile uuid, moderation_action text, reason text, duration_days integer) TO uloggd_backend;


--
-- Name: FUNCTION moderate_profile_comment(target_comment uuid, reason text, target_report uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderate_profile_comment(target_comment uuid, reason text, target_report uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderate_profile_comment(target_comment uuid, reason text, target_report uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderate_profile_comment(target_comment uuid, reason text, target_report uuid) TO uloggd_backend;


--
-- Name: TABLE reports; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reports TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reports TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.reports TO uloggd_backend;


--
-- Name: FUNCTION moderate_report(target_report uuid, next_status text, note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderate_report(target_report uuid, next_status text, note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderate_report(target_report uuid, next_status text, note text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderate_report(target_report uuid, next_status text, note text) TO uloggd_backend;


--
-- Name: FUNCTION moderate_screenshot(target_screenshot uuid, reason text, target_report uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderate_screenshot(target_screenshot uuid, reason text, target_report uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderate_screenshot(target_screenshot uuid, reason text, target_report uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderate_screenshot(target_screenshot uuid, reason text, target_report uuid) TO uloggd_backend;


--
-- Name: FUNCTION moderation_account_content(target_profile uuid, max_rows integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderation_account_content(target_profile uuid, max_rows integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderation_account_content(target_profile uuid, max_rows integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderation_account_content(target_profile uuid, max_rows integer) TO uloggd_backend;


--
-- Name: FUNCTION moderation_profiles(ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderation_profiles(ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderation_profiles(ids uuid[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderation_profiles(ids uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION moderation_search_accounts(term text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.moderation_search_accounts(term text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.moderation_search_accounts(term text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.moderation_search_accounts(term text) TO uloggd_backend;


--
-- Name: FUNCTION move_list_item(target_list uuid, item_id uuid, direction text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.move_list_item(target_list uuid, item_id uuid, direction text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.move_list_item(target_list uuid, item_id uuid, direction text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.move_list_item(target_list uuid, item_id uuid, direction text) TO uloggd_backend;


--
-- Name: FUNCTION normalize_comment_body(comment_body text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.normalize_comment_body(comment_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.normalize_comment_body(comment_body text) TO uloggd_backend;


--
-- Name: FUNCTION notification_preference_enabled(owner_id uuid, preference_kind text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notification_preference_enabled(owner_id uuid, preference_kind text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notification_preference_enabled(owner_id uuid, preference_kind text) TO uloggd_backend;


--
-- Name: FUNCTION notify_content_comment_activity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_content_comment_activity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_content_comment_activity() TO uloggd_backend;


--
-- Name: FUNCTION notify_content_like_activity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_content_like_activity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_content_like_activity() TO uloggd_backend;


--
-- Name: FUNCTION notify_follow_activity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_follow_activity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_follow_activity() TO uloggd_backend;


--
-- Name: FUNCTION notify_profile_comment_activity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_profile_comment_activity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_profile_comment_activity() TO uloggd_backend;


--
-- Name: FUNCTION notify_screenshot_comment_activity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_screenshot_comment_activity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_screenshot_comment_activity() TO uloggd_backend;


--
-- Name: FUNCTION open_play_session(game_id integer, game_slug text, journey uuid, session_visibility public."Visibility"); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.open_play_session(game_id integer, game_slug text, journey uuid, session_visibility public."Visibility") FROM PUBLIC;
GRANT ALL ON FUNCTION public.open_play_session(game_id integer, game_slug text, journey uuid, session_visibility public."Visibility") TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.open_play_session(game_id integer, game_slug text, journey uuid, session_visibility public."Visibility") TO uloggd_backend;


--
-- Name: FUNCTION own_account_role(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.own_account_role() FROM PUBLIC;
GRANT ALL ON FUNCTION public.own_account_role() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.own_account_role() TO uloggd_backend;


--
-- Name: FUNCTION own_age_profile(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.own_age_profile() FROM PUBLIC;
GRANT ALL ON FUNCTION public.own_age_profile() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.own_age_profile() TO uloggd_backend;


--
-- Name: TABLE library_entries; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.library_entries TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.library_entries TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.library_entries TO uloggd_backend;


--
-- Name: FUNCTION own_library_entries(game_id integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.own_library_entries(game_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.own_library_entries(game_id integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.own_library_entries(game_id integer) TO uloggd_backend;


--
-- Name: FUNCTION own_play_events(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.own_play_events() FROM PUBLIC;
GRANT ALL ON FUNCTION public.own_play_events() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.own_play_events() TO uloggd_backend;


--
-- Name: FUNCTION own_play_session(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.own_play_session() FROM PUBLIC;
GRANT ALL ON FUNCTION public.own_play_session() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.own_play_session() TO uloggd_backend;


--
-- Name: FUNCTION place_list_item(target_list uuid, item_id uuid, new_position integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.place_list_item(target_list uuid, item_id uuid, new_position integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.place_list_item(target_list uuid, item_id uuid, new_position integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.place_list_item(target_list uuid, item_id uuid, new_position integer) TO uloggd_backend;


--
-- Name: FUNCTION prevent_birth_date_change(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.prevent_birth_date_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.prevent_birth_date_change() TO uloggd_backend;


--
-- Name: FUNCTION profile_image_change_limit(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_image_change_limit() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_image_change_limit() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_image_change_limit() TO uloggd_backend;


--
-- Name: FUNCTION profile_image_change_window(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_image_change_window() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_image_change_window() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_image_change_window() TO uloggd_backend;


--
-- Name: FUNCTION profile_image_history_limit(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_image_history_limit() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_image_history_limit() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_image_history_limit() TO uloggd_backend;


--
-- Name: FUNCTION profile_level(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.profile_level(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_level(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_level(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_level(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION profile_level_for_xp(xp bigint); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_level_for_xp(xp bigint) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_level_for_xp(xp bigint) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_level_for_xp(xp bigint) TO uloggd_backend;


--
-- Name: FUNCTION profile_level_threshold(level integer); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_level_threshold(level integer) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_level_threshold(level integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_level_threshold(level integer) TO uloggd_backend;


--
-- Name: FUNCTION profile_levels(targets uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.profile_levels(targets uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_levels(targets uuid[]) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_levels(targets uuid[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_levels(targets uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION profile_library_xp_cap(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_library_xp_cap() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_library_xp_cap() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_library_xp_cap() TO uloggd_backend;


--
-- Name: FUNCTION profile_minerals(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.profile_minerals(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_minerals(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_minerals(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_minerals(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION profile_suspension(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.profile_suspension(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_suspension(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_suspension(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_suspension(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION profile_verification(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.profile_verification(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_verification(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_verification(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_verification(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION profile_visible(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.profile_visible(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_visible(target uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_visible(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_visible(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION profile_xp_quarters(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_xp_quarters() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_xp_quarters() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_xp_quarters() TO uloggd_backend;


--
-- Name: FUNCTION profile_xp_rates(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_xp_rates() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_xp_rates() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_xp_rates() TO uloggd_backend;


--
-- Name: FUNCTION profile_xp_tenths(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.profile_xp_tenths() TO uloggd_anon;
GRANT ALL ON FUNCTION public.profile_xp_tenths() TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.profile_xp_tenths() TO uloggd_backend;


--
-- Name: FUNCTION record_content_view(p_type text, p_game_igdb_id integer, p_game_slug text, p_profile_id uuid, p_list_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.record_content_view(p_type text, p_game_igdb_id integer, p_game_slug text, p_profile_id uuid, p_list_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.record_content_view(p_type text, p_game_igdb_id integer, p_game_slug text, p_profile_id uuid, p_list_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.record_content_view(p_type text, p_game_igdb_id integer, p_game_slug text, p_profile_id uuid, p_list_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION remember_profile_image(image_kind text, url text, remote text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.remember_profile_image(image_kind text, url text, remote text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.remember_profile_image(image_kind text, url text, remote text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.remember_profile_image(image_kind text, url text, remote text) TO uloggd_backend;


--
-- Name: FUNCTION remove_game_from_library(game_id integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.remove_game_from_library(game_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.remove_game_from_library(game_id integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.remove_game_from_library(game_id integer) TO uloggd_backend;


--
-- Name: FUNCTION remove_game_from_list(target_list uuid, game_id integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.remove_game_from_list(target_list uuid, game_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.remove_game_from_list(target_list uuid, game_id integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.remove_game_from_list(target_list uuid, game_id integer) TO uloggd_backend;


--
-- Name: FUNCTION rename_journey(target_journey uuid, journey_title text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.rename_journey(target_journey uuid, journey_title text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.rename_journey(target_journey uuid, journey_title text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.rename_journey(target_journey uuid, journey_title text) TO uloggd_backend;


--
-- Name: FUNCTION reorder_diary_entry_images(target_entry uuid, image_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.reorder_diary_entry_images(target_entry uuid, image_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reorder_diary_entry_images(target_entry uuid, image_ids uuid[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.reorder_diary_entry_images(target_entry uuid, image_ids uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION replace_profile_media(owner uuid, kind text, key text, reuse boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.replace_profile_media(owner uuid, kind text, key text, reuse boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_profile_media(owner uuid, kind text, key text, reuse boolean) TO uloggd_backend;


--
-- Name: FUNCTION request_follow(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_follow(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_follow(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.request_follow(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION resolve_api_key(raw_token text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.resolve_api_key(raw_token text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolve_api_key(raw_token text) TO uloggd_backend;


--
-- Name: FUNCTION resolve_username_alias(candidate text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.resolve_username_alias(candidate text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolve_username_alias(candidate text) TO uloggd_anon;
GRANT ALL ON FUNCTION public.resolve_username_alias(candidate text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.resolve_username_alias(candidate text) TO uloggd_backend;


--
-- Name: FUNCTION review_follow_request(requester uuid, approve boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_follow_request(requester uuid, approve boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_follow_request(requester uuid, approve boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.review_follow_request(requester uuid, approve boolean) TO uloggd_backend;


--
-- Name: FUNCTION revoke_api_key(key_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.revoke_api_key(key_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.revoke_api_key(key_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.revoke_api_key(key_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION revoke_own_session(target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.revoke_own_session(target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.revoke_own_session(target uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.revoke_own_session(target uuid) TO uloggd_backend;


--
-- Name: FUNCTION rls_auto_enable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO uloggd_backend;


--
-- Name: FUNCTION save_diary_entry(game_id integer, game_slug text, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_journey uuid, entry_time time without time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.save_diary_entry(game_id integer, game_slug text, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_journey uuid, entry_time time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_diary_entry(game_id integer, game_slug text, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_journey uuid, entry_time time without time zone) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.save_diary_entry(game_id integer, game_slug text, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_journey uuid, entry_time time without time zone) TO uloggd_backend;


--
-- Name: FUNCTION save_library_entry(game_id integer, game_slug text, entry uuid, platform integer, platform_label text, entry_storefront text, entry_ownership text, entry_medium text, entry_edition text, entry_region text, entry_note text, acquired date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.save_library_entry(game_id integer, game_slug text, entry uuid, platform integer, platform_label text, entry_storefront text, entry_ownership text, entry_medium text, entry_edition text, entry_region text, entry_note text, acquired date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_library_entry(game_id integer, game_slug text, entry uuid, platform integer, platform_label text, entry_storefront text, entry_ownership text, entry_medium text, entry_edition text, entry_region text, entry_note text, acquired date) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.save_library_entry(game_id integer, game_slug text, entry uuid, platform integer, platform_label text, entry_storefront text, entry_ownership text, entry_medium text, entry_edition text, entry_region text, entry_note text, acquired date) TO uloggd_backend;


--
-- Name: FUNCTION save_tierlist(target_list uuid, tiers jsonb, items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb) TO uloggd_backend;


--
-- Name: FUNCTION send_minerals(recipient uuid, items jsonb, note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.send_minerals(recipient uuid, items jsonb, note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.send_minerals(recipient uuid, items jsonb, note text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.send_minerals(recipient uuid, items jsonb, note text) TO uloggd_backend;


--
-- Name: FUNCTION set_birth_date(candidate date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_birth_date(candidate date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_birth_date(candidate date) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_birth_date(candidate date) TO uloggd_backend;


--
-- Name: FUNCTION set_content_comments_scope(target_type text, target_id uuid, next_scope text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_content_comments_scope(target_type text, target_id uuid, next_scope text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_content_comments_scope(target_type text, target_id uuid, next_scope text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_content_comments_scope(target_type text, target_id uuid, next_scope text) TO uloggd_backend;


--
-- Name: FUNCTION set_custom_cover_scope(new_scope text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_custom_cover_scope(new_scope text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_custom_cover_scope(new_scope text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_custom_cover_scope(new_scope text) TO uloggd_backend;


--
-- Name: TABLE user_games; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.user_games TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.user_games TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.user_games TO uloggd_backend;


--
-- Name: FUNCTION set_game_card_action(game_id integer, game_slug text, action_name text, action_value boolean, game_status public."GameStatus"); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_game_card_action(game_id integer, game_slug text, action_name text, action_value boolean, game_status public."GameStatus") FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_game_card_action(game_id integer, game_slug text, action_name text, action_value boolean, game_status public."GameStatus") TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_game_card_action(game_id integer, game_slug text, action_name text, action_value boolean, game_status public."GameStatus") TO uloggd_backend;


--
-- Name: FUNCTION set_game_custom_cover(game_id integer, game_slug text, cover_url text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_game_custom_cover(game_id integer, game_slug text, cover_url text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_game_custom_cover(game_id integer, game_slug text, cover_url text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_game_custom_cover(game_id integer, game_slug text, cover_url text) TO uloggd_backend;


--
-- Name: FUNCTION set_game_list_draft(target_list uuid, is_draft boolean, next_visibility public."Visibility"); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_game_list_draft(target_list uuid, is_draft boolean, next_visibility public."Visibility") FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_game_list_draft(target_list uuid, is_draft boolean, next_visibility public."Visibility") TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_game_list_draft(target_list uuid, is_draft boolean, next_visibility public."Visibility") TO uloggd_backend;


--
-- Name: FUNCTION set_game_rating(game_id integer, game_slug text, rating integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_game_rating(game_id integer, game_slug text, rating integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_game_rating(game_id integer, game_slug text, rating integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_game_rating(game_id integer, game_slug text, rating integer) TO uloggd_backend;


--
-- Name: FUNCTION set_library_visibility(next_visibility text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_library_visibility(next_visibility text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_library_visibility(next_visibility text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_library_visibility(next_visibility text) TO uloggd_backend;


--
-- Name: FUNCTION set_library_visibility(new_visibility public."Visibility"); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_library_visibility(new_visibility public."Visibility") FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_library_visibility(new_visibility public."Visibility") TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_library_visibility(new_visibility public."Visibility") TO uloggd_backend;


--
-- Name: FUNCTION set_list_item_mark(target_list uuid, item_id uuid, mode text, colour text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_list_item_mark(target_list uuid, item_id uuid, mode text, colour text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_list_item_mark(target_list uuid, item_id uuid, mode text, colour text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_list_item_mark(target_list uuid, item_id uuid, mode text, colour text) TO uloggd_backend;


--
-- Name: FUNCTION set_list_item_note(target_list uuid, item_id uuid, item_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_list_item_note(target_list uuid, item_id uuid, item_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_list_item_note(target_list uuid, item_id uuid, item_note text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_list_item_note(target_list uuid, item_id uuid, item_note text) TO uloggd_backend;


--
-- Name: FUNCTION set_privacy_scopes(comment_scope text, visibility text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_privacy_scopes(comment_scope text, visibility text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_privacy_scopes(comment_scope text, visibility text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_privacy_scopes(comment_scope text, visibility text) TO uloggd_backend;


--
-- Name: FUNCTION set_profile_comment_scope(new_scope text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_profile_comment_scope(new_scope text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_profile_comment_scope(new_scope text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_profile_comment_scope(new_scope text) TO uloggd_backend;


--
-- Name: FUNCTION set_profile_privacy(private boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_profile_privacy(private boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_profile_privacy(private boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_profile_privacy(private boolean) TO uloggd_backend;


--
-- Name: FUNCTION set_steam_playing_visible(visible boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_steam_playing_visible(visible boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_steam_playing_visible(visible boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_steam_playing_visible(visible boolean) TO uloggd_backend;


--
-- Name: FUNCTION set_twitch_live_visible(visible boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_twitch_live_visible(visible boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_twitch_live_visible(visible boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.set_twitch_live_visible(visible boolean) TO uloggd_backend;


--
-- Name: FUNCTION shared_library_counts(targets uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.shared_library_counts(targets uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.shared_library_counts(targets uuid[]) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.shared_library_counts(targets uuid[]) TO uloggd_backend;


--
-- Name: FUNCTION taste_neighbours(max_rows integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.taste_neighbours(max_rows integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.taste_neighbours(max_rows integer) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.taste_neighbours(max_rows integer) TO uloggd_backend;


--
-- Name: FUNCTION tierlist_live_ids(target_list uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tierlist_live_ids(target_list uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.tierlist_live_ids(target_list uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.tierlist_live_ids(target_list uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.tierlist_live_ids(target_list uuid) TO uloggd_backend;


--
-- Name: FUNCTION toggle_content_like(target_type text, target_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.toggle_content_like(target_type text, target_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.toggle_content_like(target_type text, target_id uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.toggle_content_like(target_type text, target_id uuid) TO uloggd_backend;


--
-- Name: FUNCTION unblock_profile(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.unblock_profile(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unblock_profile(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.unblock_profile(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION unfollow_profile(target_profile uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.unfollow_profile(target_profile uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unfollow_profile(target_profile uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.unfollow_profile(target_profile uuid) TO uloggd_backend;


--
-- Name: FUNCTION update_content_comment(target_comment uuid, comment_body text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_content_comment(target_comment uuid, comment_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_content_comment(target_comment uuid, comment_body text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_content_comment(target_comment uuid, comment_body text) TO uloggd_backend;


--
-- Name: FUNCTION update_diary_entry(entry_id uuid, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_time time without time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_diary_entry(entry_id uuid, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_time time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_diary_entry(entry_id uuid, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_time time without time zone) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_diary_entry(entry_id uuid, entry_date date, entry_minutes integer, entry_note text, spoilers boolean, entry_visibility public."Visibility", entry_end date, entry_marks_start boolean, entry_marks_finish boolean, entry_time time without time zone) TO uloggd_backend;


--
-- Name: FUNCTION update_game_list(target_list uuid, list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_game_list(target_list uuid, list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_game_list(target_list uuid, list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_game_list(target_list uuid, list_name text, list_description text, list_visibility public."Visibility", list_ranked boolean) TO uloggd_backend;


--
-- Name: FUNCTION update_journey_details(target_journey uuid, journey_status text, started date, finished date, copy uuid, is_replay boolean, is_mastered boolean, journey_difficulty text, journey_progress text, clear_copy boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_journey_details(target_journey uuid, journey_status text, started date, finished date, copy uuid, is_replay boolean, is_mastered boolean, journey_difficulty text, journey_progress text, clear_copy boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_journey_details(target_journey uuid, journey_status text, started date, finished date, copy uuid, is_replay boolean, is_mastered boolean, journey_difficulty text, journey_progress text, clear_copy boolean) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_journey_details(target_journey uuid, journey_status text, started date, finished date, copy uuid, is_replay boolean, is_mastered boolean, journey_difficulty text, journey_progress text, clear_copy boolean) TO uloggd_backend;


--
-- Name: FUNCTION update_profile_comment(target_comment uuid, comment_body text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_profile_comment(target_comment uuid, comment_body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_profile_comment(target_comment uuid, comment_body text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_profile_comment(target_comment uuid, comment_body text) TO uloggd_backend;


--
-- Name: TABLE profiles; Type: ACL; Schema: public; Owner: -
--

GRANT INSERT,DELETE,UPDATE ON TABLE public.profiles TO uloggd_anon;
GRANT DELETE ON TABLE public.profiles TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.profiles TO uloggd_backend;


--
-- Name: COLUMN profiles.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(id),INSERT(id) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.username; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(username) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(username),INSERT(username) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.display_name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(display_name) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(display_name),INSERT(display_name),UPDATE(display_name) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.bio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(bio) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(bio),INSERT(bio),UPDATE(bio) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.avatar_url; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(avatar_url) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(avatar_url) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.locale; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(locale) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(locale),INSERT(locale),UPDATE(locale) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(created_at) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(updated_at) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.banner_url; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(banner_url) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(banner_url) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.thought; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(thought) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(thought),INSERT(thought),UPDATE(thought) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.verified; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(verified) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(verified) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.verified_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(verified_at) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(verified_at) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.verified_by; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(verified_by) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(verified_by) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.pronouns; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(pronouns) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(pronouns),UPDATE(pronouns) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.library_visibility; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(library_visibility) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(library_visibility) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.youtube_username; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(youtube_username) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(youtube_username),UPDATE(youtube_username) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.instagram_username; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(instagram_username) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(instagram_username),UPDATE(instagram_username) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.twitter_username; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(twitter_username) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(twitter_username),UPDATE(twitter_username) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.custom_cover_scope; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(custom_cover_scope) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(custom_cover_scope) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.profile_comment_scope; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(profile_comment_scope) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(profile_comment_scope) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.username_changed_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(username_changed_at) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(username_changed_at) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.drawer; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(drawer) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(drawer),UPDATE(drawer) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.is_private; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_private) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(is_private) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.content_comment_scope; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content_comment_scope) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(content_comment_scope),UPDATE(content_comment_scope) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.profile_visibility; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(profile_visibility) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(profile_visibility),UPDATE(profile_visibility) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.twitch_username; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(twitch_username) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(twitch_username) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.twitch_user_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(twitch_user_id) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(twitch_user_id) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.twitch_live_visible; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(twitch_live_visible) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(twitch_live_visible) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.steam_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(steam_id) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(steam_id) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.steam_username; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(steam_username) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(steam_username) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: COLUMN profiles.steam_playing_visible; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(steam_playing_visible) ON TABLE public.profiles TO uloggd_anon;
GRANT SELECT(steam_playing_visible) ON TABLE public.profiles TO uloggd_authenticated;


--
-- Name: FUNCTION update_profile_drawer(new_drawer text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_profile_drawer(new_drawer text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_profile_drawer(new_drawer text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_profile_drawer(new_drawer text) TO uloggd_backend;


--
-- Name: FUNCTION update_profile_settings(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text, new_instagram_username text, new_twitter_username text, new_thought text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_profile_settings(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text, new_instagram_username text, new_twitter_username text, new_thought text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_profile_settings(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text, new_instagram_username text, new_twitter_username text, new_thought text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_profile_settings(new_display_name text, new_pronouns text, new_bio text, new_youtube_username text, new_instagram_username text, new_twitter_username text, new_thought text) TO uloggd_backend;


--
-- Name: FUNCTION update_review(review_id uuid, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_review(review_id uuid, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_review(review_id uuid, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.update_review(review_id uuid, review_rating integer, review_content text, spoilers boolean, review_visibility public."Visibility", review_title text, review_rating_mode text, review_recommended boolean, review_mastered boolean, review_replay boolean, review_started_on date, review_finished_on date, review_platform text, review_aspects jsonb, review_journey uuid) TO uloggd_backend;


--
-- Name: FUNCTION username_available(candidate text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.username_available(candidate text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.username_available(candidate text) TO uloggd_anon;
GRANT ALL ON FUNCTION public.username_available(candidate text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.username_available(candidate text) TO uloggd_backend;


--
-- Name: FUNCTION users_blocked(first_user uuid, second_user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.users_blocked(first_user uuid, second_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.users_blocked(first_user uuid, second_user uuid) TO uloggd_backend;


--
-- Name: FUNCTION valid_media_reference(value text, owner uuid, prefix text); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.valid_media_reference(value text, owner uuid, prefix text) TO uloggd_anon;
GRANT ALL ON FUNCTION public.valid_media_reference(value text, owner uuid, prefix text) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.valid_media_reference(value text, owner uuid, prefix text) TO uloggd_backend;


--
-- Name: FUNCTION viewer_blocked_with(other_user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.viewer_blocked_with(other_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.viewer_blocked_with(other_user uuid) TO uloggd_anon;
GRANT ALL ON FUNCTION public.viewer_blocked_with(other_user uuid) TO uloggd_authenticated;
GRANT ALL ON FUNCTION public.viewer_blocked_with(other_user uuid) TO uloggd_backend;


--
-- Name: TABLE push_outbox; Type: ACL; Schema: private; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE private.push_outbox TO uloggd_backend;


--
-- Name: TABLE api_keys; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.api_keys TO uloggd_backend;


--
-- Name: COLUMN api_keys.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.profile_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(profile_id) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(name) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.prefix; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(prefix) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.scopes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(scopes) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.last_used_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(last_used_at) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.expires_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(expires_at) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.revoked_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(revoked_at) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: COLUMN api_keys.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.api_keys TO uloggd_authenticated;


--
-- Name: TABLE backloggd_imports; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.backloggd_imports TO uloggd_backend;


--
-- Name: TABLE blocks; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.blocks TO uloggd_anon;
GRANT SELECT,UPDATE ON TABLE public.blocks TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.blocks TO uloggd_backend;


--
-- Name: TABLE content_likes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.content_likes TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.content_likes TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.content_likes TO uloggd_backend;


--
-- Name: TABLE content_views; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.content_views TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.content_views TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.content_views TO uloggd_backend;


--
-- Name: TABLE diary_entry_images; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.diary_entry_images TO uloggd_anon;
GRANT SELECT,DELETE ON TABLE public.diary_entry_images TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.diary_entry_images TO uloggd_backend;


--
-- Name: TABLE drafts; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.drafts TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.drafts TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.drafts TO uloggd_backend;


--
-- Name: TABLE follow_requests; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.follow_requests TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.follow_requests TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.follow_requests TO uloggd_backend;


--
-- Name: TABLE follows; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.follows TO uloggd_anon;
GRANT SELECT,DELETE,UPDATE ON TABLE public.follows TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.follows TO uloggd_backend;


--
-- Name: TABLE game_awards; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.game_awards TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.game_awards TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.game_awards TO uloggd_backend;


--
-- Name: TABLE ignored_games; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ignored_games TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ignored_games TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.ignored_games TO uloggd_backend;


--
-- Name: TABLE list_folder_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.list_folder_items TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.list_folder_items TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.list_folder_items TO uloggd_backend;


--
-- Name: TABLE list_folders; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.list_folders TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.list_folders TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.list_folders TO uloggd_backend;


--
-- Name: TABLE media_delete_queue; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.media_delete_queue TO uloggd_backend;


--
-- Name: TABLE media_migrations; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.media_migrations TO uloggd_backend;


--
-- Name: TABLE mineral_grants; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.mineral_grants TO uloggd_anon;
GRANT SELECT ON TABLE public.mineral_grants TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.mineral_grants TO uloggd_backend;


--
-- Name: TABLE mineral_transfer_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.mineral_transfer_items TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.mineral_transfer_items TO uloggd_backend;


--
-- Name: TABLE mineral_transfers; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.mineral_transfers TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.mineral_transfers TO uloggd_backend;


--
-- Name: TABLE moderation_actions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.moderation_actions TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.moderation_actions TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.moderation_actions TO uloggd_backend;


--
-- Name: TABLE notification_preferences; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notification_preferences TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notification_preferences TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.notification_preferences TO uloggd_backend;


--
-- Name: TABLE notifications; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notifications TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notifications TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.notifications TO uloggd_backend;


--
-- Name: TABLE profile_image_changes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.profile_image_changes TO uloggd_backend;


--
-- Name: TABLE profile_image_history; Type: ACL; Schema: public; Owner: -
--

GRANT DELETE ON TABLE public.profile_image_history TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.profile_image_history TO uloggd_backend;


--
-- Name: COLUMN profile_image_history.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.profile_image_history TO uloggd_authenticated;


--
-- Name: COLUMN profile_image_history.profile_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(profile_id) ON TABLE public.profile_image_history TO uloggd_authenticated;


--
-- Name: COLUMN profile_image_history.kind; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(kind) ON TABLE public.profile_image_history TO uloggd_authenticated;


--
-- Name: COLUMN profile_image_history.image_url; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(image_url) ON TABLE public.profile_image_history TO uloggd_authenticated;


--
-- Name: COLUMN profile_image_history.remote_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(remote_id) ON TABLE public.profile_image_history TO uloggd_authenticated;


--
-- Name: COLUMN profile_image_history.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.profile_image_history TO uloggd_authenticated;


--
-- Name: TABLE profile_infractions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profile_infractions TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profile_infractions TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.profile_infractions TO uloggd_backend;


--
-- Name: TABLE profile_moderation_state; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profile_moderation_state TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profile_moderation_state TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.profile_moderation_state TO uloggd_backend;


--
-- Name: TABLE push_subscriptions; Type: ACL; Schema: public; Owner: -
--

GRANT INSERT,DELETE ON TABLE public.push_subscriptions TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.push_subscriptions TO uloggd_backend;


--
-- Name: COLUMN push_subscriptions.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.profile_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(profile_id),UPDATE(profile_id) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.endpoint; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(endpoint),UPDATE(endpoint) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.p256dh; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(p256dh),UPDATE(p256dh) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.auth; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(auth),UPDATE(auth) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.device_label; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(device_label),UPDATE(device_label) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: COLUMN push_subscriptions.last_used_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(last_used_at),UPDATE(last_used_at) ON TABLE public.push_subscriptions TO uloggd_authenticated;


--
-- Name: TABLE screenshots; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.screenshots TO uloggd_anon;
GRANT SELECT,DELETE ON TABLE public.screenshots TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.screenshots TO uloggd_backend;


--
-- Name: COLUMN screenshots.description; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(description) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: COLUMN screenshots.contains_spoilers; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(contains_spoilers) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: COLUMN screenshots.visibility; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(visibility) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: COLUMN screenshots.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: COLUMN screenshots.comments_scope; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(comments_scope) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: COLUMN screenshots.deleted_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(deleted_at) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: COLUMN screenshots.sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(sensitive) ON TABLE public.screenshots TO uloggd_authenticated;


--
-- Name: TABLE tierlist_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tierlist_items TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tierlist_items TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.tierlist_items TO uloggd_backend;


--
-- Name: TABLE tierlist_tiers; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tierlist_tiers TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tierlist_tiers TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.tierlist_tiers TO uloggd_backend;


--
-- Name: TABLE username_change_history; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.username_change_history TO uloggd_anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.username_change_history TO uloggd_authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE public.username_change_history TO uloggd_backend;


--
-- Name: TABLE account; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth.account TO uloggd_backend;


--
-- Name: TABLE passkey; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth.passkey TO uloggd_backend;


--
-- Name: TABLE rate_limit; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth.rate_limit TO uloggd_backend;


--
-- Name: TABLE session; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth.session TO uloggd_backend;


--
-- Name: TABLE two_factor; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth.two_factor TO uloggd_backend;


--
-- Name: TABLE "user"; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth."user" TO uloggd_backend;


--
-- Name: TABLE verification; Type: ACL; Schema: uloggd_auth; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE uloggd_auth.verification TO uloggd_backend;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: uloggd_auth; Owner: -
--



--
-- PostgreSQL database dump complete
--



-- The baseline already includes these checked migrations.
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0000','0000_auth_foundation.sql','4893e4d8354f4da20f6e326a8410361390ec641fef8990673b60142cdff4cc3d');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0001','0001_identity_metadata.sql','f7c180bf5f5045cad2c9b5b18cc6f5af9a1e1d92637e6633ad44a8fe119794a9');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0100','0100_application_identity.sql','7afba4776417c5830a04e8e656f9f821e6804462b69703eed1e9f05d1bfa4762');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0101','0101_authentication_contracts.sql','cb128cb1d58aa354aa2561278aff6ecba4a0c70b74c552324e291720bfc10604');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0102','0102_domain_authorization.sql','6be0619b04adebb2f1ece44e72f470acbf46938eb8d74c3df301394bd6830945');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0103','0103_explicit_function_privileges.sql','2f3007b3f558d9eca3700ecc31275bef822654206db9aed572c5bc0659fc1383');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0104','0104_push_outbox.sql','1ea68dc62d2d7ef6d74a133c55bc0ed70ac143d548cdcaf1d42bc528dc5d1aca');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0105','0105_policy_dependencies.sql','1adf3855d38ef6c403ca4133a1e192f37dca717f4bb27a914d003f593a62dad3');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0106','0106_scoped_backend_media.sql','926d07ea31a1e9315570199849a228934756e7e0459442dfc4151c308483a4ee');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0107','0107_push_delivery.sql','443ad5c37287b50ab8f448274603873dd735b55ea3d70e0860e47c37d6f7a967');
INSERT INTO uloggd_migrations.schema_migrations(version,name,checksum) VALUES('0108','0108_sensitive_sessions.sql','1bb6cb4f82976d186684d81232b4a03be65e26e6c7111215cf94bc6e0d37fdc5');
