-- Arcade, phase 2b: report holds (a game hidden by the reports against it,
-- until staff look) and the published games filtered by state.
--
-- The design is docs/architecture/arcade.md (8.1 brigading, 10.4); the
-- shapes are src/features/arcade/contracts.ts (ArcadeReportHold,
-- ArcadePublishedItem.report_hold, ARCADE_PUBLISHED_STATES,
-- ARCADE_REPORT_HOLD_MODES, ARCADE_SETTING_RANGES). 0130 added the switch
-- (`report_hold_mode`, off) and the volume hold's threshold, window and
-- daily cap. This file adds, in order:
--
--  1. The table changes, under the locks described below: a game's hold
--     (`report_hold_due_at`, `report_hold_kind`, `report_hold_released_at`,
--     none of them granted to anyone), `reports` as a reason a game is
--     hidden, two timeline kinds staff keep to themselves, and the daily cap
--     of child safety holds, apart from the volume holds' cap.
--  2. The settings learn the new cap.
--  3. Weighing a report. One counts while it is open, filed within the
--     window and after staff last released a hold of the game, by an account
--     at least 7 days old with a verified email, not banned and not the
--     developer's. Its weight is a base (1 when the reporter played the game
--     for 30 active seconds in the 7 days before reporting, else 0.5, as from
--     the store page), times the reporter's record (0 when at least three of
--     their reports were dismissed and more than were upheld, 1.5 when at
--     least two were upheld and at least twice as many as were dismissed,
--     else 1), times the reason (SCAM and CHILD_SAFETY 1.5, SPAM and OTHER
--     0.5, the others 1).
--  4. A hold. `volume` (mode `all`): the weights reach the threshold, from
--     at least two people, and staff have not released a hold of the game in
--     the last 7 days. `child_safety` (mode `child_safety` or `all`): one
--     CHILD_SAFETY report by somebody who played the game, whose record is
--     not poor and who has not started another child safety hold in the last
--     24 hours (the hold's `auto_hidden` line keeps the reports that started
--     it), so one account cannot fill that cap alone; such a report still
--     weighs towards a volume hold. Each kind has its own cap of holds in
--     24 hours; a hold the cap stops writes a `report_hold_capped` line on
--     the game's timeline, once a day, and the published games and the
--     access view say how each cap stands (`report_holds`), so staff know
--     auto-hide stopped without opening the game it stopped for.
--  5. report_arcade_app schedules a hold under the app's lock, a random one
--     to ten minutes ahead, so its moment does not point at the report;
--     settle_arcade_report_holds, run by the Arcade worker, looks again then
--     and hides the game with reason `reports` (the timeline's `auto_hidden`,
--     the developer's actor-less `arcade_app_hidden`). Nothing in between is
--     the developer's to see.
--  6. moderate_arcade_app's `release_hold` puts the game back on a passkey
--     session and dismisses the reports named; a suspension or a restore
--     drops a hold that is only due. A re-check or a re-review never relists
--     a game hidden for reports (they relist `invariant` and
--     `provider_change` only, as they did).
--  7. Staff read a hold on each published game, and filter the list by
--     state (arcade_published's four-argument form; the three-argument one
--     reads `all`); the published page and the access overview carry the
--     caps' standing. The export leaves the hold columns out, as it leaves
--     out when a report asked for a re-check.
--
-- The owner view needs no change: the hold columns are not granted, the
-- notice says `hidden` with reason `reports` only once the game is hidden,
-- and the two new timeline kinds are staff's (arcade_staff_only_event).
--
-- New refusals: none. moderate_arcade_app's `fields_invalid` gains DETAIL
-- `report_ids` for `release_hold` (a report that is not an open report of
-- this game), arcade_published's DETAIL `state`.
--
-- The build running before this one keeps working:
--
--  - report_hold_mode stays `off` (0130), so no hold is ever scheduled and
--    no game is hidden for reports until an ADMIN turns it on, which only
--    the new console offers. Its worker does not settle holds; nothing waits
--    for it.
--  - The replaced functions keep their signatures, parameter names and
--    result types. moderate_arcade_app answers the actions it answered
--    exactly as before, except that a suspension or a restore also drops a
--    due hold, which only exists with the switch on. The published item, the
--    published page, the access overview and the settings carry new keys,
--    which the previous build ignores; the three-argument arcade_published
--    answers as before otherwise.
--  - The new columns are nullable without a default and granted to nobody;
--    the CHECKs only widen and are added NOT VALID (every stored row meets
--    the narrower rule, so nothing is scanned).
--
-- Locks. The file takes, until the COMMIT, which follows within
-- milliseconds (the rest only creates functions and grants): public.profiles
-- in SHARE ROW EXCLUSIVE, as 0128 to 0131 do, since an account deletion
-- holds it and then reaches the settings, the apps and the timeline through
-- their foreign keys; then ACCESS EXCLUSIVE on private.arcade_settings,
-- public.arcade_apps and public.arcade_app_events. Requests take the
-- settings and the apps in both orders (a launch, a consent and a completed
-- check read the settings first; making a release live, a decision and a
-- staff restore lock the app first and then read them), so no fixed order
-- is safe. The four locks are therefore taken together, each waiting at
-- most 100 ms, and when one cannot be had all four are released and tried
-- again a moment later: the file never holds one of them while waiting
-- longer than that for another, which is far shorter than the second a
-- request waits before PostgreSQL looks for a deadlock, so a request caught
-- between two of them goes on as soon as the attempt gives up. After 50
-- attempts the file fails (`lock_not_available`) without having changed
-- anything, and can be run again. tests/db/arcade-report-holds replays the
-- file against requests caught halfway in both orders.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns and the indexes are IF NOT EXISTS, the
-- widened CHECKs are dropped and added again NOT VALID and the new one is
-- added only when missing, functions are replaced, grants are restated.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The table changes (the locks of the header).
-- ---------------------------------------------------------------------------

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;
      LOCK TABLE private.arcade_settings, public.arcade_apps, public.arcade_app_events
        IN ACCESS EXCLUSIVE MODE;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      attempt := attempt + 1;
      IF attempt >= 50 THEN
        RAISE;
      END IF;
    END;
    PERFORM pg_sleep(0.05 + random() * 0.1);
  END LOOP;
  PERFORM set_config('lock_timeout', runner_timeout, true);
END
$locks$;

-- Child safety holds have a cap of their own, so a day of volume holds
-- never uses up the room a report of child safety needs, and the reverse.
ALTER TABLE private.arcade_settings
  ADD COLUMN IF NOT EXISTS report_hold_child_safety_daily_cap smallint NOT NULL DEFAULT 5
    CONSTRAINT arcade_settings_report_hold_child_safety_daily_cap
      CHECK (report_hold_child_safety_daily_cap BETWEEN 0 AND 50);

-- A game's hold: when the worker looks again and hides it (`due_at`, null
-- when none is due), what kind started it, and when staff last put the
-- game back. Not granted: when the reports against a game reached a hold
-- is no more the developer's to know than when one asked for a re-check.
ALTER TABLE public.arcade_apps
  ADD COLUMN IF NOT EXISTS report_hold_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS report_hold_kind text,
  ADD COLUMN IF NOT EXISTS report_hold_released_at timestamptz;

DO $report_hold$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'arcade_apps_report_hold' AND conrelid = 'public.arcade_apps'::regclass
  ) THEN
    ALTER TABLE public.arcade_apps ADD CONSTRAINT arcade_apps_report_hold CHECK (
      (report_hold_kind IS NULL OR report_hold_kind IN ('volume', 'child_safety'))
      AND (report_hold_due_at IS NULL OR report_hold_kind IS NOT NULL)
    ) NOT VALID;
  END IF;
END
$report_hold$;

-- `reports`: hidden by a report hold, until staff put it back.
ALTER TABLE public.arcade_apps DROP CONSTRAINT IF EXISTS arcade_apps_hidden_reason;
ALTER TABLE public.arcade_apps ADD CONSTRAINT arcade_apps_hidden_reason CHECK (
  (status = 'hidden') = (hidden_reason IS NOT NULL)
  AND (hidden_reason IS NULL OR hidden_reason IN ('invariant', 'provider_change', 'reports'))
) NOT VALID;

-- What the worker reads every minute.
CREATE INDEX IF NOT EXISTS arcade_apps_report_hold_due_idx
  ON public.arcade_apps (report_hold_due_at)
  WHERE report_hold_due_at IS NOT NULL;

-- `report_hold_capped`: a hold the day's cap stopped; `report_hold_released`:
-- staff dropped a hold that was only due. Both staff's alone.
ALTER TABLE public.arcade_app_events DROP CONSTRAINT IF EXISTS arcade_app_events_kind;
ALTER TABLE public.arcade_app_events ADD CONSTRAINT arcade_app_events_kind CHECK (kind IN (
  'enabled', 'submitted', 'listing_submitted', 'withdrawn', 'live', 'rolled_back',
  'auto_hidden', 'relisted', 'provider_changed', 'origin_claimed',
  'approved', 'rejected', 'listing_approved', 'listing_rejected',
  'rereview_scheduled', 'rereview_passed', 'suspended', 'restored',
  'flagged', 'unflagged', 'banned', 'removed',
  'report_hold_capped', 'report_hold_released'
)) NOT VALID;

-- The holds of the last 24 hours, which the caps count, and the cap lines.
CREATE INDEX IF NOT EXISTS arcade_app_events_report_holds_idx
  ON public.arcade_app_events (kind, at)
  WHERE kind IN ('auto_hidden', 'report_hold_capped');

-- ---------------------------------------------------------------------------
-- 2. The settings.
-- ---------------------------------------------------------------------------

-- The settings as the access view and set_arcade_settings answer them:
-- 0130's, with the child safety holds' cap.
CREATE OR REPLACE FUNCTION private.arcade_settings_json()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'require_staff_passkey', s.require_staff_passkey,
    'min_player_age', s.min_player_age,
    'terms_version', s.terms_version,
    'consent_version', s.consent_version,
    'rereview_sample_size', s.rereview_sample_size,
    'open_publishing', s.open_publishing,
    'open_publishing_min_terms', s.open_publishing_min_terms,
    'open_publisher_app_limit', s.open_publisher_app_limit,
    'allow_idn', s.allow_idn,
    'network_lookups', s.network_lookups,
    'min_domain_age_days', s.min_domain_age_days,
    'report_hold_mode', s.report_hold_mode,
    'report_hold_threshold', s.report_hold_threshold,
    'report_hold_window_hours', s.report_hold_window_hours,
    'report_hold_daily_cap', s.report_hold_daily_cap,
    'report_hold_child_safety_daily_cap', s.report_hold_child_safety_daily_cap
  )
  from private.arcade_settings s where s.id
$$;

/**
 * Changes the Arcade settings, ADMIN only: `require_staff_passkey`,
 * `min_player_age` (12 to 18), `rereview_sample_size` (0 to 10), since
 * 0130 the switches `open_publishing`, `allow_idn`, `network_lookups` and
 * `report_hold_mode` (off, child_safety, all), `open_publisher_app_limit`
 * (1 to 10), `min_domain_age_days` (0 to 90), `report_hold_threshold` (2 to
 * 20, one decimal place), `report_hold_window_hours` (1 to 168) and
 * `report_hold_daily_cap` (0 to 50), and since 0132
 * `report_hold_child_safety_daily_cap` (0 to 50). DETAIL names the first key
 * refused. A passkey session too, unless the change only turns switches off
 * (private.arcade_settings_restrictive; lowering a cap is not such a
 * change). Turning open publishing on is `terms_not_ready` until
 * open_publishing_min_terms names a version at or before the current terms.
 * Answers the settings as they now are, in one audit line. The terms and
 * consent versions, and the terms open publishing waits for, are not
 * settings: each names a text a build ships, so it changes with its text in
 * a release and a migration, never from the console.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_settings(changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  current_settings private.arcade_settings;
  bad text;
begin
  perform private.arcade_require_admin(caller);
  if not private.arcade_settings_restrictive(changes) then
    perform private.arcade_require_passkey();
  end if;
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'changes';
  end if;
  bad := (
    select k.key from jsonb_object_keys(changes) as k(key)
     where k.key not in (
       'require_staff_passkey', 'min_player_age', 'rereview_sample_size',
       'open_publishing', 'open_publisher_app_limit', 'allow_idn', 'network_lookups',
       'min_domain_age_days', 'report_hold_mode', 'report_hold_threshold',
       'report_hold_window_hours', 'report_hold_daily_cap',
       'report_hold_child_safety_daily_cap'
     )
     order by k.key
     limit 1
  );
  bad := coalesce(bad, case
    when changes ? 'require_staff_passkey' and jsonb_typeof(changes -> 'require_staff_passkey') <> 'boolean'
      then 'require_staff_passkey'
    when changes ? 'min_player_age'
      and coalesce(private.arcade_json_int(changes -> 'min_player_age') not between 12 and 18, true)
      then 'min_player_age'
    when changes ? 'rereview_sample_size'
      and coalesce(private.arcade_json_int(changes -> 'rereview_sample_size') not between 0 and 10, true)
      then 'rereview_sample_size'
    when changes ? 'open_publishing' and jsonb_typeof(changes -> 'open_publishing') <> 'boolean'
      then 'open_publishing'
    when changes ? 'open_publisher_app_limit'
      and coalesce(private.arcade_json_int(changes -> 'open_publisher_app_limit') not between 1 and 10, true)
      then 'open_publisher_app_limit'
    when changes ? 'allow_idn' and jsonb_typeof(changes -> 'allow_idn') <> 'boolean'
      then 'allow_idn'
    when changes ? 'network_lookups' and jsonb_typeof(changes -> 'network_lookups') <> 'boolean'
      then 'network_lookups'
    when changes ? 'min_domain_age_days'
      and coalesce(private.arcade_json_int(changes -> 'min_domain_age_days') not between 0 and 90, true)
      then 'min_domain_age_days'
    when changes ? 'report_hold_mode'
      and coalesce(
        jsonb_typeof(changes -> 'report_hold_mode') <> 'string'
          or (changes ->> 'report_hold_mode') not in ('off', 'child_safety', 'all'),
        true
      )
      then 'report_hold_mode'
    -- numeric(4,1): a value with more decimal places would be rounded in
    -- silence, so it is refused instead.
    when changes ? 'report_hold_threshold'
      and case
        when jsonb_typeof(changes -> 'report_hold_threshold') is distinct from 'number' then true
        else (changes ->> 'report_hold_threshold')::numeric not between 2 and 20
          or (changes ->> 'report_hold_threshold')::numeric <> round((changes ->> 'report_hold_threshold')::numeric, 1)
      end
      then 'report_hold_threshold'
    when changes ? 'report_hold_window_hours'
      and coalesce(private.arcade_json_int(changes -> 'report_hold_window_hours') not between 1 and 168, true)
      then 'report_hold_window_hours'
    when changes ? 'report_hold_daily_cap'
      and coalesce(private.arcade_json_int(changes -> 'report_hold_daily_cap') not between 0 and 50, true)
      then 'report_hold_daily_cap'
    when changes ? 'report_hold_child_safety_daily_cap'
      and coalesce(private.arcade_json_int(changes -> 'report_hold_child_safety_daily_cap') not between 0 and 50, true)
      then 'report_hold_child_safety_daily_cap'
  end);
  if bad is not null then
    raise exception 'fields_invalid' using errcode = '22023', detail = bad;
  end if;
  select s.* into current_settings from private.arcade_settings s where s.id for update;
  -- Open publishing waits for the terms counsel approved for it: a version
  -- named by a migration, published at or before the current one.
  if coalesce(private.arcade_json_bool(changes -> 'open_publishing'), false)
     and not coalesce(current_settings.open_publishing_min_terms <= current_settings.terms_version, false) then
    raise exception 'terms_not_ready' using errcode = '55006';
  end if;
  update private.arcade_settings s
     set require_staff_passkey = coalesce(private.arcade_json_bool(changes -> 'require_staff_passkey'), s.require_staff_passkey),
         min_player_age = coalesce(private.arcade_json_int(changes -> 'min_player_age')::smallint, s.min_player_age),
         rereview_sample_size = coalesce(
           private.arcade_json_int(changes -> 'rereview_sample_size')::smallint, s.rereview_sample_size
         ),
         open_publishing = coalesce(private.arcade_json_bool(changes -> 'open_publishing'), s.open_publishing),
         open_publisher_app_limit = coalesce(
           private.arcade_json_int(changes -> 'open_publisher_app_limit')::smallint, s.open_publisher_app_limit
         ),
         allow_idn = coalesce(private.arcade_json_bool(changes -> 'allow_idn'), s.allow_idn),
         network_lookups = coalesce(private.arcade_json_bool(changes -> 'network_lookups'), s.network_lookups),
         min_domain_age_days = coalesce(
           private.arcade_json_int(changes -> 'min_domain_age_days')::smallint, s.min_domain_age_days
         ),
         report_hold_mode = coalesce(changes ->> 'report_hold_mode', s.report_hold_mode),
         report_hold_threshold = coalesce((changes ->> 'report_hold_threshold')::numeric, s.report_hold_threshold),
         report_hold_window_hours = coalesce(
           private.arcade_json_int(changes -> 'report_hold_window_hours')::smallint, s.report_hold_window_hours
         ),
         report_hold_daily_cap = coalesce(
           private.arcade_json_int(changes -> 'report_hold_daily_cap')::smallint, s.report_hold_daily_cap
         ),
         report_hold_child_safety_daily_cap = coalesce(
           private.arcade_json_int(changes -> 'report_hold_child_safety_daily_cap')::smallint,
           s.report_hold_child_safety_daily_cap
         ),
         updated_at = now(), updated_by = caller
   where s.id;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, null, 'ARCADE_ACCESS_CHANGED', null,
          jsonb_build_object('access', 'settings', 'changes', changes));
  return private.arcade_settings_json();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Weighing a report.
-- ---------------------------------------------------------------------------

-- Whether a report counts towards a hold of the game: an open report of
-- this game, filed within the window and after staff last put the game
-- back, by an account at least 7 days old with a verified email, not banned
-- and not the game's developer.
CREATE OR REPLACE FUNCTION private.arcade_report_qualifies(r public.reports, app public.arcade_apps)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    r.content_type = 'ARCADE_APP'
    and r.content_id = app.id
    and r.status in ('OPEN', 'REVIEWING')
    and r.created_at > now() - make_interval(hours => (
      select s.report_hold_window_hours::integer from private.arcade_settings s where s.id
    ))
    and (app.report_hold_released_at is null or r.created_at > app.report_hold_released_at)
    and r.reporter_id is distinct from app.profile_id
    and exists (
      select 1
        from public.profiles pr
        join uloggd_auth."user" u on u.id = pr.id
       where pr.id = r.reporter_id
         and pr.created_at <= now() - interval '7 days'
         and coalesce(u.email_verified, false)
    )
    and not private.arcade_profile_banned(r.reporter_id),
    false
  )
$$;

-- 1 when the reporter played the game for 30 active seconds in the 7 days
-- before reporting it, else 0.5: a report from the store page, or after a
-- glance, says less about what the game does.
CREATE OR REPLACE FUNCTION private.arcade_report_base(r public.reports, target_app uuid)
RETURNS numeric LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when coalesce(sum(p.active_seconds), 0) >= 30 then 1.0 else 0.5 end
    from public.arcade_plays p
   where p.profile_id = r.reporter_id
     and p.app_id = target_app
     and p.role = 'player'
     and p.started_at > r.created_at - interval '7 days'
     and p.started_at <= r.created_at
$$;

-- What a reporter's record says of their reports, any kind of content: 0
-- when at least three were dismissed and more than were upheld, 1.5 when at
-- least two were upheld and at least twice as many as were dismissed, else
-- 1. Open reports are neither.
CREATE OR REPLACE FUNCTION private.arcade_reporter_trust(reporter uuid)
RETURNS numeric LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when x.dismissed >= 3 and x.dismissed > x.resolved then 0
    when x.resolved >= 2 and x.resolved >= 2 * x.dismissed then 1.5
    else 1
  end::numeric
  from (
    select count(*) filter (where r.status = 'DISMISSED') as dismissed,
           count(*) filter (where r.status = 'RESOLVED') as resolved
      from public.reports r
     where r.reporter_id = reporter
  ) as x
$$;

-- What the reason weighs: a scam and child safety more, spam and "other",
-- which say least about a game, less.
CREATE OR REPLACE FUNCTION private.arcade_report_reason_factor(reason text)
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select case reason
    when 'SCAM' then 1.5
    when 'CHILD_SAFETY' then 1.5
    when 'SPAM' then 0.5
    when 'OTHER' then 0.5
    else 1.0
  end::numeric
$$;

-- A report's weight towards a volume hold of the game: 0 when it does not
-- count, else its base times the reporter's record times its reason.
CREATE OR REPLACE FUNCTION private.arcade_report_weight(r public.reports, app public.arcade_apps)
RETURNS numeric LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when private.arcade_report_qualifies(r, app) then
      private.arcade_report_base(r, app.id)
        * private.arcade_reporter_trust(r.reporter_id)
        * private.arcade_report_reason_factor(r.reason::text)
    else 0::numeric
  end
$$;

-- Who reported the game, as a hold shows it: how many people's reports
-- count, their weight, and the reason most of them gave (by count, then
-- weight, then how urgent it is). Null reason when none counts.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_summary(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with counted as (
    select q.reporter_id, q.reason, q.weight
      from (
        select r.reporter_id, r.reason::text as reason, private.arcade_report_weight(r, app) as weight
          from public.reports r
         where r.content_type = 'ARCADE_APP' and r.content_id = app.id
           and r.status in ('OPEN', 'REVIEWING')
      ) as q
     where q.weight > 0
  )
  select jsonb_build_object(
    'reporters', (select count(distinct c.reporter_id) from counted c),
    'weight', (select coalesce(sum(c.weight), 0) from counted c),
    'top_reason', (
      select c.reason from counted c
       group by c.reason
       order by count(*) desc, sum(c.weight) desc, private.moderation_reason_weight(c.reason) desc, c.reason
       limit 1
    )
  )
$$;

-- ---------------------------------------------------------------------------
-- 4. A hold.
-- ---------------------------------------------------------------------------

-- Whether a game can be put on hold now: the switch is on, and the game is
-- live and listed, or hidden only by its own failing checks (a hold then
-- keeps it hidden after the site recovers). A suspended game, one hidden
-- for a provider change or for reports already, and a draft are not.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_open(app public.arcade_apps)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    app.live_release_id is not null
    and (app.status = 'listed' or (app.status = 'hidden' and app.hidden_reason = 'invariant'))
    and (select s.report_hold_mode from private.arcade_settings s where s.id) <> 'off',
    false
  )
$$;

-- Whether the account started a child safety hold in the last 24 hours: a
-- report of theirs is among those the hold's `auto_hidden` line kept
-- (`child_safety_reports`, report ids rather than accounts, so the line
-- names nobody and an account's reports leave with it). The lines are the
-- ones the child safety cap counts, so a few, and never more than 50.
CREATE OR REPLACE FUNCTION private.arcade_reporter_started_child_safety_hold(reporter uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select exists (
    select 1
      from public.arcade_app_events e
      cross join lateral jsonb_array_elements_text(
        case when jsonb_typeof(e.metadata -> 'child_safety_reports') = 'array'
          then e.metadata -> 'child_safety_reports' else '[]'::jsonb end
      ) as held(report_id)
      join public.reports r on r.id = held.report_id::uuid
     where e.kind = 'auto_hidden'
       and e.at > now() - interval '24 hours'
       and e.metadata ->> 'reason' = 'reports'
       and e.metadata ->> 'hold' = 'child_safety'
       and r.reporter_id = reporter
  )
$$;

-- The CHILD_SAFETY reports that bring the game to a child safety hold now:
-- counting reports from somebody who played the game (base 1), whose record
-- is not poor (at least 1) and who has not started another child safety
-- hold in the last 24 hours. Without the last condition one account that
-- played five games could fill the cap and switch child safety auto-hide
-- off for everyone for the day; their report still weighs towards a volume
-- hold as any other. Oldest first.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_child_safety_reports(app public.arcade_apps)
RETURNS uuid[] LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(array_agg(r.id order by r.created_at, r.id), '{}'::uuid[])
    from public.reports r
   where r.content_type = 'ARCADE_APP' and r.content_id = app.id
     and r.status in ('OPEN', 'REVIEWING')
     and r.reason::text = 'CHILD_SAFETY'
     and private.arcade_report_qualifies(r, app)
     and private.arcade_report_base(r, app.id) >= 1
     and private.arcade_reporter_trust(r.reporter_id) >= 1
     and not private.arcade_reporter_started_child_safety_hold(r.reporter_id)
$$;

-- The kinds of hold the reports against the game reach now, the caps and
-- the game's own state aside: `child_safety` (mode child_safety or all) when
-- a CHILD_SAFETY report counts from somebody who played the game, whose
-- record is not poor and who started no other child safety hold in the last
-- 24 hours (private.arcade_report_hold_child_safety_reports); `volume` (mode
-- all) when the weights reach the threshold from at least two people and
-- staff have not put the game back in the last 7 days. Child safety first.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_triggers(app public.arcade_apps)
RETURNS text[] LANGUAGE sql STABLE SET search_path = ''
AS $$
  with q as (
    select r.reporter_id,
           f.base * f.trust * private.arcade_report_reason_factor(r.reason::text) as weight
      from public.reports r
      cross join lateral (
        select private.arcade_report_base(r, app.id) as base,
               private.arcade_reporter_trust(r.reporter_id) as trust
      ) as f
     where r.content_type = 'ARCADE_APP' and r.content_id = app.id
       and r.status in ('OPEN', 'REVIEWING')
       and private.arcade_report_qualifies(r, app)
  )
  select array_remove(array[
    case when s.report_hold_mode in ('child_safety', 'all')
          and cardinality(private.arcade_report_hold_child_safety_reports(app)) > 0
      then 'child_safety' end,
    case when s.report_hold_mode = 'all'
          and coalesce((select sum(q.weight) from q), 0) >= s.report_hold_threshold
          and (select count(distinct q.reporter_id) from q where q.weight > 0) >= 2
          and (app.report_hold_released_at is null or app.report_hold_released_at <= now() - interval '7 days')
      then 'volume' end
  ], null)
  from private.arcade_settings s
  where s.id
$$;

-- Whether a kind's cap stops another hold: its holds in the last 24 hours
-- (the timeline's `auto_hidden` lines with reason `reports`) have reached
-- report_hold_daily_cap, or report_hold_child_safety_daily_cap for child
-- safety. Each kind counts only its own.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_capped(hold_kind text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select (
    select count(*) from public.arcade_app_events e
     where e.kind = 'auto_hidden'
       and e.at > now() - interval '24 hours'
       and e.metadata ->> 'reason' = 'reports'
       and e.metadata ->> 'hold' = hold_kind
  ) >= (
    select case hold_kind
      when 'child_safety' then s.report_hold_child_safety_daily_cap
      else s.report_hold_daily_cap
    end
    from private.arcade_settings s where s.id
  )
$$;

-- Of the kinds the reports reach, the first whose cap has room, or null.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_pick(triggers text[])
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select t.kind
    from unnest(coalesce(triggers, '{}'::text[])) with ordinality as t(kind, at)
   where not private.arcade_report_hold_capped(t.kind)
   order by t.at
   limit 1
$$;

-- The hold the reports reach now and the caps allow, or null.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_kind(app public.arcade_apps)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select private.arcade_report_hold_pick(private.arcade_report_hold_triggers(app))
$$;

-- A hold the caps stopped, on the game's timeline (staff's alone, with no
-- actor): which kinds and the caps then. Once a day per kind and game, so a
-- game reported all day writes one line, not one per report.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_capped_event(app public.arcade_apps, holds text[])
RETURNS void LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  fresh text[];
begin
  select coalesce(array_agg(h.kind order by h.at), '{}'::text[]) into fresh
    from unnest(coalesce(holds, '{}'::text[])) with ordinality as h(kind, at)
   where not exists (
     select 1 from public.arcade_app_events e
      where e.app_id = app.id and e.kind = 'report_hold_capped'
        and e.at > now() - interval '24 hours'
        and e.metadata -> 'holds' ? h.kind
   );
  if cardinality(fresh) = 0 then
    return;
  end if;
  insert into public.arcade_app_events (app_id, kind, release_id, metadata)
  select app.id, 'report_hold_capped', app.live_release_id, jsonb_build_object(
      'holds', to_jsonb(fresh),
      'daily_cap', s.report_hold_daily_cap,
      'child_safety_daily_cap', s.report_hold_child_safety_daily_cap
    )
    from private.arcade_settings s where s.id;
end;
$$;

-- A hold as staff read it (ArcadeReportHold), or null: `due` while the
-- worker has yet to look again (who reported, as the reports stand now),
-- `applied` while the game is hidden for reports (who reported, as the
-- hold recorded it).
CREATE OR REPLACE FUNCTION private.arcade_report_hold_json(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when app.report_hold_due_at is not null then (
      select jsonb_build_object(
          'state', 'due',
          'kind', app.report_hold_kind,
          'due_at', app.report_hold_due_at,
          'applied_at', null,
          'released_at', app.report_hold_released_at,
          'reporters', coalesce((x.summary ->> 'reporters')::integer, 0),
          'window_hours', s.report_hold_window_hours,
          'top_reason', x.summary ->> 'top_reason'
        )
        from private.arcade_settings s
        cross join lateral (select private.arcade_report_hold_summary(app) as summary) as x
       where s.id
    )
    when app.status = 'hidden' and app.hidden_reason = 'reports' then coalesce((
      select jsonb_build_object(
          'state', 'applied',
          'kind', coalesce(e.metadata ->> 'hold', app.report_hold_kind),
          'due_at', null,
          'applied_at', e.at,
          'released_at', app.report_hold_released_at,
          'reporters', coalesce((e.metadata ->> 'reporters')::integer, 0),
          'window_hours', (e.metadata ->> 'window_hours')::integer,
          'top_reason', e.metadata ->> 'top_reason'
        )
        from public.arcade_app_events e
       where e.app_id = app.id and e.kind = 'auto_hidden' and e.metadata ->> 'reason' = 'reports'
       order by e.at desc, e.id desc
       limit 1
    ), jsonb_build_object(
      'state', 'applied', 'kind', app.report_hold_kind, 'due_at', null, 'applied_at', null,
      'released_at', app.report_hold_released_at, 'reporters', 0,
      'window_hours', (select s.report_hold_window_hours from private.arcade_settings s where s.id),
      'top_reason', null
    ))
  end
$$;

-- How one kind of hold stands against its cap over the last 24 hours: the
-- holds applied, as arcade_report_hold_capped counts them (`used`), the cap
-- (`cap`), whether it is reached (`full`), when the oldest of them leaves
-- the window so another fits (`room_at`; null while one fits, and with a
-- cap of 0, which only a change of the setting opens), how many games' holds
-- a full cap stopped (`stopped`, from their `report_hold_capped` lines) and
-- when the newest of those lines was written (`stopped_at`).
CREATE OR REPLACE FUNCTION private.arcade_report_hold_cap_json(hold_kind text, cap integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with applied as (
    select e.at
      from public.arcade_app_events e
     where e.kind = 'auto_hidden'
       and e.at > now() - interval '24 hours'
       and e.metadata ->> 'reason' = 'reports'
       and e.metadata ->> 'hold' = hold_kind
  ), stopped as (
    select e.app_id, e.at
      from public.arcade_app_events e
     where e.kind = 'report_hold_capped'
       and e.at > now() - interval '24 hours'
       and e.metadata -> 'holds' ? hold_kind
  ), counted as (
    select count(*)::integer as used from applied
  )
  select jsonb_build_object(
    'used', c.used,
    'cap', cap,
    'full', c.used >= cap,
    'room_at', case when c.used >= cap and cap > 0 then (
      select a.at + interval '24 hours' from applied a order by a.at offset (c.used - cap) limit 1
    ) end,
    'stopped', (select count(distinct x.app_id)::integer from stopped x),
    'stopped_at', (select max(x.at) from stopped x)
  )
  from counted c
$$;

-- The report holds against their caps, for the views staff open first (the
-- published games and the access view; ArcadeReportHoldCaps): the mode and
-- each kind's standing. A game's own `report_hold_capped` line says that its
-- hold was stopped, once a day; this says that auto-hide has stopped at all,
-- so nobody has to open the games one by one to find out. A cap is cheap to
-- fill on purpose (docs/operations/arcade.md, "Report holds"), which is why
-- staff must see it.
CREATE OR REPLACE FUNCTION private.arcade_report_hold_caps()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'mode', s.report_hold_mode,
    'volume', private.arcade_report_hold_cap_json('volume', s.report_hold_daily_cap),
    'child_safety', private.arcade_report_hold_cap_json('child_safety', s.report_hold_child_safety_daily_cap)
  )
  from private.arcade_settings s
  where s.id
$$;

-- ---------------------------------------------------------------------------
-- 5. Reporting schedules a hold; the worker settles it.
-- ---------------------------------------------------------------------------

/**
 * A player reports a game (arcade.md 10.4): `report_reason` is one of the
 * reasons a game can be reported for (SCAM first; never SPOILER), OTHER
 * with at least ten characters of details. The report names the game's
 * developer as its account, keeps the play it came from (`instance`, which
 * must be the reporter's own play of this game) or the live release when
 * it came from the store page, and asks for a re-check of the live release
 * within the hour, at most once an hour per game. Nobody reports their own
 * game; a second open report by the same person is the unique index's
 * 23505. Answers the report's id.
 *
 * Since 0132, while report holds are on, the report may also bring the
 * game to a hold (private.arcade_report_hold_kind): the hold is due at a
 * random moment one to ten minutes ahead, when the worker looks again
 * (settle_arcade_report_holds). Decided under the app's row lock, so two
 * reports at once schedule one hold. Nothing the developer reads moves: not
 * the app's updated_at, nor any column granted to them. A hold the day's cap
 * stops writes its line on the timeline instead.
 */
CREATE OR REPLACE FUNCTION public.report_arcade_app(
  target_app uuid,
  report_reason text,
  report_details text,
  instance uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
  play public.arcade_plays;
  clean_details text := nullif(btrim(coalesce(report_details, '')), '');
  context_release uuid;
  context_origin text;
  context_check uuid;
  filed uuid;
  triggers text[];
  hold text;
begin
  if caller is null then
    raise exception 'report: sign-in required' using errcode = '42501';
  end if;
  if private.arcade_profile_banned(caller) then
    raise exception 'account_suspended' using errcode = '42501';
  end if;
  if not private.current_mfa_verified() and exists (
    select 1 from uloggd_auth."user" u
     where u.id = caller and (u.two_factor_enabled or u.legacy_mfa_reenrollment)
  ) then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if report_reason is null or report_reason not in (
    'SCAM', 'SEXUAL_CONTENT', 'VIOLENCE', 'CHILD_SAFETY', 'SELF_HARM', 'HATE_SPEECH',
    'HARASSMENT', 'IMPERSONATION', 'PRIVACY', 'SPAM', 'OTHER'
  ) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'reason';
  end if;
  if clean_details is not null
     and (char_length(clean_details) > 1000 or not private.arcade_plain_text(clean_details, true)) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'details';
  end if;
  if report_reason = 'OTHER' and char_length(coalesce(clean_details, '')) < 10 then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'details';
  end if;

  select a.* into the_app from public.arcade_apps a where a.id = target_app;
  if not found or the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;

  if instance is not null then
    select p.* into play from public.arcade_plays p
     where p.id = instance and p.profile_id = caller and p.app_id = the_app.id;
    if not found then
      raise exception 'play_not_found' using errcode = 'P0002';
    end if;
    context_release := play.release_id;
    context_origin := play.origin;
  else
    context_release := the_app.live_release_id;
    context_origin := (select r.entry_origin from public.arcade_releases r where r.id = context_release);
  end if;
  context_check := (
    select c.id from public.arcade_url_checks c
     where c.release_id = context_release and c.completed_at is not null
     order by c.completed_at desc limit 1
  );

  -- The report first (its foreign keys take the reporter's and the
  -- developer's profile rows, shared), the app's row after: the order the
  -- developer's own writes take their profile and their app in.
  insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason, details)
  values (caller, the_app.profile_id, 'ARCADE_APP', the_app.id,
          report_reason::public."ReportReason", clean_details)
  returning id into filed;
  insert into private.arcade_report_context (report_id, app_id, instance_id, release_id, origin, check_id)
  values (filed, the_app.id, play.id, context_release, context_origin, context_check);

  -- The app's row, locked: another report at the same moment waits here, and
  -- then sees this one.
  select a.* into the_app from public.arcade_apps a where a.id = the_app.id for update;

  -- The re-check runs at a random moment of the next 50 minutes (still
  -- within the hour), and the app's updated_at stays: when somebody
  -- reported the game must not be readable from the time of its check,
  -- or the developer could find the reporter in the game's own logs.
  update public.arcade_apps a
     set report_check_at = now(),
         next_check_at = least(
           coalesce(a.next_check_at, 'infinity'::timestamptz),
           now() + random() * interval '50 minutes'
         )
   where a.id = the_app.id
     and a.live_release_id is not null
     and a.status in ('listed', 'hidden')
     and (a.report_check_at is null or a.report_check_at <= now() - interval '1 hour');

  -- A hold, for the same reason a random one to ten minutes ahead, and
  -- without touching updated_at. One due already stays as it is.
  if the_app.report_hold_due_at is null and private.arcade_report_hold_open(the_app) then
    triggers := private.arcade_report_hold_triggers(the_app);
    hold := private.arcade_report_hold_pick(triggers);
    if hold is not null then
      update public.arcade_apps a
         set report_hold_due_at = now() + interval '1 minute' + random() * interval '9 minutes',
             report_hold_kind = hold
       where a.id = the_app.id;
    elsif cardinality(triggers) > 0 then
      perform private.arcade_report_hold_capped_event(the_app, triggers);
    end if;
  end if;
  return filed;
end;
$$;

/**
 * Settles the report holds that are due (Arcade worker, uloggd_backend, every
 * minute): up to `max_apps` games, each looked at again under its lock. One
 * the reports still bring to a hold the caps allow is hidden with reason
 * `reports`, its timeline gets `auto_hidden` (no actor; the hold's kind, how
 * many people reported it in how many hours, the reason most gave and, for
 * a child safety hold, the ids of the reports that started it, which keep
 * their reporters from starting another for 24 hours) and its developer the
 * actor-less `arcade_app_hidden`. A hold the reports no longer reach
 * (dismissed, the switch turned off, the game suspended or hidden otherwise
 * meanwhile, or its child safety reporters having started another child
 * safety hold since) is dropped, and one the caps stop writes its
 * line. Either way the hold is no longer due. Answers the games it hid, so
 * the worker forgets their cached state.
 *
 * One session settles at a time (a try-lock: another answers nothing at
 * once), and a game whose row or developer's row another transaction holds
 * (a staff action, a report, an account deletion) is skipped until the next
 * minute, so no session ever waits here. The developer's row is taken first,
 * shared, as every staff change takes it (private.arcade_lock_app).
 */
CREATE OR REPLACE FUNCTION private.settle_arcade_report_holds(max_apps integer)
RETURNS TABLE (app_id uuid, slug text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  wanted integer := greatest(1, least(coalesce(max_apps, 10), 50));
  candidate record;
  the_app public.arcade_apps;
  triggers text[];
  hold text;
  summary jsonb;
  started jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('arcade_report_holds', 0)) then
    return;
  end if;
  for candidate in
    select a.id, a.profile_id
      from public.arcade_apps a
     where a.report_hold_due_at <= now()
     order by a.report_hold_due_at, a.id
     limit wanted
  loop
    if candidate.profile_id is not null then
      perform 1 from public.profiles p where p.id = candidate.profile_id for key share skip locked;
      if not found then
        continue;
      end if;
    end if;
    select a.* into the_app
      from public.arcade_apps a
     where a.id = candidate.id and a.report_hold_due_at <= now()
       for update skip locked;
    if not found then
      continue;
    end if;

    triggers := case when private.arcade_report_hold_open(the_app)
      then private.arcade_report_hold_triggers(the_app) else '{}'::text[] end;
    hold := private.arcade_report_hold_pick(triggers);

    if hold is null then
      update public.arcade_apps a set report_hold_due_at = null where a.id = the_app.id;
      if cardinality(triggers) > 0 then
        perform private.arcade_report_hold_capped_event(the_app, triggers);
      end if;
      continue;
    end if;

    summary := private.arcade_report_hold_summary(the_app);
    -- The reports that started a child safety hold, kept on its line. The
    -- next game of this loop already sees the line, so one reporter's two
    -- games due in the same run are not both held for child safety.
    started := case when hold = 'child_safety' then jsonb_build_object(
      'child_safety_reports', to_jsonb(private.arcade_report_hold_child_safety_reports(the_app))
    ) else '{}'::jsonb end;
    update public.arcade_apps a
       set status = 'hidden', hidden_reason = 'reports',
           report_hold_due_at = null, report_hold_kind = hold,
           updated_at = now()
     where a.id = the_app.id
    returning a.* into the_app;
    insert into public.arcade_app_events (app_id, kind, release_id, metadata)
    values (the_app.id, 'auto_hidden', the_app.live_release_id, jsonb_build_object(
      'reason', 'reports',
      'hold', hold,
      'reporters', coalesce((summary ->> 'reporters')::integer, 0),
      'window_hours', (select s.report_hold_window_hours from private.arcade_settings s where s.id),
      'top_reason', summary ->> 'top_reason'
    ) || started);
    perform private.arcade_notify(the_app.id, 'arcade_app_hidden');
    app_id := the_app.id;
    slug := the_app.slug;
    return next;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Staff put a game back.
-- ---------------------------------------------------------------------------

/**
 * A staff action on one game, by any staff member, never on their own:
 *
 *   suspend            the game stops being playable at once (launches,
 *                      identity tokens and new player documents are
 *                      refused; the route forgets its cached state), and
 *                      the reports named are resolved with it
 *   restore            back to listed (or draft, without a live release and
 *                      an approved page), re-checked within the minute;
 *                      needs a passkey session
 *   schedule_rereview  asks for a re-review of the live release, by a
 *                      reviewer, never announced to the developer; the
 *                      reports named are resolved with it
 *   release_hold       (0132) puts back a game a report hold hid, as a
 *                      restore does, re-checked within the minute, and the
 *                      developer is told it is back; or drops a hold that
 *                      is only due, which the developer never knew of. The
 *                      reports named, each an open report of this game
 *                      (`fields_invalid` DETAIL `report_ids` otherwise, at
 *                      most 100), are dismissed. The reports filed before
 *                      it no longer count, and for 7 days the reports'
 *                      volume does not hold the game again (a child safety
 *                      report still can). Needs a passkey session.
 *
 * Suspending a suspended game, restoring one that is not suspended, or
 * releasing one with no hold changes nothing and writes nothing (the named
 * reports are still resolved or dismissed, as answered by an action that
 * found nothing to change). Since 0132 a suspension and a restore drop a
 * hold that is only due.
 */
CREATE OR REPLACE FUNCTION public.moderate_arcade_app(
  target_app uuid,
  app_action text,
  reason text,
  note text,
  report_ids uuid[]
)
RETURNS public.arcade_apps LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(false);
  the_app public.arcade_apps;
  clean_reason text := private.arcade_clean_note(moderate_arcade_app.reason, 'reason', 1000);
  clean_note text := private.arcade_clean_note(moderate_arcade_app.note, 'note', 2000);
  changed boolean := false;
  details jsonb;
  hold_kind text;
  line uuid;
  one public.reports;
  dismissed uuid[] := '{}';
begin
  if app_action is null or app_action not in ('suspend', 'restore', 'schedule_rereview', 'release_hold') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'action';
  end if;
  if app_action = 'restore' and coalesce(cardinality(report_ids), 0) > 0 then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'report_ids';
  end if;
  the_app := private.arcade_lock_app(target_app);
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  if app_action in ('restore', 'release_hold') then
    perform private.arcade_require_passkey();
  end if;
  details := jsonb_build_object('note', clean_note);

  if app_action = 'suspend' then
    if the_app.status <> 'suspended' then
      update public.arcade_apps a
         set status = 'suspended', hidden_reason = null, report_hold_due_at = null, updated_at = now()
       where a.id = the_app.id
      returning a.* into the_app;
      insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
      values (the_app.id, 'suspended', caller, jsonb_build_object('reason', clean_reason, 'note', clean_note));
      perform private.arcade_audit('ARCADE_APP_SUSPENDED', the_app, clean_reason, details);
      perform private.arcade_notify(the_app.id, 'arcade_app_suspended');
      changed := true;
    end if;
    perform private.resolve_case_reports(
      report_ids, null, the_app.profile_id, 'ARCADE_APP', the_app.id,
      'ARCADE_APP_SUSPENDED', clean_reason, not changed);
  elsif app_action = 'restore' then
    if the_app.status = 'suspended' then
      update public.arcade_apps a
         set status = case when a.live_release_id is not null and a.approved_listing_id is not null
               then 'listed' else 'draft' end,
             hidden_reason = null,
             listed_at = case when a.live_release_id is not null and a.approved_listing_id is not null
               then coalesce(a.listed_at, now()) else a.listed_at end,
             first_failure_at = null,
             -- Re-checked by the next round of the worker: a game that was
             -- hidden for a provider change before it was suspended is
             -- hidden again if the change is still there.
             next_check_at = case when a.live_release_id is not null then now() else a.next_check_at end,
             report_hold_due_at = null,
             updated_at = now()
       where a.id = the_app.id
      returning a.* into the_app;
      insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
      values (the_app.id, 'restored', caller, jsonb_build_object('reason', clean_reason, 'note', clean_note));
      perform private.arcade_audit('ARCADE_APP_RESTORED', the_app, clean_reason, details);
      -- Told only when players can open it again: a game back to draft, or
      -- still held by its kill switch, is not "back on Arcade".
      perform private.arcade_notify_restored(the_app);
    end if;
  elsif app_action = 'release_hold' then
    if coalesce(cardinality(report_ids), 0) > 100 or exists (
      select 1 from unnest(coalesce(report_ids, '{}'::uuid[])) as x(id)
       where x.id is null or not exists (
         select 1 from public.reports r
          where r.id = x.id and r.content_type = 'ARCADE_APP' and r.content_id = the_app.id
            and r.status in ('OPEN', 'REVIEWING')
       )
    ) then
      raise exception 'fields_invalid' using errcode = '22023', detail = 'report_ids';
    end if;
    hold_kind := the_app.report_hold_kind;
    if the_app.status = 'hidden' and the_app.hidden_reason = 'reports' then
      -- Re-checked within the minute, as after a restore: a game whose site
      -- was failing before the hold, or moved meanwhile, is hidden again for
      -- that. first_failure_at stays, so a failure that went on is not
      -- counted from scratch.
      update public.arcade_apps a
         set status = case when a.live_release_id is not null and a.approved_listing_id is not null
               then 'listed' else 'draft' end,
             hidden_reason = null,
             listed_at = case when a.live_release_id is not null and a.approved_listing_id is not null
               then coalesce(a.listed_at, now()) else a.listed_at end,
             next_check_at = case when a.live_release_id is not null then now() else a.next_check_at end,
             report_hold_due_at = null,
             report_hold_released_at = now(),
             updated_at = now()
       where a.id = the_app.id
      returning a.* into the_app;
      insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
      values (the_app.id, 'restored', caller, jsonb_build_object(
        'reason', clean_reason, 'note', clean_note, 'release_hold', true, 'hold', hold_kind));
      line := private.arcade_audit('ARCADE_APP_RESTORED', the_app, clean_reason,
        details || jsonb_build_object('release_hold', true, 'hold', hold_kind, 'state', 'applied'));
      perform private.arcade_notify_restored(the_app);
      changed := true;
    elsif the_app.report_hold_due_at is not null then
      -- The developer never knew of a hold that was only due: updated_at
      -- stays, and the timeline's line is staff's.
      update public.arcade_apps a
         set report_hold_due_at = null, report_hold_released_at = now()
       where a.id = the_app.id
      returning a.* into the_app;
      insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
      values (the_app.id, 'report_hold_released', caller, jsonb_build_object(
        'reason', clean_reason, 'note', clean_note, 'hold', hold_kind));
      line := private.arcade_audit('ARCADE_APP_RESTORED', the_app, clean_reason,
        details || jsonb_build_object('release_hold', true, 'hold', hold_kind, 'state', 'due'));
      changed := true;
    end if;
    -- The reports named are dismissed after the game's locks, in id order,
    -- as resolve_case_reports closes them, each with its REPORT_DISMISSED
    -- line pointing at the action's.
    for one in
      select r.* from public.reports r
       where r.id = any(coalesce(report_ids, '{}'::uuid[]))
       order by r.id
       for update
    loop
      if one.status not in ('OPEN', 'REVIEWING') then
        continue;
      end if;
      update public.reports r
         set status = 'DISMISSED',
             reviewed_by = case
               when one.status = 'REVIEWING' then coalesce(one.reviewed_by, caller)
               else caller
             end,
             moderator_note = coalesce(clean_reason, r.moderator_note),
             reviewed_at = now(),
             updated_at = now()
       where r.id = one.id;
      insert into public.moderation_actions (moderator_id, target_profile_id, report_id, action, reason, metadata)
      values (caller, one.target_profile_id, one.id, 'REPORT_DISMISSED', clean_reason,
              jsonb_build_object('from', one.status::text, 'to', 'DISMISSED',
                'by', 'ARCADE_APP_RESTORED', 'action_id', line)
              || case when not changed then jsonb_build_object('content_unchanged', true) else '{}'::jsonb end);
      dismissed := dismissed || one.id;
    end loop;
    if line is not null and cardinality(dismissed) > 0 then
      update public.moderation_actions m
         set report_id = coalesce(m.report_id, dismissed[1]),
             metadata = m.metadata || jsonb_build_object('report_ids', to_jsonb(dismissed))
       where m.id = line;
    end if;
  else
    if the_app.live_release_id is null then
      raise exception 'release_not_found' using errcode = 'P0002';
    end if;
    if the_app.rereview_requested_at is null then
      -- updated_at stays: the developer reads it, and the re-review is not
      -- theirs to know of.
      update public.arcade_apps a
         set rereview_requested_at = now()
       where a.id = the_app.id
      returning a.* into the_app;
      insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
      values (the_app.id, 'rereview_scheduled', caller, the_app.live_release_id,
              jsonb_build_object('reason', clean_reason, 'note', clean_note));
      perform private.arcade_audit('ARCADE_REREVIEW_SCHEDULED', the_app, clean_reason,
        details || jsonb_build_object('release_id', the_app.live_release_id));
      changed := true;
    end if;
    perform private.resolve_case_reports(
      report_ids, null, the_app.profile_id, 'ARCADE_APP', the_app.id,
      'ARCADE_REREVIEW_SCHEDULED', clean_reason, not changed);
  end if;
  return the_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Staff read the holds.
-- ---------------------------------------------------------------------------

-- One published game (ArcadePublishedItem): 0129's, with `report_hold`.
CREATE OR REPLACE FUNCTION private.arcade_published_item(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with shown as (
    select l.id, l.name from private.arcade_display_listing(app.id) l
  ), live as (
    select r.* from public.arcade_releases r where r.id = app.live_release_id
  ), newest as (
    select private.arcade_check_json(c, (select live.approved_entry_sha256 from live)) as check_json
      from public.arcade_url_checks c
     where c.release_id = app.live_release_id and c.completed_at is not null
     order by c.completed_at desc
     limit 1
  )
  select jsonb_build_object(
    'app_id', app.id,
    'slug', app.slug,
    'name', coalesce((select s.name from shown s), app.slug),
    'icon_url', private.arcade_media_key((select s.id from shown s), 'icon', 0),
    'status', app.status,
    'hidden_reason', app.hidden_reason,
    'live_release_id', app.live_release_id,
    'entry_url', (select live.entry_url from live),
    'last_check', (select newest.check_json from newest),
    'changed_since_approval', coalesce(((select newest.check_json from newest) ->> 'changed_since_approval')::boolean, false),
    'data_events', (
      select jsonb_build_object(
        'pending', count(*) filter (where e.delivered_at is null and e.failed_at is null),
        'failed', count(*) filter (where e.failed_at is not null)
      )
      from private.arcade_data_events e where e.app_id = app.id
    ),
    'flagged', exists (
      select 1 from private.arcade_flags f where f.app_id = app.id and f.cleared_at is null
    ),
    'open_reports', (
      select count(*) from public.reports r
       where r.content_type = 'ARCADE_APP' and r.content_id = app.id
         and r.status in ('OPEN', 'REVIEWING')
    ),
    'listed_at', app.listed_at,
    'timeline', private.arcade_timeline(app.id, 10),
    -- When a person last vouched for the live release, and whether a
    -- re-review waits and why.
    'last_reviewed_at', private.arcade_last_review(app),
    'rereview', case when app.rereview_requested_at is not null then jsonb_build_object(
      'source', private.arcade_rereview_source(app) ->> 'source',
      'requested_at', app.rereview_requested_at
    ) end,
    -- A report hold due or applied (0132).
    'report_hold', private.arcade_report_hold_json(app)
  )
$$;

/**
 * The published games (ArcadePublishedPage): every game with a live
 * release or a listed, hidden or suspended status, newest listing first,
 * paged by a cursor of the last item. `search` matches the slug or the
 * approved name, or is an app id. `state_filter` (0132) narrows them:
 * `all`, `report_hidden` (hidden by a report hold), `reported` (with open
 * reports) or `suspended`; null reads `all`, anything else is
 * `fields_invalid` DETAIL `state`. The page also says how the report holds
 * stand against their daily caps (`report_holds`,
 * private.arcade_report_hold_caps), whatever the filter, so staff looking
 * at the published games learn there that auto-hide has stopped. Staff only.
 */
CREATE OR REPLACE FUNCTION public.arcade_published(search text, after_cursor text, page_size integer, state_filter text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  wanted integer := greatest(1, least(coalesce(page_size, 50), 100));
  needle text := nullif(btrim(left(coalesce(search, ''), 80)), '');
  wanted_state text := coalesce(state_filter, 'all');
  exact uuid;
  after_at timestamptz;
  after_id uuid;
  items jsonb;
  last_key text;
  more boolean;
begin
  if wanted_state not in ('all', 'report_hidden', 'reported', 'suspended') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'state';
  end if;
  select c.after_at, c.after_id into after_at, after_id from private.arcade_cursor(after_cursor) c;
  if needle ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    exact := needle::uuid;
  end if;
  if needle is not null then
    needle := '%' || replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with page as (
    select a, coalesce(a.listed_at, a.created_at) as sort_at
      from public.arcade_apps a
     where a.status <> 'removed'
       and (a.live_release_id is not null or a.status in ('listed', 'hidden', 'suspended'))
       and case wanted_state
         when 'report_hidden' then a.status = 'hidden' and a.hidden_reason = 'reports'
         when 'reported' then exists (
           select 1 from public.reports r
            where r.content_id = a.id and r.content_type = 'ARCADE_APP'
              and r.status in ('OPEN', 'REVIEWING')
         )
         when 'suspended' then a.status = 'suspended'
         else true
       end
       and (needle is null
            or a.id = exact
            or a.slug ilike needle
            or exists (
              select 1 from public.arcade_listings l
               where l.id = a.approved_listing_id and l.name ilike needle
            ))
       and (after_at is null or (coalesce(a.listed_at, a.created_at), a.id) < (after_at, after_id))
     order by sort_at desc, a.id desc
     limit wanted + 1
  ), numbered as (
    select p.*, row_number() over (order by p.sort_at desc, (p.a).id desc) as n from page p
  )
  select
    coalesce(jsonb_agg(private.arcade_published_item(n.a) order by n.n) filter (where n.n <= wanted), '[]'::jsonb),
    max(case when n.n = wanted then
      (floor(extract(epoch from n.sort_at) * 1000000))::bigint::text || '_' || (n.a).id::text end),
    count(*) > wanted
    into items, last_key, more
    from numbered n;
  return jsonb_build_object(
    'data', items,
    'next', case when more then last_key end,
    'report_holds', private.arcade_report_hold_caps()
  );
end;
$$;

-- The three arguments of 0128, every state, as the previous build calls it.
CREATE OR REPLACE FUNCTION public.arcade_published(search text, after_cursor text, page_size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
begin
  return public.arcade_published(search, after_cursor, page_size, 'all');
end;
$$;

/**
 * The Acesso tab (ArcadeAccessOverview): 0131's, and since 0132 how the
 * report holds stand against their daily caps (`report_holds`), beside the
 * settings that set them. ADMIN only. A denylist entry and a block are
 * deleted when they are lifted, so every one listed is active.
 */
CREATE OR REPLACE FUNCTION public.arcade_access_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
begin
  perform private.arcade_require_admin(caller);
  return jsonb_build_object(
    'publishers', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id', x.profile_id, 'username', p.username,
          'note', x.note, 'added_at', x.added_at
        ) order by x.added_at desc, x.profile_id)
        from private.arcade_publishers x
        left join public.profiles p on p.id = x.profile_id
    ), '[]'::jsonb),
    'reviewers', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id', x.profile_id, 'username', p.username,
          'note', x.note, 'added_at', x.added_at
        ) order by x.added_at desc, x.profile_id)
        from private.arcade_reviewers x
        left join public.profiles p on p.id = x.profile_id
    ), '[]'::jsonb),
    'denylist', coalesce((
      select jsonb_agg(jsonb_build_object(
          'pattern', d.pattern, 'reason', d.reason, 'active', true, 'added_at', d.added_at
        ) order by d.pattern)
        from private.arcade_host_denylist d
    ), '[]'::jsonb),
    'publisher_blocks', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id', b.profile_id, 'username', p.username,
          'reason', b.reason, 'added_at', b.added_at
        ) order by b.added_at desc, b.profile_id)
        from private.arcade_publisher_blocks b
        left join public.profiles p on p.id = b.profile_id
    ), '[]'::jsonb),
    'network_denylist', coalesce((
      select jsonb_agg(jsonb_build_object(
          'kind', d.kind, 'value', d.value, 'action', d.action,
          'reason', d.reason, 'added_at', d.added_at
        ) order by d.kind, lower(d.value))
        from private.arcade_network_denylist d
    ), '[]'::jsonb),
    'settings', private.arcade_settings_json(),
    'global_kill', exists (
      select 1 from private.arcade_flags f where f.level = 'global' and f.cleared_at is null
    ),
    'report_holds', private.arcade_report_hold_caps()
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. What the developer never reads of a hold.
-- ---------------------------------------------------------------------------

-- The timeline kinds staff keep to themselves: a re-review scheduled by hand
-- and its quiet pass are never announced (10.3), or a cloaking site would
-- serve the reviewer its clean page. A pass that relists also writes
-- `relisted`, which the developer sees. Since 0132 a hold the caps stopped
-- and one staff dropped before it was applied, neither of which the
-- developer ever saw.
CREATE OR REPLACE FUNCTION private.arcade_staff_only_event(event_kind text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select event_kind in ('rereview_scheduled', 'rereview_passed', 'report_hold_capped', 'report_hold_released')
$$;

-- The account's data (art. 18 II and V): what 0130 exported, and since 0132
-- each Arcade app without its report hold (when one is due, what kind, when
-- staff last released one), as without when a report asked for a re-check.
-- That a game was hidden for reports is in its status and events.
--
-- A session that still owes its second factor gets nothing at all
-- (`mfa_required`, 42501, as 0129 decided), whatever the route in front of
-- it checks. An account with no second factor has nothing but the password
-- to ask for.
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
    -- Without when a report or staff asked for a re-check or a re-review,
    -- or a report hold (since 0132), which the owner view leaves out too
    -- (the column grants above), and with each check's kind as the owner
    -- view shows it.
    'arcade_apps', (
      select coalesce(jsonb_agg(
          to_jsonb(a) - 'report_check_at' - 'rereview_requested_at' - 'next_check_at'
            - 'report_hold_due_at' - 'report_hold_kind' - 'report_hold_released_at'
          || jsonb_build_object(
          'listings', (
            select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
                'media', (
                  select coalesce(jsonb_agg(to_jsonb(m) order by m.kind, m.position), '[]'::jsonb)
                    from public.arcade_app_media m where m.listing_id = l.id
                )
              ) order by l.number), '[]'::jsonb)
              from public.arcade_listings l where l.app_id = a.id
          ),
          'releases', (
            select coalesce(jsonb_agg(
                to_jsonb(r) - 'review_claimed_by' - 'review_claimed_until' order by r.number
              ), '[]'::jsonb)
              from public.arcade_releases r where r.app_id = a.id
          ),
          'checks', (
            select coalesce(jsonb_agg(
                to_jsonb(c) - 'check_token' - 'requested_by'
                  || jsonb_build_object('kind', private.arcade_owner_check_kind(c))
                order by c.created_at
              ), '[]'::jsonb)
              from public.arcade_url_checks c where c.app_id = a.id
          ),
          'events', (
            select coalesce(jsonb_agg(
                jsonb_build_object('kind', e.kind, 'at', e.at, 'release_id', e.release_id) order by e.at, e.id
              ), '[]'::jsonb)
              from public.arcade_app_events e
             where e.app_id = a.id and not private.arcade_staff_only_event(e.kind)
          )
        ) order by a.created_at), '[]'::jsonb)
        from public.arcade_apps a where a.profile_id = private.current_profile_id()
    ),
    'arcade_developer_terms', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.accepted_at), '[]'::jsonb)
        from private.arcade_developer_terms t where t.profile_id = private.current_profile_id()
    ),
    'arcade_origins', (
      select coalesce(jsonb_agg(to_jsonb(o) order by o.claimed_at), '[]'::jsonb)
        from private.arcade_origins o where o.profile_id = private.current_profile_id()
    ),
    'arcade_publisher_block', (
      select jsonb_build_object('since', b.added_at)
        from private.arcade_publisher_blocks b where b.profile_id = private.current_profile_id()
    ),
    -- Reached only by a session that passed the account's second factor,
    -- or by an account that has none (the refusal above).
    'arcade_dev_overrides', (
      select coalesce(jsonb_agg(to_jsonb(o) order by o.set_at), '[]'::jsonb)
        from public.arcade_dev_overrides o
       where o.profile_id = private.current_profile_id()
    ),
    'arcade_grants', (
      select coalesce(jsonb_agg(to_jsonb(g) order by g.granted_at), '[]'::jsonb)
        from public.arcade_grants g where g.profile_id = private.current_profile_id()
    ),
    -- What uloggd keeps and sends a game about the player's grants (renames,
    -- revokes and their delivery), found by the grant's pairwise subject;
    -- without the worker's lease.
    'arcade_data_events', (
      select coalesce(jsonb_agg(
          to_jsonb(e) - 'lease_token' - 'lease_until' order by e.created_at, e.id
        ), '[]'::jsonb)
        from private.arcade_data_events e
        join public.arcade_grants g on g.app_id = e.app_id and g.subject = e.subject
       where g.profile_id = private.current_profile_id()
    ),
    'arcade_notices', (
      select coalesce(jsonb_agg(to_jsonb(n) order by n.accepted_at), '[]'::jsonb)
        from public.arcade_notices n where n.profile_id = private.current_profile_id()
    ),
    'arcade_plays', (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.started_at), '[]'::jsonb)
        from public.arcade_plays p where p.profile_id = private.current_profile_id()
    ),
    'arcade_reviews', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.claimed_at), '[]'::jsonb)
        from public.arcade_reviews v where v.reviewer_id = private.current_profile_id()
    )
  )
  where private.current_profile_id() is not null
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 9. Privileges. The helpers are closed to all four roles; the settling is
-- the backend's alone; the four-argument reader opens to
-- uloggd_authenticated (it checks who calls). The replaced functions keep
-- the grants they had.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.arcade_report_qualifies(public.reports, public.arcade_apps),
  private.arcade_report_base(public.reports, uuid),
  private.arcade_reporter_trust(uuid),
  private.arcade_report_reason_factor(text),
  private.arcade_report_weight(public.reports, public.arcade_apps),
  private.arcade_report_hold_summary(public.arcade_apps),
  private.arcade_report_hold_open(public.arcade_apps),
  private.arcade_reporter_started_child_safety_hold(uuid),
  private.arcade_report_hold_child_safety_reports(public.arcade_apps),
  private.arcade_report_hold_triggers(public.arcade_apps),
  private.arcade_report_hold_capped(text),
  private.arcade_report_hold_pick(text[]),
  private.arcade_report_hold_kind(public.arcade_apps),
  private.arcade_report_hold_capped_event(public.arcade_apps, text[]),
  private.arcade_report_hold_json(public.arcade_apps),
  private.arcade_report_hold_cap_json(text, integer),
  private.arcade_report_hold_caps(),
  private.settle_arcade_report_holds(integer),
  public.arcade_published(text, text, integer, text)
FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

GRANT EXECUTE ON FUNCTION private.settle_arcade_report_holds(integer) TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.arcade_published(text, text, integer, text) TO uloggd_authenticated;
