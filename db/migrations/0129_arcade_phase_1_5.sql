-- Arcade, phase 1.5: a development URL a game's owner can open on uloggd,
-- weekly re-review sampling with a different-reviewer rule, the check diff
-- staff read, the owner summary the developer portal lists, data events that
-- wait while a game has no events URL, and one merged prune.
--
-- The design is docs/architecture/arcade.md; the signatures, shapes and
-- refusal reasons are docs/architecture/arcade-contract.md. This file adds,
-- in order:
--
--  1. Pure helpers: the origin grammar of a development URL, and the weight
--     of a game in the weekly re-review draw.
--  2. Re-review sampling: the ISO-week ledger, the candidates and the draw
--     (every game at the 77-day floor, plus a weighted sample of up to
--     `rereview_sample_size` reviewed 7 to 76 days ago),
--     private.sample_arcade_rereviews for the Arcade worker
--     (uloggd_backend only, once a week across replicas), the coverage
--     strip for staff, and the rule that whoever approved a live release
--     does not claim its re-review while another named reviewer could
--     (`same_reviewer`; alone, they may, and the decision records it).
--  3. The check diff: two completed checks of a game side by side for
--     staff, with sensible defaults and the anchors to pick from.
--  4. The owner summary: one row of the developer portal's apps list, which
--     never refuses. Data events of a game with no events URL are held: not
--     leased and not mailed as failing, and their seven days of retries run
--     from their first attempt. `pending` still counts them, as it always
--     has; the new `held` says how many of those wait for a URL.
--  5. Last, the columns and the table on tables every launch or heartbeat
--     touches, in the order those requests take them: the settings'
--     `rereview_sample_size`, arcade_plays.via_override, the data events'
--     `first_attempted_at`, then an index for the approved check and
--     public.arcade_dev_overrides.
--  6. The development URL: its helpers, the owner's read, save and clear
--     (all three, like opening it, on a session that passed its second
--     factor: the URL is often a tunnel into the owner's machine), and the
--     frame policy, the launch, the play state and the running-play check,
--     which learn the `override` kind. The host denylist applies to it,
--     except the six ephemeral tunnels 0127 seeded.
--  7. The export (refused whole to a session that still owes its second
--     factor, and carrying the account's development URLs) and the prune:
--     checks after 180 days except a live game's approved check, held
--     events 30 days after they were first attempted or written,
--     development URLs 30 days after they expired.
--
-- New refusal reasons: override_not_found (P0002), override_expired (55006)
-- and same_reviewer (42501). Every refusal raises MESSAGE = the reason and
-- the SQLSTATE of its class; DETAIL names the field of an input refusal.
--
-- The build running before this one keeps working:
--
--  - It never calls the new functions (arcade_dev_override,
--    set_arcade_dev_override, clear_arcade_dev_override,
--    arcade_rereview_coverage, arcade_check_diff, arcade_owner_summary,
--    sample_arcade_rereviews) and never reads arcade_dev_overrides.
--  - The replaced functions keep their signatures and result types.
--    launch_arcade_app and arcade_frame_policy answer live, review and test
--    launches exactly as before; arcade_play_state_json and arcade_live_play
--    answer every play with via_override false exactly as before, and the
--    previous build makes no other.
--  - The new columns have constant defaults (rereview_sample_size 3,
--    via_override false, first_attempted_at null), so every stored row
--    stays valid and every insert the previous build makes is valid, the
--    new check on arcade_plays included.
--  - The previous console calls claim_arcade_review, decide_arcade_rereview,
--    arcade_review_queue (through arcade_queue_item), arcade_review_item,
--    arcade_published and set_arcade_settings with the same signatures and
--    ignores the new JSON keys. An approver's re-review claim is now refused
--    with `same_reviewer`, a reason the previous console does not know and
--    shows as its generic refusal.
--  - The previous portal reads the owner view's data_events and ignores the
--    new `held`; `pending` and `oldest_pending_at` keep their meaning (every
--    event neither delivered nor failed, held ones included).
--  - The previous export route calls the export on a session that still
--    owes its second factor; the export now refuses it (42501
--    `mfa_required`, which that route answers as forbidden). Otherwise it
--    forwards the document as it is, with one more key.
--  - The previous Arcade worker never samples. Its data event claim,
--    completion and prune are the ones here, which hold events of a game
--    with no events URL, count the week from the first attempt (from when
--    the event was written for one first attempted before this file), and
--    keep a live game's approved check.
--
-- Locks. Sections 1 to 4 only create functions and one new table without
-- foreign keys. Section 5 then takes, in this order and until the COMMIT,
-- which follows within milliseconds (the rest of the file only creates
-- functions and grants):
--
--  - public.profiles in SHARE ROW EXCLUSIVE, as 0128 does, since an account
--    deletion holds it and then reaches the tables below;
--  - ACCESS EXCLUSIVE on private.arcade_settings, then public.arcade_plays,
--    then private.arcade_data_events: new columns with constant defaults,
--    so nothing is rewritten, and the check on arcade_plays added NOT VALID,
--    so nothing is scanned;
--  - SHARE on public.arcade_releases for the new index, then SHARE ROW
--    EXCLUSIVE on public.arcade_apps and public.arcade_releases for the
--    foreign keys of arcade_dev_overrides.
--
-- That is the order the requests that run while players are online take
-- them in. A launch and a consent read the settings before the play; a
-- consent writes data events after reading the play; the heartbeat and an
-- identity request read the play and then the host denylist, which this
-- file leaves alone (the development URL's exemption for the seeded tunnels
-- is a condition in arcade_override_host_denied, not a column); the Arcade
-- worker's prune deletes plays before data events, and its delivery takes
-- data events alone and then the app. So each of them either finishes
-- before this file reaches the table it holds, or waits for the commit
-- without holding anything this file still needs. tests/db
-- (arcade-migration-locks) replays the file against a heartbeat, an
-- identity request, a consent that renames and a launch caught halfway.
-- A path that took two of these tables the other way round (none of those
-- traced does) would meet this file in a circle: PostgreSQL ends one of the
-- two after a second, so that request fails once, or the file fails whole
-- and can be run again. The runner's lock_timeout is 8 seconds; past it,
-- too, the file fails whole.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the tables, columns and indexes are IF NOT EXISTS, the
-- check on arcade_plays is added only when missing, the policy is dropped
-- and created, functions are replaced, grants are restated.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Pure helpers.
-- ---------------------------------------------------------------------------

-- An origin a development URL may use. A loopback one: http or https on
-- localhost, 127.0.0.1 or a name under .localhost (lowercase LDH labels),
-- any port from 1 to 65535 or none, and nothing that names uloggd. Or an
-- https origin on a host a release could use (arcade_host_valid), with any
-- port. Everything else is refused: [::1] and every other IP literal, http
-- on a public host, uppercase, credentials, a path or a query. The address a
-- public host resolves to is the route's DNS check at save time; the URL is
-- never fetched by uloggd.
--
-- Only the canonical spelling a browser gives the origin, which is what the
-- route sends: never the scheme's own port (http://localhost:80 is
-- http://localhost, and https://studio.example.com:443 would slip past the
-- claim another game holds on https://studio.example.com), and never a host
-- whose last label is a number, 0x hexadecimal included, which a browser
-- reads as an IPv4 address (1.2.3.0x4 is 1.2.3.4).
CREATE OR REPLACE FUNCTION private.arcade_override_origin_valid(origin text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select coalesce(
    origin !~ '^http://[^/]*:80$'
    and origin !~ '^https://[^/]*:443$'
    and case
      when origin ~ '^https?://(?:localhost|127\.0\.0\.1|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+localhost)(?::[1-9][0-9]{0,4})?$'
        then not private.arcade_names_uloggd(origin)
          and coalesce(substring(origin from ':([0-9]+)$')::integer <= 65535, true)
      when origin ~ '^https://[^/:?#@]+(?::[1-9][0-9]{0,4})?$'
        then private.arcade_host_valid(substring(origin from '^https://([^/:?#@]+)'))
          and substring(origin from '^https://([^/:?#@]+)') !~ '\.(?:[0-9]+|0x[0-9a-f]*)$'
          and coalesce(substring(origin from ':([0-9]+)$')::integer <= 65535, true)
      else false
    end,
    false
  )
$$;

-- How much a game weighs in the weekly re-review draw. Three factors, each
-- at least one quarter, so a quiet game is still drawn now and then:
--
--   1 + ln(1 + players)        players: distinct players of the last 28
--                              days; a game many people play matters more,
--                              but a hit does not crowd out the rest;
--   1 + 2 * least(hashes, 5)   hashes: entry documents the checks saw that
--                              no review vouched for, counting at most 5;
--   0.25 + least(days, 77)/77  days: since the last review, up to the
--                              77-day floor, at which a game is no longer
--                              drawn but scheduled (arcade_rereview_draw).
--
-- The constants live here and nowhere else, and are not published to
-- developers: a weight they could compute is one they could game.
CREATE OR REPLACE FUNCTION private.arcade_rereview_weight(players integer, hash_changes integer, days_since_review integer)
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select (1 + ln((1 + players)::numeric))
       * (1 + 2 * least(hash_changes, 5))
       * (0.25 + least(days_since_review, 77) / 77.0)
$$;

-- ---------------------------------------------------------------------------
-- 2. Re-review sampling and the different-reviewer rule.
-- ---------------------------------------------------------------------------

-- One row per ISO week the sampler ran: what it saw and what it scheduled,
-- with each pick's factors. The row is the once-a-week guard (inserted first,
-- ON CONFLICT DO NOTHING, in the transaction that schedules), and the
-- coverage strip's history. Never pruned: one small row a week.
CREATE TABLE IF NOT EXISTS private.arcade_rereview_weeks (
  week_start date PRIMARY KEY
    CONSTRAINT arcade_rereview_weeks_monday CHECK (extract(isodow from week_start) = 1),
  ran_at timestamptz NOT NULL DEFAULT now(),
  sample_size smallint NOT NULL DEFAULT 0,
  eligible integer NOT NULL DEFAULT 0,
  quarterly integer NOT NULL DEFAULT 0,
  sampled integer NOT NULL DEFAULT 0,
  picks jsonb NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE private.arcade_rereview_weeks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arcade_rereview_weeks FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- Who approved a release: the reviewer of its latest approving review, or
-- null (none recorded, or the reviewer's account is gone).
CREATE OR REPLACE FUNCTION private.arcade_release_approver(target_release uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = ''
AS $$
  select v.reviewer_id
    from public.arcade_reviews v
   where v.kind = 'release' and v.release_id = target_release and v.decision = 'approved'
   order by v.decided_at desc nulls last
   limit 1
$$;

-- Whether a re-review of the game could go to somebody other than
-- `excluded`: a named reviewer who is still staff, not under a site ban, and
-- not the game's developer. Staff who are not named do not count, nor does
-- a named reviewer who lost the role.
CREATE OR REPLACE FUNCTION private.arcade_other_reviewer(app public.arcade_apps, excluded uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select exists (
    select 1 from private.arcade_reviewers v
     where v.profile_id is distinct from excluded
       and v.profile_id is distinct from app.profile_id
       and private.is_moderator(v.profile_id)
       and not private.arcade_profile_banned(v.profile_id)
  )
$$;

-- When a person last vouched for the live release: its approval, or the
-- latest approving or passing review of it, whichever is newer. Null
-- without a live release, or for one approved without a recorded time,
-- which then counts as overdue.
CREATE OR REPLACE FUNCTION private.arcade_last_review(app public.arcade_apps)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = ''
AS $$
  select greatest(
    (select r.approved_at from public.arcade_releases r where r.id = app.live_release_id),
    (select max(v.decided_at) from public.arcade_reviews v
      where v.release_id = app.live_release_id
        and v.kind in ('release', 'rereview')
        and v.decision in ('approved', 'passed'))
  )
$$;

-- A game the re-reviews cover: listed and playable as far as the game goes
-- (arcade_live_ready), its developer not under a site ban. Suspended,
-- hidden, flagged, draft and removed games are not; a global kill is
-- uloggd's own outage and changes nothing here.
CREATE OR REPLACE FUNCTION private.arcade_rereview_eligible(app public.arcade_apps)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(
    app.status = 'listed'
    and private.arcade_live_ready(app)
    and not (app.profile_id is not null and private.arcade_profile_banned(app.profile_id)),
    false
  )
$$;

-- Every eligible game with its draw factors: when it was last reviewed and
-- how many days ago (null for never, which counts as overdue), its distinct
-- live players of the last 28 days, and how many entry hashes the checks of
-- its live release saw since that review that no review vouched for (the
-- approved hash, and the hash of the check the last passed re-review
-- certified, are not changes). Games already waiting for a re-review are
-- here too, with when they started waiting.
CREATE OR REPLACE FUNCTION private.arcade_rereview_candidates()
RETURNS TABLE (
  app_id uuid, live_release_id uuid, last_reviewed_at timestamptz, days_since_review integer,
  players_28d integer, hash_changes integer, weight numeric, waiting_since timestamptz
)
LANGUAGE sql STABLE SET search_path = ''
AS $$
  with eligible as (
    select a.id, a.live_release_id, a.rereview_requested_at,
           private.arcade_last_review(a) as last_reviewed_at
      from public.arcade_apps a
     where a.status = 'listed' and private.arcade_rereview_eligible(a)
  ), factors as (
    select e.*,
      case when e.last_reviewed_at is not null
        then floor(extract(epoch from now() - e.last_reviewed_at) / 86400)::integer
      end as days,
      (select count(distinct p.profile_id)::integer
         from public.arcade_plays p
        where p.app_id = e.id and p.role = 'player' and p.mode = 'live'
          and p.started_at > now() - interval '28 days') as players,
      (select count(distinct c.entry_sha256)::integer
         from public.arcade_url_checks c
         join public.arcade_releases r on r.id = c.release_id
        where c.release_id = e.live_release_id
          and c.completed_at is not null
          and c.entry_sha256 is not null
          and (e.last_reviewed_at is null or c.completed_at > e.last_reviewed_at)
          and c.entry_sha256 is distinct from r.approved_entry_sha256
          and c.entry_sha256 is distinct from (
            select certified.entry_sha256
              from public.arcade_reviews v
              join public.arcade_url_checks certified on certified.id = v.check_id
             where v.kind = 'rereview' and v.decision = 'passed' and v.release_id = e.live_release_id
             order by v.decided_at desc
             limit 1
          )) as hashes
      from eligible e
  )
  select f.id, f.live_release_id, f.last_reviewed_at, f.days, f.players, f.hashes,
         private.arcade_rereview_weight(f.players, f.hashes, f.days), f.rereview_requested_at
    from factors f
$$;

-- The week's picks among the games not already waiting: every game at the
-- 77-day floor or past it (or never reviewed) is scheduled as `quarterly`,
-- whatever the sample size, so no game goes a quarter without a review; then
-- up to `sample_size` (at most 10) of those reviewed 7 to 76 days ago, drawn
-- as `sample` with probability in proportion to their weight
-- (Efraimidis-Spirakis: the smallest -ln(u)/weight). A game reviewed within
-- the week is never drawn. The candidates are read once.
CREATE OR REPLACE FUNCTION private.arcade_rereview_draw(sample_size integer)
RETURNS TABLE (
  app_id uuid, live_release_id uuid, source text, last_reviewed_at timestamptz,
  days_since_review integer, players_28d integer, hash_changes integer, weight numeric
)
LANGUAGE sql VOLATILE SET search_path = ''
AS $$
  with candidates as materialized (
    select c.* from private.arcade_rereview_candidates() c where c.waiting_since is null
  )
  select c.app_id, c.live_release_id, 'quarterly', c.last_reviewed_at,
         c.days_since_review, c.players_28d, c.hash_changes, c.weight
    from candidates c
   where c.days_since_review is null or c.days_since_review >= 77
  union all
  (select c.app_id, c.live_release_id, 'sample', c.last_reviewed_at,
          c.days_since_review, c.players_28d, c.hash_changes, c.weight
     from candidates c
    where c.days_since_review between 7 and 76
    order by -ln(1 - random()) / c.weight::double precision, c.app_id
    limit greatest(0, least(coalesce(sample_size, 0), 10)))
$$;

-- Why a game waits for a re-review, for staff only: the schedule's own
-- event at the moment it was asked for (`sample` or `quarterly` with the
-- week and the factors the draw used, or `staff` for one scheduled by
-- hand), else `provider_change` when a re-check that saw the provider move
-- asked for it, else `staff`. Null while none is waiting. Never the staff
-- reason or note. Every key is present, null where it does not apply.
CREATE OR REPLACE FUNCTION private.arcade_rereview_source(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when app.rereview_requested_at is null then null else coalesce(
    (select jsonb_build_object(
        'source', coalesce(e.metadata ->> 'source', 'staff'),
        'requested_at', app.rereview_requested_at,
        'week', e.metadata -> 'week',
        'players_28d', e.metadata -> 'players_28d',
        'hash_changes', e.metadata -> 'hash_changes',
        'days_since_review', e.metadata -> 'days_since_review',
        'weight', e.metadata -> 'weight'
      )
       from public.arcade_app_events e
      where e.app_id = app.id and e.kind = 'rereview_scheduled' and e.at = app.rereview_requested_at
      order by e.id desc
      limit 1),
    (select jsonb_build_object(
        'source', 'provider_change', 'requested_at', app.rereview_requested_at,
        'week', null, 'players_28d', null, 'hash_changes', null,
        'days_since_review', null, 'weight', null
      )
       from public.arcade_app_events e
      where e.app_id = app.id and e.kind = 'provider_changed' and e.at = app.rereview_requested_at
      limit 1),
    jsonb_build_object(
      'source', 'staff', 'requested_at', app.rereview_requested_at,
      'week', null, 'players_28d', null, 'hash_changes', null,
      'days_since_review', null, 'weight', null
    )
  ) end
$$;

/**
 * The weekly re-review draw, run by the Arcade worker (uloggd_backend only),
 * at most once per ISO week across every replica: a try-lock first, so a
 * second replica answers null at once instead of waiting, then the week's
 * ledger row, inserted before anything is scheduled, so a second run of the
 * week finds it and answers null too. Every game at the 77-day floor is
 * scheduled, and up to `rereview_sample_size` more are drawn by weight. It
 * schedules covertly, as a re-review asked for by hand is (arcade.md 10.3):
 * `rereview_requested_at` and a staff-only `rereview_scheduled` line with no
 * actor and the draw's factors. No notification, no email, no audit line
 * (moderation_actions needs a moderator), no `updated_at` or `next_check_at`
 * moved, no report resolved. One pass over the candidates, well within the
 * worker's statement timeout. Answers {week, sample_size, eligible,
 * quarterly, sampled}, or null when it did not run.
 */
CREATE OR REPLACE FUNCTION private.sample_arcade_rereviews()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  this_week date;
  wanted_size integer;
  eligible_count integer;
  scheduled jsonb;
  quarterly_count integer;
  sampled_count integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('arcade_rereview_sample', 0)) then
    return null;
  end if;
  this_week := date_trunc('week', now() at time zone 'UTC')::date;
  select s.rereview_sample_size into wanted_size from private.arcade_settings s where s.id;
  wanted_size := coalesce(wanted_size, 3);
  insert into private.arcade_rereview_weeks (week_start, sample_size)
  values (this_week, wanted_size)
  on conflict (week_start) do nothing;
  if not found then
    return null;
  end if;

  select count(*)::integer into eligible_count
    from public.arcade_apps a
   where a.status = 'listed' and private.arcade_rereview_eligible(a);

  -- Scheduled only if the game is still as the draw saw it: listed, the same
  -- live release, nothing waiting.
  with picks as (
    select d.* from private.arcade_rereview_draw(wanted_size) d
  ), updated as (
    update public.arcade_apps a
       set rereview_requested_at = now()
      from picks p
     where a.id = p.app_id
       and a.live_release_id = p.live_release_id
       and a.status = 'listed'
       and a.rereview_requested_at is null
    returning p.*
  ), events as (
    insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
    select u.app_id, 'rereview_scheduled', null, u.live_release_id, jsonb_build_object(
        'source', u.source, 'week', this_week, 'weight', u.weight,
        'players_28d', u.players_28d, 'hash_changes', u.hash_changes,
        'days_since_review', u.days_since_review, 'last_reviewed_at', u.last_reviewed_at
      )
      from updated u
    returning 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
             'app_id', u.app_id, 'release_id', u.live_release_id, 'source', u.source,
             'weight', u.weight, 'players_28d', u.players_28d, 'hash_changes', u.hash_changes,
             'days_since_review', u.days_since_review, 'last_reviewed_at', u.last_reviewed_at
           ) order by u.source, u.app_id), '[]'::jsonb),
         (count(*) filter (where u.source = 'quarterly'))::integer,
         (count(*) filter (where u.source = 'sample'))::integer
    into scheduled, quarterly_count, sampled_count
    from updated u;

  update private.arcade_rereview_weeks w
     set eligible = eligible_count, quarterly = quarterly_count,
         sampled = sampled_count, picks = scheduled
   where w.week_start = this_week;

  return jsonb_build_object(
    'week', this_week, 'sample_size', wanted_size, 'eligible', eligible_count,
    'quarterly', quarterly_count, 'sampled', sampled_count
  );
end;
$$;

/**
 * The coverage strip (staff): how many eligible games a person reviewed
 * within the quarter (90 days), how many of those are coming due (77 to 90
 * days, the floor at which the weekly run schedules them), how many are
 * overdue (over 90 days, or never), and how many wait for a re-review now;
 * the 20 coming due or overdue with the oldest review first, and the eight
 * newest weekly runs. Any MODERATOR or ADMIN.
 */
CREATE OR REPLACE FUNCTION public.arcade_rereview_coverage()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
begin
  perform private.arcade_staff_caller(false);
  return (
    with eligible as (
      select a.id, a.slug, a.rereview_requested_at, private.arcade_last_review(a) as last_reviewed_at
        from public.arcade_apps a
       where a.status = 'listed' and private.arcade_rereview_eligible(a)
    )
    select jsonb_build_object(
      'quarter_days', 90,
      'floor_days', 77,
      'sample_size', (select s.rereview_sample_size from private.arcade_settings s where s.id),
      'eligible', count(*),
      'covered', count(*) filter (where e.last_reviewed_at >= now() - interval '90 days'),
      'coming_due', count(*) filter (
        where e.last_reviewed_at >= now() - interval '90 days'
          and e.last_reviewed_at <= now() - interval '77 days'),
      'overdue', count(*) filter (
        where e.last_reviewed_at is null or e.last_reviewed_at < now() - interval '90 days'),
      'waiting', count(*) filter (where e.rereview_requested_at is not null),
      'apps', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'app_id', x.id, 'slug', x.slug, 'name', coalesce(x.name, x.slug),
            'icon_url', private.arcade_media_key(x.listing_id, 'icon', 0),
            'last_reviewed_at', x.last_reviewed_at,
            'days_since_review', case when x.last_reviewed_at is not null
              then floor(extract(epoch from now() - x.last_reviewed_at) / 86400)::integer end,
            'waiting_since', x.rereview_requested_at
          ) order by x.last_reviewed_at nulls first, x.id), '[]'::jsonb)
          from (
            select d.id, d.slug, d.rereview_requested_at, d.last_reviewed_at,
                   shown.id as listing_id, shown.name
              from eligible d
              left join lateral private.arcade_display_listing(d.id) shown on true
             where d.last_reviewed_at is null or d.last_reviewed_at <= now() - interval '77 days'
             order by d.last_reviewed_at nulls first, d.id
             limit 20
          ) x
      ),
      'weeks', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'week', w.week_start, 'ran_at', w.ran_at, 'sample_size', w.sample_size,
            'eligible', w.eligible, 'quarterly', w.quarterly, 'sampled', w.sampled
          ) order by w.week_start desc), '[]'::jsonb)
          from (
            select x.* from private.arcade_rereview_weeks x order by x.week_start desc limit 8
          ) w
      )
    )
    from eligible e
  );
end;
$$;

-- The staff side, replaced with the same signatures and result types: the
-- different-reviewer rule in the claim and the decision, and the new keys
-- of the queue, the item and the published game. Each answers what it
-- answered before for everything else.

/**
 * 0128's claim_arcade_review, with one rule more: the approver of a game's
 * live release is refused its re-review (`same_reviewer`) while another
 * eligible named reviewer exists, after the passkey and before somebody
 * else's claim.
 *
 * Claims a review item for two hours: a release or a listing revision
 * waiting for review, or a game's re-review (by app id; it needs a live
 * release, and is open to any game, scheduled or not). A named reviewer
 * only, never on their own game, on a passkey session. The claim is a row
 * of `arcade_reviews` with a fresh persona for anything playable: a new
 * pairwise subject and a generated nickname, which every review launch
 * under the claim plays as (0127). Claiming again what one already holds
 * extends it, persona and played seconds kept; somebody else's open claim
 * is `review_claimed`. Answers {claimed_until, persona, played_seconds}.
 */
CREATE OR REPLACE FUNCTION public.claim_arcade_review(item_kind text, target uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(true);
  app_id uuid;
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  the_listing public.arcade_listings;
  held public.arcade_reviews;
  claim_end timestamptz := now() + interval '2 hours';
begin
  if item_kind is null or item_kind not in ('release', 'listing', 'rereview') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'item_kind';
  end if;
  if item_kind = 'release' then
    select r.app_id into app_id from public.arcade_releases r where r.id = target;
    if not found then
      raise exception 'release_not_found' using errcode = 'P0002';
    end if;
  elsif item_kind = 'listing' then
    select l.app_id into app_id from public.arcade_listings l where l.id = target;
    if not found then
      raise exception 'listing_not_found' using errcode = 'P0002';
    end if;
  else
    app_id := target;
  end if;

  the_app := private.arcade_lock_app(app_id);
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  perform private.arcade_require_passkey();

  if item_kind = 'release' then
    select r.* into the_release from public.arcade_releases r where r.id = target for update;
    if the_release.status not in ('submitted', 'in_review') then
      raise exception 'release_locked' using errcode = '55006';
    end if;
  elsif item_kind = 'listing' then
    select l.* into the_listing from public.arcade_listings l where l.id = target for update;
    if the_listing.status not in ('submitted', 'in_review') then
      raise exception 'listing_locked' using errcode = '55006';
    end if;
  else
    select r.* into the_release from public.arcade_releases r where r.id = the_app.live_release_id;
    if not found then
      raise exception 'release_not_found' using errcode = 'P0002';
    end if;
    -- Whoever approved the live release does not re-review it while another
    -- named reviewer could: a second pair of eyes is the point. On a team of
    -- one the approver may, and the decision records it (same_reviewer). A
    -- claim they already hold is kept, so a colleague named meanwhile does
    -- not take away a re-review under way.
    if private.arcade_release_approver(the_release.id) = caller
       and (private.arcade_active_claim('rereview', target)).reviewer_id is distinct from caller
       and private.arcade_other_reviewer(the_app, caller) then
      raise exception 'same_reviewer' using errcode = '42501';
    end if;
  end if;

  held := private.arcade_active_claim(item_kind, target);
  if held.id is not null and held.reviewer_id is distinct from caller then
    raise exception 'review_claimed' using errcode = '55006';
  end if;
  if held.id is not null then
    update public.arcade_reviews v set claimed_until = claim_end where v.id = held.id
    returning v.* into held;
  else
    insert into public.arcade_reviews (
      kind, app_id, release_id, listing_id, reviewer_id,
      persona_subject, persona_nickname, claimed_at, claimed_until
    )
    values (
      item_kind, the_app.id, the_release.id, the_listing.id, caller,
      case when item_kind <> 'listing' then gen_random_uuid() end,
      -- Generated in pt-BR whatever the reviewer's own language: a persona
      -- should read like any player, and say nothing about who is behind it.
      case when item_kind <> 'listing' then private.arcade_suggested_nickname('pt-BR') end,
      now(), claim_end
    )
    returning * into held;
  end if;

  if item_kind = 'release' then
    update public.arcade_releases r
       set status = 'in_review', review_claimed_by = caller,
           review_claimed_until = claim_end, updated_at = now()
     where r.id = the_release.id;
  elsif item_kind = 'listing' and the_listing.status = 'submitted' then
    update public.arcade_listings l set status = 'in_review', updated_at = now()
     where l.id = the_listing.id;
  end if;

  return jsonb_build_object(
    'claimed_until', held.claimed_until,
    'persona', case when held.persona_subject is not null
      then jsonb_build_object('subject', held.persona_subject, 'nickname', held.persona_nickname) end,
    'played_seconds', private.arcade_played_seconds(held)
  );
end;
$$;

/**
 * 0128's decide_arcade_rereview, whose event and audit line now say
 * whether the decider approved the release themselves (`same_reviewer`).
 *
 * Decides a re-review of a game's live release under the caller's claim
 * (made while that release was live). `passed` needs a passkey session,
 * every checklist line, 180 seconds of persona play under the claim, and
 * the live release's newest completed check passing and less than a day
 * old, which must be a `staff` (Verificar agora) or `approval` check the
 * caller ran since the claim began: the review row names that check as the
 * one it certifies, and a check the developer or the schedule ran is never
 * what a reviewer vouches for. A pass that answers a provider change (the
 * game hidden for one, or a certified check that saw one, both already on
 * the developer's timeline) makes that check's fingerprint and hash the
 * release's, and a game hidden for it is listed again (`relisted`, and told
 * when it is playable). `suspended` needs a canned reason and suspends the
 * game, as moderate_arcade_app does, the note to the developer as its
 * reason. A re-review scheduled by hand is never announced to the
 * developer, so a pass that changes nothing tells them nothing and moves
 * nothing they read.
 */
CREATE OR REPLACE FUNCTION public.decide_arcade_rereview(
  target_app uuid,
  decision text,
  reasons text[],
  note_to_developer text,
  staff_note text,
  checklist jsonb
)
RETURNS public.arcade_reviews LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(true);
  wanted text := decide_arcade_rereview.decision;
  the_app public.arcade_apps;
  live public.arcade_releases;
  claim public.arcade_reviews;
  newest public.arcade_url_checks;
  clean_reasons text[];
  clean_checklist jsonb;
  developer_note text;
  internal_note text;
  relisted boolean := false;
  approved_it boolean;
  decided public.arcade_reviews;
begin
  if wanted is null or wanted not in ('passed', 'suspended') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'decision';
  end if;
  the_app := private.arcade_lock_app(target_app);
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  if wanted = 'passed' then
    perform private.arcade_require_passkey();
  end if;
  select r.* into live from public.arcade_releases r where r.id = the_app.live_release_id for update;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  claim := private.arcade_held_claim('rereview', the_app.id, caller);
  if claim.release_id is distinct from live.id then
    -- The live release changed since the claim: what was played is not
    -- what is live.
    raise exception 'claim_required' using errcode = '42501';
  end if;
  -- Whether the decider approved the release they re-reviewed: allowed on a
  -- team of one (claim_arcade_review), and recorded so it can be found.
  approved_it := coalesce(private.arcade_release_approver(live.id) = caller, false);
  clean_reasons := private.arcade_clean_reasons(decide_arcade_rereview.reasons, wanted = 'suspended');
  clean_checklist := private.arcade_clean_checklist(decide_arcade_rereview.checklist, wanted = 'passed');
  developer_note := private.arcade_clean_note(decide_arcade_rereview.note_to_developer, 'note_to_developer', 2000);
  internal_note := private.arcade_clean_note(decide_arcade_rereview.staff_note, 'staff_note', 2000);

  if wanted = 'passed' then
    if private.arcade_played_seconds(claim) < 180 then
      raise exception 'play_time_required' using errcode = '42501';
    end if;
    select c.* into newest from public.arcade_url_checks c
     where c.release_id = live.id and c.completed_at is not null
     order by c.completed_at desc limit 1;
    if not found then
      raise exception 'check_required' using errcode = '55006';
    end if;
    if not newest.passed then
      raise exception 'check_failed' using errcode = '55006';
    end if;
    if newest.completed_at < now() - interval '24 hours' then
      raise exception 'check_stale' using errcode = '55006';
    end if;
    if newest.kind not in ('staff', 'approval')
       or newest.requested_by is distinct from caller
       or newest.completed_at < claim.claimed_at then
      raise exception 'check_required' using errcode = '55006';
    end if;
    relisted := the_app.status = 'hidden' and the_app.hidden_reason = 'provider_change';
    -- The developer reads the release's approved check, hash, fingerprint
    -- and updated_at (and "changed since approval" from the hash): a quiet
    -- pass leaves them as they were, or they would say a reviewer came. A
    -- pass on a provider change, which the developer was shown, moves them,
    -- so the next re-check compares with the network the reviewer saw.
    if relisted or private.arcade_provider_changed(newest, live.approved_fingerprint) then
      update public.arcade_releases r
         set approved_check_id = newest.id,
             approved_entry_sha256 = newest.entry_sha256,
             approved_fingerprint = private.arcade_fingerprint(newest),
             updated_at = now()
       where r.id = live.id;
    end if;
    -- A quiet pass leaves the app's updated_at alone too, as the scheduling
    -- did.
    update public.arcade_apps a
       set rereview_requested_at = null,
           status = case when relisted then 'listed' else a.status end,
           hidden_reason = case when relisted then null else a.hidden_reason end,
           first_failure_at = case when relisted then null else a.first_failure_at end,
           updated_at = case when relisted then now() else a.updated_at end
     where a.id = the_app.id
    returning a.* into the_app;
  else
    update public.arcade_apps a
       set status = 'suspended', hidden_reason = null, rereview_requested_at = null, updated_at = now()
     where a.id = the_app.id
    returning a.* into the_app;
  end if;

  update public.arcade_reviews v
     set decision = wanted, reasons = case when wanted = 'suspended' then clean_reasons else '{}'::text[] end,
         note_to_developer = developer_note, staff_note = internal_note,
         checklist = clean_checklist, check_id = newest.id, decided_at = now()
   where v.id = claim.id
  returning v.* into decided;

  if wanted = 'passed' then
    insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
    values (the_app.id, 'rereview_passed', caller, live.id,
            jsonb_build_object('review_id', decided.id, 'check_id', newest.id, 'relisted', relisted,
              'same_reviewer', approved_it));
    perform private.arcade_audit('ARCADE_REREVIEW_PASSED', the_app, null,
      jsonb_build_object('release_id', live.id, 'review_id', decided.id, 'check_id', newest.id,
        'relisted', relisted, 'same_reviewer', approved_it));
    if relisted then
      -- What the developer's timeline shows of it (rereview_passed is
      -- staff's): the game was hidden, and now it is listed again.
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'relisted', live.id, jsonb_build_object('check_id', newest.id));
      perform private.arcade_notify_restored(the_app);
    end if;
  else
    -- `reason` is what the owner view's notice says: the note written for
    -- the developer, as moderate_arcade_app's reason is.
    insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
    values (the_app.id, 'suspended', caller, live.id,
            jsonb_build_object('review_id', decided.id, 'rereview', true, 'reasons', to_jsonb(decided.reasons),
              'reason', developer_note, 'same_reviewer', approved_it));
    perform private.arcade_audit('ARCADE_APP_SUSPENDED', the_app, array_to_string(decided.reasons, ', '),
      jsonb_build_object('release_id', live.id, 'review_id', decided.id, 'rereview', true,
        'reasons', to_jsonb(decided.reasons), 'same_reviewer', approved_it));
    perform private.arcade_notify(the_app.id, 'arcade_app_suspended');
  end if;
  return decided;
end;
$$;

-- One queue row (ArcadeQueueItem): 0128's, with `rereview_source` and
-- `approved_by_me`.
CREATE OR REPLACE FUNCTION private.arcade_queue_item(
  queue_item_kind text,
  queue_item uuid,
  queue_app uuid,
  queued_at timestamptz,
  holder uuid,
  held_until timestamptz,
  viewer uuid
)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'item_kind', queue_item_kind,
    'id', queue_item,
    'app_id', a.id,
    'slug', a.slug,
    'name', coalesce(shown.name, a.slug),
    'icon_url', private.arcade_media_key(shown.id, 'icon', 0),
    'number', case when queue_item_kind = 'listing' then shown.number else r.number end,
    'entry_url', r.entry_url,
    'submitted_at', queued_at,
    'claimed_until', held_until,
    'claimed_by_me', coalesce(holder = viewer, false),
    'last_check', (
      select jsonb_build_object('passed', c.passed, 'checked_at', c.completed_at)
        from public.arcade_url_checks c
       where c.release_id = r.id and c.completed_at is not null
       order by c.completed_at desc
       limit 1
    ),
    -- Why a re-review waits (sample, quarterly, staff, provider_change), and
    -- whether the viewer approved the live release, which the
    -- different-reviewer rule reads.
    'rereview_source', case when queue_item_kind = 'rereview'
      then private.arcade_rereview_source(a) ->> 'source' end,
    'approved_by_me', case when queue_item_kind = 'rereview'
      then coalesce(private.arcade_release_approver(a.live_release_id) = viewer, false)
      else false end
  )
  from public.arcade_apps a
  left join lateral (
    select l.* from public.arcade_listings l
     where case when queue_item_kind = 'listing' then l.id = queue_item else l.app_id = a.id end
     order by (l.id = a.approved_listing_id) desc nulls last, l.number desc
     limit 1
  ) shown on true
  left join public.arcade_releases r
    on r.id = case queue_item_kind
      when 'release' then queue_item
      when 'rereview' then a.live_release_id
    end
  where a.id = queue_app
$$;

/**
 * One review item in full (ArcadeReviewItem), or null when there is no
 * such release, listing or app: `release` by release id (any status, the
 * live one included), `listing` by listing id, `rereview` by app id (its live
 * release). The checks are the release's ten newest completed ones, newest
 * first; the detected origins come from the newest. A claim shows its
 * persona and played seconds; another reviewer's persona is never shown.
 * Staff only. Since 0129 a re-review also says why it waits and when the
 * live release was last reviewed (`rereview`), whether the viewer approved
 * that release (`approved_by_me`) and what the different-reviewer rule says
 * to them (`claim_rule`), and its claim whether the holder approved it
 * (`same_reviewer`); a release or listing item answers null, false, null.
 */
CREATE OR REPLACE FUNCTION public.arcade_review_item(item_kind text, target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  the_listing public.arcade_listings;
  previous public.arcade_listings;
  claim public.arcade_reviews;
  newest public.arcade_url_checks;
  approver uuid;
begin
  if item_kind is null or item_kind not in ('release', 'listing', 'rereview') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'item_kind';
  end if;
  if item_kind = 'release' then
    select r.* into the_release from public.arcade_releases r where r.id = target;
    if not found then
      return null;
    end if;
    select a.* into the_app from public.arcade_apps a where a.id = the_release.app_id;
    the_listing := private.arcade_display_listing(the_app.id);
    claim := private.arcade_active_claim('release', target);
  elsif item_kind = 'listing' then
    select l.* into the_listing from public.arcade_listings l where l.id = target;
    if not found then
      return null;
    end if;
    select a.* into the_app from public.arcade_apps a where a.id = the_listing.app_id;
    if the_app.approved_listing_id is distinct from the_listing.id then
      select l.* into previous from public.arcade_listings l where l.id = the_app.approved_listing_id;
    end if;
    claim := private.arcade_active_claim('listing', target);
  else
    select a.* into the_app from public.arcade_apps a where a.id = target;
    if not found then
      return null;
    end if;
    select r.* into the_release from public.arcade_releases r where r.id = the_app.live_release_id;
    the_listing := private.arcade_display_listing(the_app.id);
    claim := private.arcade_active_claim('rereview', target);
  end if;

  select c.* into newest
    from public.arcade_url_checks c
   where c.release_id = the_release.id and c.completed_at is not null
   order by c.completed_at desc
   limit 1;
  if item_kind = 'rereview' then
    approver := private.arcade_release_approver(the_release.id);
  end if;

  return jsonb_build_object(
    'item_kind', item_kind,
    'id', target,
    'app_id', the_app.id,
    'slug', the_app.slug,
    'status', the_app.status,
    'developer', jsonb_build_object(
      'profile_id', the_app.profile_id,
      'username', (select p.username from public.profiles p where p.id = the_app.profile_id)
    ),
    -- With what the newest check said of the data events URL (DNS and
    -- address rules only, no request sent), which the review covers (5.5).
    'release', case when the_release.id is null then null
      else private.arcade_release_json(the_release, the_app) || jsonb_build_object(
        'data_events_check', case when newest.id is null or jsonb_typeof(newest.data_events_check) is distinct from 'object'
          then null else jsonb_build_object(
            'checked', coalesce(private.arcade_json_bool(newest.data_events_check -> 'checked'), false),
            'ok', private.arcade_json_bool(newest.data_events_check -> 'ok'),
            'error', private.arcade_json_text(newest.data_events_check -> 'error', 300),
            'checked_at', newest.completed_at
          ) end
      ) end,
    'listing', private.arcade_listing_json(the_listing),
    'previous_listing', private.arcade_listing_json(previous),
    'checks', coalesce((
      select jsonb_agg(private.arcade_check_json(s.c, the_release.approved_entry_sha256)
               order by (s.c).completed_at desc)
        from (
          select c from public.arcade_url_checks c
           where c.release_id = the_release.id and c.completed_at is not null
           order by c.completed_at desc
           limit 10
        ) s
    ), '[]'::jsonb),
    'declared_origins', to_jsonb(private.arcade_third_party_origins(coalesce(the_release.third_parties, '[]'::jsonb))),
    'detected_origins', case when newest.id is null then '[]'::jsonb
      else private.arcade_detected_origins(newest, the_release.entry_origin) end,
    'claim', case when claim.id is null then null else jsonb_build_object(
      'claimed_until', claim.claimed_until,
      'mine', claim.reviewer_id is not distinct from caller,
      'persona', case when claim.reviewer_id is not distinct from caller and claim.persona_subject is not null
        then jsonb_build_object('subject', claim.persona_subject, 'nickname', claim.persona_nickname) end,
      'played_seconds', private.arcade_played_seconds(claim),
      'same_reviewer', coalesce(claim.reviewer_id = approver, false)
    ) end,
    'timeline', private.arcade_timeline(the_app.id, 50),
    -- A re-review: why it waits (with the draw's factors when the weekly run
    -- scheduled it) and when a person last vouched for the live release.
    'rereview', case when item_kind = 'rereview' then
      coalesce(private.arcade_rereview_source(the_app), jsonb_build_object(
        'source', null, 'requested_at', null, 'week', null, 'players_28d', null,
        'hash_changes', null, 'days_since_review', null, 'weight', null
      )) || jsonb_build_object('last_reviewed_at', private.arcade_last_review(the_app))
    end,
    'approved_by_me', coalesce(approver = caller, false),
    -- What the different-reviewer rule says to the viewer: they approved the
    -- live release, and somebody else could take it (`same_reviewer`, the
    -- claim is refused) or nobody else could (`same_reviewer_exception`, the
    -- claim goes through and the decision records it).
    'claim_rule', case when approver = caller then
      case when private.arcade_other_reviewer(the_app, caller)
        then 'same_reviewer' else 'same_reviewer_exception' end
    end
  );
end;
$$;

-- One published game (ArcadePublishedItem): 0128's, with `last_reviewed_at`
-- and `rereview`.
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
    ) end
  )
$$;

/**
 * Changes the Arcade settings (`require_staff_passkey`, `min_player_age`
 * 12 to 18, and since 0129 `rereview_sample_size` 0 to 10, how many games
 * the weekly run draws beside those at the floor), ADMIN only on a passkey
 * session. Answers the settings as they now are, in one audit line. The
 * terms and consent versions are not settings: each names a
 * text a build ships, and the routes accept only the build's own, so a
 * version changes with its text (the constant, the text and a migration
 * that sets it, in one release), never from the console.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_settings(changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  bad text;
begin
  perform private.arcade_require_admin(caller);
  perform private.arcade_require_passkey();
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'changes';
  end if;
  bad := (
    select k.key from jsonb_object_keys(changes) as k(key)
     where k.key not in ('require_staff_passkey', 'min_player_age', 'rereview_sample_size')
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
  end);
  if bad is not null then
    raise exception 'fields_invalid' using errcode = '22023', detail = bad;
  end if;
  update private.arcade_settings s
     set require_staff_passkey = coalesce(private.arcade_json_bool(changes -> 'require_staff_passkey'), s.require_staff_passkey),
         min_player_age = coalesce(private.arcade_json_int(changes -> 'min_player_age')::smallint, s.min_player_age),
         rereview_sample_size = coalesce(
           private.arcade_json_int(changes -> 'rereview_sample_size')::smallint, s.rereview_sample_size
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
-- 3. What changed between two checks (staff).
-- ---------------------------------------------------------------------------

-- One side of a check diff: the check as UrlCheck (its raw kind, which staff
-- read), with what the comparison needs beside it: the URL and origin it
-- fetched, the framing headers, what it said of the data events URL, the
-- third parties its own release declares, whether it is that release's
-- approved check, and which anchor it is in this diff.
CREATE OR REPLACE FUNCTION private.arcade_check_side(c public.arcade_url_checks, anchor text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when c.id is null then null else
    private.arcade_check_json(c, r.approved_entry_sha256) || jsonb_build_object(
      'anchor', anchor,
      'release_id', c.release_id,
      'release_number', r.number,
      'url', c.url,
      'origin', c.origin,
      'x_frame_options', c.x_frame_options,
      'frame_ancestors', c.frame_ancestors,
      'data_events', case when jsonb_typeof(c.data_events_check) = 'object' then jsonb_build_object(
          'checked', coalesce(private.arcade_json_bool(c.data_events_check -> 'checked'), false),
          'ok', private.arcade_json_bool(c.data_events_check -> 'ok'),
          'error', private.arcade_json_text(c.data_events_check -> 'error', 300)
        ) end,
      'declared_origins', to_jsonb(private.arcade_third_party_origins(r.third_parties)),
      'is_approval', c.id is not distinct from r.approved_check_id
    )
  end
  from public.arcade_releases r
  where r.id = c.release_id
$$;

/**
 * Two completed checks of a game side by side, for "O que mudou" in the
 * review item and the published game: `head`, by default the release's
 * newest check, and `base`, by default the first of these that applies: the
 * release's approved check (kept past the 180 days while the release is
 * live or was the one before, see prune_arcade); for a release not yet
 * approved, the live release's approved check when both are on one origin;
 * the check its submission named (the newest passing `submit` check up to
 * the submission); the check before `head`. Staff may name either side, as
 * any completed check of the same game. `history` lists what can be picked:
 * the release's 30 newest checks and the anchors, newest first. Any
 * MODERATOR or ADMIN, with no claim and no passkey: it reads, and writes and
 * audits nothing. The diff itself is computed by the console. Null for an
 * unknown release.
 */
CREATE OR REPLACE FUNCTION public.arcade_check_diff(target_release uuid, base_check uuid, head_check uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_release public.arcade_releases;
  the_app public.arcade_apps;
  live public.arcade_releases;
  base public.arcade_url_checks;
  head public.arcade_url_checks;
  latest_id uuid;
  submission_id uuid;
  live_approved_id uuid;
begin
  perform private.arcade_staff_caller(false);
  select r.* into the_release from public.arcade_releases r where r.id = target_release;
  if not found then
    return null;
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = the_release.app_id;
  select r.* into live from public.arcade_releases r where r.id = the_app.live_release_id;

  if base_check is not null then
    select c.* into base from public.arcade_url_checks c
     where c.id = base_check and c.app_id = the_release.app_id and c.completed_at is not null;
    if not found then
      raise exception 'check_not_found' using errcode = 'P0002';
    end if;
  end if;
  if head_check is not null then
    select c.* into head from public.arcade_url_checks c
     where c.id = head_check and c.app_id = the_release.app_id and c.completed_at is not null;
    if not found then
      raise exception 'check_not_found' using errcode = 'P0002';
    end if;
  end if;
  if base_check = head_check then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'base_check';
  end if;

  -- The anchors: the newest check, the one the submission named, and the
  -- live release's approved check when the live release is another.
  select c.id into latest_id from public.arcade_url_checks c
   where c.release_id = the_release.id and c.completed_at is not null
   order by c.completed_at desc, c.id desc
   limit 1;
  select c.id into submission_id from public.arcade_url_checks c
   where c.release_id = the_release.id and c.kind = 'submit' and c.passed
     and c.completed_at <= the_release.submitted_at
   order by c.completed_at desc, c.id desc
   limit 1;
  if live.id is distinct from the_release.id then
    live_approved_id := live.approved_check_id;
  end if;

  if head_check is null then
    select c.* into head from public.arcade_url_checks c where c.id = latest_id;
  end if;
  if base_check is null then
    if the_release.approved_check_id is not null
       and the_release.approved_check_id is distinct from head.id then
      select c.* into base from public.arcade_url_checks c where c.id = the_release.approved_check_id;
    elsif the_release.approved_at is null and live_approved_id is not null
          and live.entry_origin = the_release.entry_origin then
      select c.* into base from public.arcade_url_checks c where c.id = live_approved_id;
    elsif submission_id is not null and submission_id is distinct from head.id then
      select c.* into base from public.arcade_url_checks c where c.id = submission_id;
    elsif head.id is not null then
      select c.* into base from public.arcade_url_checks c
       where c.release_id = the_release.id and c.completed_at is not null
         and (c.completed_at, c.id) < (head.completed_at, head.id)
       order by c.completed_at desc, c.id desc
       limit 1;
    end if;
  end if;

  return jsonb_build_object(
    'release', jsonb_build_object(
      'id', the_release.id, 'app_id', the_release.app_id, 'number', the_release.number,
      'status', the_release.status, 'entry_origin', the_release.entry_origin,
      'approved_at', the_release.approved_at, 'approved_check_id', the_release.approved_check_id,
      'live', the_release.id is not distinct from the_app.live_release_id
    ),
    'approval', case when the_release.approved_at is not null then jsonb_build_object(
      'approved_at', the_release.approved_at,
      'check_kept', the_release.approved_check_id is not null,
      'entry_sha256', the_release.approved_entry_sha256,
      'fingerprint', the_release.approved_fingerprint
    ) end,
    'base', private.arcade_check_side(base, case
      when base.id = the_release.approved_check_id then 'approved'
      when base.id = live_approved_id then 'live_approved'
      when base.id = submission_id then 'submitted'
      when base.id = latest_id then 'latest'
    end),
    'head', private.arcade_check_side(head, case
      when head.id = the_release.approved_check_id then 'approved'
      when head.id = live_approved_id then 'live_approved'
      when head.id = submission_id then 'submitted'
      when head.id = latest_id then 'latest'
    end),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', h.id, 'kind', h.kind, 'checked_at', h.completed_at, 'passed', h.passed,
          'release_id', h.release_id, 'release_number', hr.number,
          'entry_sha256', h.entry_sha256, 'provider', h.provider,
          'anchor', case
            when h.id = the_release.approved_check_id then 'approved'
            when h.id = live_approved_id then 'live_approved'
            when h.id = submission_id then 'submitted'
            when h.id = latest_id then 'latest'
          end
        ) order by h.completed_at desc, h.id desc)
        from (
          select newest.id from (
            select c.id from public.arcade_url_checks c
             where c.release_id = the_release.id and c.completed_at is not null
             order by c.completed_at desc, c.id desc
             limit 30
          ) newest
          union
          select the_release.approved_check_id where the_release.approved_check_id is not null
          union
          select live_approved_id where the_release.approved_at is null and live_approved_id is not null
        ) picked
        join public.arcade_url_checks h on h.id = picked.id and h.completed_at is not null
        join public.arcade_releases hr on hr.id = h.release_id
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The owner: what the portal lists, and data events held for a URL.
-- ---------------------------------------------------------------------------

-- An app's data events as its owner counts them. `pending`, `failed` and
-- `oldest_pending_at` keep the meaning 0127 published in v1: every event
-- neither delivered nor failed, and the oldest of them. `held` is how many
-- of those pending wait for an events URL: while no live or approved
-- release names one (the owner's own test and development plays grant
-- too), an event is not leased, so it is not being delivered or failing,
-- and it goes out once a URL exists. What is being delivered or retried is
-- `pending - held`.
CREATE OR REPLACE FUNCTION private.arcade_data_event_counts(target_app uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with deliverable as (
    select private.arcade_events_url(target_app) is not null as has_url
  )
  select jsonb_build_object(
    'pending', count(e.id) filter (where e.delivered_at is null and e.failed_at is null),
    'failed', count(e.id) filter (where e.failed_at is not null),
    'oldest_pending_at', min(e.created_at) filter (where e.delivered_at is null and e.failed_at is null),
    'held', count(e.id) filter (where e.delivered_at is null and e.failed_at is null and not d.has_url)
  )
  from deliverable d
  left join private.arcade_data_events e on e.app_id = target_app
$$;

/**
 * One row of the developer portal's apps list: where the app's game stands
 * on Arcade and what waits on its developer, for the owner alone. The id is
 * the developer app's, which is also the Arcade app's. Null, never a
 * refusal, for anyone else (staff included), for a request with no account
 * and for an app without Arcade, since the list asks once per app and one
 * answer must not fail the page. No second factor needed: it reads only what
 * the owner view shows, and less of it. Never a re-check or re-review time,
 * a check's kind, a reviewer, a staff note or why a notice was given. Its
 * data events count as the owner view's do: `pending` includes the `held`
 * ones, so what is being delivered is the difference.
 */
CREATE OR REPLACE FUNCTION public.arcade_owner_summary(target_app uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps;
  live_number integer;
begin
  if caller is null then
    return null;
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = target_app;
  if not found or the_app.profile_id is distinct from caller then
    return null;
  end if;
  select r.number into live_number from public.arcade_releases r where r.id = the_app.live_release_id;
  return jsonb_build_object(
    'slug', the_app.slug,
    'status', the_app.status,
    'hidden_reason', the_app.hidden_reason,
    'notice', private.arcade_owner_notice(the_app) ->> 'kind',
    'live_release_number', live_number,
    'listing', jsonb_build_object(
      'approved', the_app.approved_listing_id is not null,
      'pending', (
        select l.status from public.arcade_listings l
         where l.app_id = the_app.id and l.status in ('submitted', 'in_review')
         order by l.number desc
         limit 1
      ),
      'draft', exists (
        select 1 from public.arcade_listings l where l.app_id = the_app.id and l.status = 'draft'
      ),
      'rejected', (private.arcade_rejected_listing(the_app)).id is not null
    ),
    'releases', (
      select jsonb_build_object(
        'draft', count(*) filter (where r.status = 'draft'),
        'pending', count(*) filter (where r.status in ('submitted', 'in_review')),
        'ready', count(*) filter (
          where r.status = 'approved' and (live_number is null or r.number > live_number)),
        'rejected_latest', coalesce((array_agg(r.status order by r.number desc))[1] = 'rejected', false)
      )
      from public.arcade_releases r
      where r.app_id = the_app.id
    ),
    'data_events', private.arcade_data_event_counts(the_app.id) - 'oldest_pending_at'
  );
exception when others then
  return null;
end;
$$;

-- The owner view (ArcadeOwnerView): 0127's, its data events counted by
-- arcade_data_event_counts, which adds `held` to what 0127 counted.
CREATE OR REPLACE FUNCTION private.arcade_owner_json(app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'id', app.id, 'slug', app.slug, 'status', app.status, 'hidden_reason', app.hidden_reason,
    'notice', private.arcade_owner_notice(app),
    'created_at', app.created_at, 'listed_at', app.listed_at, 'removed_at', app.removed_at,
    'live_release_id', app.live_release_id, 'previous_live_release_id', app.previous_live_release_id,
    'listing', jsonb_build_object(
      'approved', private.arcade_listing_json((
        select l from public.arcade_listings l where l.id = app.approved_listing_id
      )),
      'pending', private.arcade_listing_json((
        select l from public.arcade_listings l
         where l.app_id = app.id and l.status in ('submitted', 'in_review')
         order by l.number desc limit 1
      )),
      'draft', private.arcade_listing_json((
        select l from public.arcade_listings l where l.app_id = app.id and l.status = 'draft' limit 1
      )),
      'rejected', private.arcade_listing_json(private.arcade_rejected_listing(app))
    ),
    -- Each release's newest check with its kind as the developer is shown
    -- it: a re-check a report or staff asked for reads as a scheduled one.
    'releases', coalesce((
      select jsonb_agg(
          case when c.id is null then x.release
            else jsonb_set(x.release, '{last_check,kind}', to_jsonb(private.arcade_owner_check_kind(c))) end
          order by x.number desc)
        from (
          select r.number, private.arcade_release_json(r, app) as release
            from public.arcade_releases r where r.app_id = app.id
        ) as x
        left join public.arcade_url_checks c on c.id = (x.release #>> '{last_check,id}')::uuid
    ), '[]'::jsonb),
    -- Pending as 0127 counted it, held events included; `held` says how
    -- many of them wait for an events URL.
    'data_events', private.arcade_data_event_counts(app.id),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('kind', ev.kind, 'at', ev.at, 'release_id', ev.release_id) order by ev.at desc, ev.id desc)
        from (
          select x.kind, x.at, x.release_id, x.id from public.arcade_app_events x
           where x.app_id = app.id and not private.arcade_staff_only_event(x.kind)
           order by x.at desc, x.id desc limit 50
        ) as ev
    ), '[]'::jsonb)
  )
$$;

/**
 * Leases due data events for delivery, two minutes each. Only the oldest
 * open event of a player's subject in a game is ever leased: a later one
 * waits while an earlier one is out for delivery or waiting for its retry,
 * so the game's server hears a rename before the revoke that followed it,
 * whatever the replicas or the retries do (the token carries no time the
 * developer could sort by). Since 0129 an event of a game with no events URL
 * waits unleased (held) until a live or approved release names one, so the
 * owner's own test and development grants are never attempted or mailed as
 * failing; the first lease stamps `first_attempted_at`, from which its seven
 * days of retries run. An event already attempted before 0129 has no stamp:
 * it gets its creation time, so the week it was retrying in is not started
 * over.
 */
CREATE OR REPLACE FUNCTION private.claim_arcade_data_events(max_jobs integer)
RETURNS TABLE (event_id uuid, lease_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
begin
  return query
  with due as (
    select e.id from private.arcade_data_events e
     where e.delivered_at is null and e.failed_at is null
       and e.next_attempt_at <= clock_timestamp()
       and (e.lease_until is null or e.lease_until < clock_timestamp())
       and private.arcade_events_url(e.app_id) is not null
       and not exists (
         select 1 from private.arcade_data_events p
          where p.app_id = e.app_id and p.subject = e.subject
            and p.delivered_at is null and p.failed_at is null
            and (p.created_at, p.id) < (e.created_at, e.id)
       )
     order by e.next_attempt_at, e.created_at, e.id
     limit greatest(1, least(coalesce(max_jobs, 10), 100))
     for update skip locked
  )
  update private.arcade_data_events e
     set lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes',
         first_attempted_at = coalesce(
           e.first_attempted_at,
           case when e.attempts > 0 then e.created_at else now() end
         )
    from due
   where e.id = due.id
  returning e.id, e.lease_token;
end;
$$;

/**
 * Settles a leased event: delivered, or retried after 1 min, 5 min, 30 min,
 * 2 h and 6 h, then every 12 h until 7 days have passed since its first
 * attempt (0129: not since it was written, so an event held while its game
 * had no events URL gets its whole week once one exists), then failed. Says
 * whether the owner should be emailed now: a failed attempt, retried or
 * final, when the app's owner has not been emailed about failing events in
 * the last day (5.5: at most one email a day while failures go on, from the
 * first one on, not only once an event gives up).
 */
CREATE OR REPLACE FUNCTION private.complete_arcade_data_event(
  target_event uuid,
  lease_token uuid,
  delivered boolean,
  error_code text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  ev private.arcade_data_events;
  delay interval;
  state text;
  first_today boolean := false;
begin
  select e.* into ev from private.arcade_data_events e where e.id = target_event for update;
  if not found
     or ev.lease_token is distinct from complete_arcade_data_event.lease_token
     or ev.lease_until is null or ev.lease_until < now()
     or ev.delivered_at is not null or ev.failed_at is not null then
    raise exception 'lease_lost' using errcode = '55006';
  end if;
  if delivered then
    update private.arcade_data_events e
       set delivered_at = now(), lease_token = null, lease_until = null, last_error = null
     where e.id = ev.id;
    state := 'delivered';
  else
    delay := case ev.attempts + 1
      when 1 then interval '1 minute' when 2 then interval '5 minutes'
      when 3 then interval '30 minutes' when 4 then interval '2 hours'
      when 5 then interval '6 hours' else interval '12 hours'
    end;
    -- One failure email per app per day: decide it with the app's events
    -- settled one at a time, and stamp it on the app.
    perform pg_advisory_xact_lock(hashtextextended('arcade_data_events:' || ev.app_id::text, 0));
    -- An event leased before 0129 has no first attempt recorded: its week
    -- runs from when it was written, as it did.
    if now() + delay > coalesce(ev.first_attempted_at, ev.created_at) + interval '7 days' then
      state := 'failed';
    else
      state := 'retry';
    end if;
    update public.arcade_apps a
       set data_events_mailed_at = now()
     where a.id = ev.app_id
       and (a.data_events_mailed_at is null or a.data_events_mailed_at <= now() - interval '1 day');
    first_today := found;
    update private.arcade_data_events e
       set attempts = e.attempts + 1,
           next_attempt_at = case when state = 'retry' then now() + delay else e.next_attempt_at end,
           failed_at = case when state = 'failed' then now() end,
           lease_token = null, lease_until = null,
           last_error = left(error_code, 200)
     where e.id = ev.id;
  end if;
  return jsonb_build_object('state', state, 'app_id', ev.app_id, 'first_failure_today', first_today);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Last: the columns and the table on busy tables.
--
-- Everything above only created functions and one new table without
-- foreign keys. From here to the commit this file holds the locks below,
-- taken as late as possible and followed only by the functions that cannot
-- be created before them (they take the new table's row type, or read a new
-- column in a body PostgreSQL checks when it is created).
--
-- The order is the one the requests that run meanwhile take these tables
-- in (the header says which), so none of them can hold one of them while
-- waiting for another this file already holds. The host denylist, which
-- the heartbeat and identity read right after the play, is not touched.
-- ---------------------------------------------------------------------------

-- `profiles` first, as 0128 does: an account deletion holds it and then
-- reaches the plays, the data events, the apps and the releases below
-- through their foreign keys and the grants trigger, so this file waits for
-- a deletion before it holds any of them, never in a circle.
LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

-- The settings before the plays: a launch and a consent read them first.
-- How many games the weekly re-review run draws beside those at the floor.
ALTER TABLE private.arcade_settings
  ADD COLUMN IF NOT EXISTS rereview_sample_size smallint NOT NULL DEFAULT 3
    CONSTRAINT arcade_settings_rereview_sample_size CHECK (rereview_sample_size BETWEEN 0 AND 10);

-- A play opened on a development URL: always the owner's, always a test.
-- Every row written before this file has via_override false, so the check
-- is added NOT VALID (no scan under the table's lock) and holds every row
-- written from the commit on.
ALTER TABLE public.arcade_plays
  ADD COLUMN IF NOT EXISTS via_override boolean NOT NULL DEFAULT false;
DO $override_owner$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'arcade_plays_override_owner' AND conrelid = 'public.arcade_plays'::regclass
  ) THEN
    ALTER TABLE public.arcade_plays ADD CONSTRAINT arcade_plays_override_owner
      CHECK (NOT via_override OR (role = 'owner' AND mode = 'test')) NOT VALID;
  END IF;
END
$override_owner$;

-- The data events after the plays: a consent reads the play and then
-- writes one, and the prune deletes plays before events.
-- When delivery of a data event was first attempted: its seven days of
-- retries run from here (complete_arcade_data_event). Null until the first
-- lease; an event attempted before this file gets its creation time at its
-- next lease, so its week runs from when it was written, as it did.
ALTER TABLE private.arcade_data_events
  ADD COLUMN IF NOT EXISTS first_attempted_at timestamptz;

-- The prune keeps a live game's approved check past 180 days, and the
-- foreign key from a release to its approved check is checked when a check
-- is deleted: both look releases up by it.
CREATE INDEX IF NOT EXISTS arcade_releases_approved_check_idx
  ON public.arcade_releases (approved_check_id)
  WHERE approved_check_id IS NOT NULL;

-- A game's development URL (owner override): one per app, set by its owner
-- for 24 hours, on an origin the release grammar would refuse (loopback on
-- any port, or a public https host on any port). It borrows what the game
-- may ask for (capabilities, scopes, orientation, platforms) from a base
-- release of the app that is a draft, submitted, in review or approved.
-- Kept 30 days after it expires, so the portal can offer it again, then
-- pruned. It never claims an origin, and only its owner ever plays it.
CREATE TABLE IF NOT EXISTS public.arcade_dev_overrides (
  app_id uuid PRIMARY KEY REFERENCES public.arcade_apps(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  release_id uuid NOT NULL REFERENCES public.arcade_releases(id) ON DELETE CASCADE,
  entry_url text NOT NULL,
  origin text NOT NULL CONSTRAINT arcade_dev_overrides_origin CHECK (private.arcade_override_origin_valid(origin)),
  entry_path text NOT NULL CONSTRAINT arcade_dev_overrides_entry_path CHECK (private.arcade_path_valid(entry_path)),
  set_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT arcade_dev_overrides_entry_url CHECK (
    char_length(entry_url) <= 512 AND entry_url = origin || entry_path
  ),
  CONSTRAINT arcade_dev_overrides_expiry CHECK (
    expires_at > set_at AND expires_at <= set_at + interval '24 hours'
  )
);
CREATE INDEX IF NOT EXISTS arcade_dev_overrides_profile_idx ON public.arcade_dev_overrides (profile_id);
CREATE INDEX IF NOT EXISTS arcade_dev_overrides_release_idx ON public.arcade_dev_overrides (release_id);
CREATE INDEX IF NOT EXISTS arcade_dev_overrides_expires_idx ON public.arcade_dev_overrides (expires_at);

-- The owner reads their own rows, on a session that passed its second
-- factor; every write goes through the definers below. A development URL is
-- often a public tunnel to the owner's own machine, an address that lets
-- whoever holds it in, so someone with the password but not the code must
-- not learn it: the same factor saving, clearing and opening it ask for.
ALTER TABLE public.arcade_dev_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.arcade_dev_overrides FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
DROP POLICY IF EXISTS arcade_dev_overrides_own ON public.arcade_dev_overrides;
CREATE POLICY arcade_dev_overrides_own ON public.arcade_dev_overrides
  FOR SELECT TO uloggd_authenticated
  USING (
    profile_id = (SELECT private.current_profile_id())
    AND (SELECT private.current_mfa_verified())
  );
GRANT SELECT ON public.arcade_dev_overrides TO uloggd_authenticated;

-- The settings JSON reads the new column, so it follows it.

-- The settings as the access view and set_arcade_settings answer them,
-- with 0129's rereview_sample_size.
CREATE OR REPLACE FUNCTION private.arcade_settings_json()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'require_staff_passkey', s.require_staff_passkey,
    'min_player_age', s.min_player_age,
    'terms_version', s.terms_version,
    'consent_version', s.consent_version,
    'rereview_sample_size', s.rereview_sample_size
  )
  from private.arcade_settings s where s.id
$$;

-- ---------------------------------------------------------------------------
-- 6. The development URL (owner override).
-- ---------------------------------------------------------------------------

-- arcade_host_denied for a development URL: every entry except the six
-- ephemeral tunnels 0127 seeded. A tunnel to the developer's own machine is
-- what a development URL is for, and nobody else ever plays it; a tunnel
-- host stays refused for releases. The seeded rows are the ones nobody
-- added (added_by null) with 0127's reason, so an entry staff add applies
-- (set_arcade_host_denylist records who), and so does a seeded tunnel
-- lifted and added again by hand. A condition rather than a column: the
-- heartbeat reads the denylist, and altering it here would lock it against
-- every running game (section 5).
CREATE OR REPLACE FUNCTION private.arcade_override_host_denied(host text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select exists (
    select 1 from private.arcade_host_denylist d
     where not (
         d.reason = 'ephemeral tunnel'
         and d.added_by is null
         and d.pattern in (
           '*.trycloudflare.com', '*.ngrok.io', '*.ngrok.app', '*.ngrok-free.app', '*.loca.lt', '*.serveo.net'
         )
       )
       and (d.pattern = host
            or (left(d.pattern, 2) = '*.' and (host = substr(d.pattern, 3) or host like '%.' || substr(d.pattern, 3))))
  )
$$;

-- Why a development URL cannot be used now, or null when it can. Read at
-- every launch, frame policy, heartbeat and identity request, so a change
-- anywhere (the clock, the game, the base release, the origin's holder, the
-- denylist) is in force from the transaction that makes it. An origin held
-- by another account, or by a deleted one, is refused; one held by another
-- game of the same owner is theirs to use.
CREATE OR REPLACE FUNCTION private.arcade_override_blocked(o public.arcade_dev_overrides, app public.arcade_apps)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case
    when o.expires_at <= now() then 'override_expired'
    when not private.arcade_playable(app, 'test') or private.arcade_profile_banned(o.profile_id) then 'not_playable'
    when not exists (
      select 1 from public.arcade_releases r
       where r.id = o.release_id and r.app_id = app.id
         and r.status in ('draft', 'submitted', 'in_review', 'approved')
    ) then 'release_not_found'
    when not exists (select 1 from public.arcade_listings l where l.app_id = app.id) then 'listing_not_found'
    when exists (
      select 1 from private.arcade_origins x
       where x.origin = o.origin and x.profile_id is distinct from o.profile_id
    ) then 'origin_in_use'
    when private.arcade_override_host_denied(private.arcade_origin_host(o.origin)) then 'url_denied'
  end
$$;

-- What a launch or a frame policy of kind `override` opens: the caller's own
-- app (anyone else meets an app that does not exist), on an MFA session,
-- its development URL, and the base release that URL borrows from; or the
-- refusal of arcade_override_blocked with its class.
CREATE OR REPLACE FUNCTION private.arcade_override_target(
  target text,
  caller uuid,
  OUT the_app public.arcade_apps,
  OUT the_release public.arcade_releases,
  OUT the_override public.arcade_dev_overrides
)
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  blocked text;
begin
  if coalesce(target, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = target::uuid;
  if not found or caller is null or the_app.profile_id is distinct from caller then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  if not private.current_mfa_verified() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  select o.* into the_override from public.arcade_dev_overrides o where o.app_id = the_app.id;
  if not found then
    raise exception 'override_not_found' using errcode = 'P0002';
  end if;
  if the_override.profile_id is distinct from caller then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  blocked := private.arcade_override_blocked(the_override, the_app);
  if blocked is not null then
    raise exception using message = blocked, errcode = case blocked
      when 'override_expired' then '55006'
      when 'not_playable' then '42501'
      when 'release_not_found' then 'P0002'
      when 'listing_not_found' then 'P0002'
      when 'origin_in_use' then '55006'
      else '22023'
    end;
  end if;
  select r.* into the_release from public.arcade_releases r where r.id = the_override.release_id;
end;
$$;

-- Whether a play opened on a development URL may go on: the app's
-- development URL is still the one it opened (same owner, same origin), not
-- expired, and usable. Clearing it, moving it to another origin or letting
-- it lapse ends the play at its next heartbeat and its identity at once.
CREATE OR REPLACE FUNCTION private.arcade_override_play_open(play public.arcade_plays)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce((
    select o.expires_at > now() and private.arcade_override_blocked(o, a) is null
      from public.arcade_dev_overrides o
      join public.arcade_apps a on a.id = o.app_id
     where o.app_id = play.app_id
       and o.profile_id = play.profile_id
       and o.origin = play.origin
  ), false)
$$;

-- DevOverride: the development URL as its owner sees it. `host` keeps the
-- port; `ready` says a launch would open it now, and `blocked_reason` why
-- not; `changes_left` is what remains of the 20 saves a day.
CREATE OR REPLACE FUNCTION private.arcade_dev_override_json(o public.arcade_dev_overrides, app public.arcade_apps)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select case when o.app_id is null then null else jsonb_build_object(
    'url', o.entry_url,
    'origin', o.origin,
    'host', substring(o.origin from '^https?://(.+)$'),
    'loopback', coalesce(
      private.arcade_origin_host(o.origin) in ('localhost', '127.0.0.1')
        or private.arcade_origin_host(o.origin) like '%.localhost',
      false
    ),
    'release_id', o.release_id,
    'release_number', (select r.number from public.arcade_releases r where r.id = o.release_id),
    'set_at', o.set_at,
    'expires_at', o.expires_at,
    'expired', o.expires_at <= now(),
    'ready', o.expires_at > now() and private.arcade_override_blocked(o, app) is null,
    'blocked_reason', private.arcade_override_blocked(o, app),
    'changes_left', greatest(0, 20 - (
      select count(*) from private.rate_events e
       where e.profile_id = o.profile_id
         and e.action = 'arcade_override:' || o.app_id::text
         and e.created_at > now() - interval '1 day'
    ))::integer
  ) end
$$;

/**
 * The app's development URL (DevOverride), or null when none was set. Its
 * owner only, as the owner view: `not_owner` for anyone else, `app_not_found`
 * for no Arcade app. Unlike the owner view it also asks for the second
 * factor (`mfa_required`), checked after ownership so a stranger still reads
 * `not_owner`: the URL is often a tunnel into the owner's machine, and a
 * session holding only the password must not learn it. Saving, clearing and
 * opening it ask the same.
 */
CREATE OR REPLACE FUNCTION public.arcade_dev_override(target_app uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_app public.arcade_apps := private.arcade_owner_app(target_app, false);
  saved public.arcade_dev_overrides;
begin
  if not private.current_mfa_verified() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  select o.* into saved from public.arcade_dev_overrides o where o.app_id = the_app.id;
  if not found then
    return null;
  end if;
  return private.arcade_dev_override_json(saved, the_app);
end;
$$;

/**
 * Sets the app's development URL for 24 hours, borrowing what the game may
 * ask for from `target_release` (a draft, submitted, in review or approved
 * release of the app). The owner on an MFA session, not banned, the app
 * playable for tests; the URL is a loopback origin on any port or an https
 * public host (the route resolves it first and refuses a private address),
 * with a release's path rules, at most 512 characters, its host not on the
 * denylist (the seeded tunnels excepted), and its origin not held by
 * another account's game. 20 saves per app a day; saving again, with the
 * same URL or another, renews it and counts. It never claims the origin.
 * Answers DevOverride.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_dev_override(target_app uuid, target_release uuid, wanted_url text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
  the_release public.arcade_releases;
  url_origin text := private.arcade_url_origin(wanted_url);
  url_path text;
  saved public.arcade_dev_overrides;
begin
  if not private.arcade_playable(the_app, 'test') then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id
     and r.status in ('draft', 'submitted', 'in_review', 'approved');
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  url_path := substr(wanted_url, char_length(url_origin) + 1);
  if url_origin is null
     or char_length(wanted_url) > 512
     or not private.arcade_override_origin_valid(url_origin)
     or not private.arcade_path_valid(url_path) then
    raise exception 'url_invalid' using errcode = '22023', detail = 'url';
  end if;
  if private.arcade_override_host_denied(private.arcade_origin_host(url_origin)) then
    raise exception 'url_denied' using errcode = '22023', detail = 'url';
  end if;
  if exists (
    select 1 from private.arcade_origins x
     where x.origin = url_origin and x.profile_id is distinct from caller
  ) then
    raise exception 'origin_in_use' using errcode = '55006';
  end if;
  perform private.claim_rate_limit('arcade_override:' || the_app.id::text, 20, interval '1 day');

  insert into public.arcade_dev_overrides as o (
    app_id, profile_id, release_id, entry_url, origin, entry_path, set_at, expires_at
  )
  values (
    the_app.id, caller, the_release.id, wanted_url, url_origin, url_path, now(), now() + interval '24 hours'
  )
  on conflict (app_id) do update
    set profile_id = excluded.profile_id, release_id = excluded.release_id,
        entry_url = excluded.entry_url, origin = excluded.origin, entry_path = excluded.entry_path,
        set_at = excluded.set_at, expires_at = excluded.expires_at
  returning o.* into saved;
  return private.arcade_dev_override_json(saved, the_app);
end;
$$;

/**
 * Clears the app's development URL: a play running on it closes at its next
 * heartbeat. The owner on an MFA session, never limited; nothing to clear is
 * not an error.
 */
CREATE OR REPLACE FUNCTION public.clear_arcade_dev_override(target_app uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_app public.arcade_apps := private.arcade_owner_app(target_app, true);
begin
  delete from public.arcade_dev_overrides o where o.app_id = the_app.id;
end;
$$;

-- The player's functions, replaced with the same signatures: the frame
-- policy and the launch learn the `override` kind, and the play state and
-- the running-play check learn plays opened on a development URL. Live,
-- review and test launches, and plays with via_override false, are
-- answered exactly as before.

/**
 * The origin the proxy pins for one player document: `live` by slug,
 * `review` and `test` by release id, and since 0129 `override` by app id:
 * the development URL's origin, for its owner alone, while it is usable
 * (with the app and the base release). No rows when the caller may not open
 * it, for whatever reason: the proxy then frames nothing.
 */
CREATE OR REPLACE FUNCTION public.arcade_frame_policy(policy_kind text, target text)
RETURNS TABLE (origin text, app_id uuid, release_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  opened record;
begin
  if policy_kind = 'override' then
    begin
      select t.the_app, t.the_release, t.the_override into opened
        from private.arcade_override_target(target, private.current_profile_id()) t;
    exception when others then
      return;
    end;
    return query select (opened.the_override).origin, (opened.the_app).id, (opened.the_release).id;
    return;
  end if;
  begin
    select t.the_app, t.the_release into opened
      from private.arcade_launch_target(policy_kind, target, private.current_profile_id()) t;
  exception when others then
    return;
  end;
  return query select (opened.the_release).entry_origin, (opened.the_app).id, (opened.the_release).id;
end;
$$;

/**
 * Starts a play (4.5): the target's rules, then the caller's own state
 * (not suspended, a birth date on file), the age in every mode (the larger
 * of the rating's minimum and the Arcade floor), and 60 launches an hour.
 * Answers the LaunchRecord; the route adds the sandbox, `allow` and the
 * heartbeat interval. Since 0129 `override` (by app id) opens the owner's
 * development URL: a test play of the owner on the URL's origin
 * (via_override), with the base release's manifest, the store page and
 * the age rule a test launch has, under the same 60 launches an hour.
 */
CREATE OR REPLACE FUNCTION public.launch_arcade_app(
  launch_kind text,
  target text,
  launch_platform text,
  launch_locale text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  current_settings private.arcade_settings := private.arcade_current_settings();
  born date;
  opened record;
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  the_review public.arcade_reviews;
  the_override public.arcade_dev_overrides;
  shown public.arcade_listings;
  play_role text;
  play_mode text;
  started public.arcade_plays;
  held public.arcade_grants;
  required_age integer;
  play_origin text;
  play_url text;
begin
  if caller is null then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  if launch_platform is null or launch_platform not in ('desktop', 'mobile') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'platform';
  end if;
  if launch_locale is null or launch_locale not in ('pt-BR', 'en', 'es') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'locale';
  end if;
  if private.arcade_profile_banned(caller) then
    raise exception 'account_suspended' using errcode = '42501';
  end if;

  if launch_kind = 'override' then
    select t.the_app, t.the_release, t.the_override into opened
      from private.arcade_override_target(target, caller) t;
    the_app := opened.the_app;
    the_release := opened.the_release;
    the_override := opened.the_override;
  else
    select t.the_app, t.the_release, t.the_review into opened
      from private.arcade_launch_target(launch_kind, target, caller) t;
    the_app := opened.the_app;
    the_release := opened.the_release;
    the_review := opened.the_review;
  end if;
  -- A development URL plays on its own origin; every other kind on the
  -- release's.
  play_origin := coalesce(the_override.origin, the_release.entry_origin);
  play_url := coalesce(the_override.entry_url, the_release.entry_url);

  play_role := case launch_kind when 'live' then 'player' when 'test' then 'owner' when 'override' then 'owner' else 'reviewer' end;
  play_mode := case launch_kind when 'test' then 'test' when 'override' then 'test' else 'live' end;
  shown := private.arcade_shown_listing(the_app.id, play_role);
  if shown.id is null then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;

  select p.birth_date into born from public.profiles p where p.id = caller;
  if born is null then
    raise exception 'birth_date_required' using errcode = '42501';
  end if;
  -- The approved store page's rating binds every role: the owner and a
  -- reviewer are shown the newest revision, which may be a draft the
  -- developer rated lower, and a lower rating waits for its approval.
  required_age := greatest(
    private.arcade_rating_age(shown.age_rating),
    coalesce(private.arcade_rating_age((
      select l.age_rating from public.arcade_listings l where l.id = the_app.approved_listing_id
    )), 0),
    coalesce(private.arcade_rating_age(the_app.age_rating_floor), 0),
    current_settings.min_player_age
  );
  if extract(year from age(current_date, born))::integer < required_age then
    raise exception 'age_restricted' using errcode = '42501';
  end if;

  perform private.claim_rate_limit('arcade_launch', 60, interval '1 hour');

  insert into public.arcade_plays (
    id, app_id, release_id, profile_id, role, mode, origin, frame_id, platform,
    locale, listing_id, review_id, persona_subject, persona_nickname, via_override
  )
  values (
    gen_random_uuid(), the_app.id, the_release.id, caller, play_role, play_mode,
    play_origin, private.arcade_frame_id(), launch_platform,
    launch_locale, shown.id, the_review.id, the_review.persona_subject, the_review.persona_nickname,
    launch_kind = 'override'
  )
  returning * into started;

  if play_role <> 'reviewer' then
    select g.* into held from public.arcade_grants g
     where g.profile_id = caller and g.app_id = the_app.id and g.revoked_at is null;
  end if;

  return jsonb_build_object(
    'instance_id', started.id,
    'frame_id', started.frame_id,
    'app_id', the_app.id,
    'release_id', the_release.id,
    'kind', launch_kind,
    'mode', play_mode,
    'role', play_role,
    'entry_url', play_url,
    'origin', play_origin,
    'capabilities', to_jsonb(the_release.capabilities),
    'scopes', to_jsonb(the_release.scopes),
    'orientation', the_release.orientation,
    'platforms', to_jsonb(the_release.platforms),
    'game', jsonb_build_object(
      'slug', the_app.slug,
      'name', shown.name,
      'icon_url', private.arcade_media_key(shown.id, 'icon', 0),
      -- A development URL's host keeps its port: two games on one
      -- machine differ only there.
      'host', case when launch_kind = 'override' then substring(play_origin from '^https?://(.+)$')
        else private.arcade_origin_host(the_release.entry_origin) end
    ),
    'controller', jsonb_build_object(
      'name', shown.controller_name,
      'country', shown.controller_country,
      'privacy_url', shown.privacy_url,
      'privacy_contact', shown.privacy_contact
    ),
    'notice_required', not exists (
      select 1 from public.arcade_notices n
       where n.profile_id = caller and n.app_id = the_app.id and n.origin = play_origin
    ),
    'grant', case when held.profile_id is null then null
      else jsonb_build_object('scopes', to_jsonb(held.scopes), 'nickname', held.nickname) end,
    'suggested_nickname', coalesce(
      case when play_role = 'reviewer' then the_review.persona_nickname end,
      private.arcade_suggested_nickname(launch_locale)
    )
  );
end;
$$;

-- 0127's play state, which since 0129 closes a play opened on a development
-- URL once that URL is cleared, moved, expired or blocked, and reads the
-- denylist for such a play as development URLs read it.
--
-- What a running play may still do: whether it is closed (killed, suspended,
-- removed, the reviewer's right gone, its host denied, the play ended) and
-- its scopes now. 4003 is never answered here: a revoked grant shows as
-- fewer scopes, which the host dispatches as GRANT_UPDATE.
CREATE OR REPLACE FUNCTION private.arcade_play_state_json(play public.arcade_plays)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  with facts as (
    select
      a.slug,
      play.ended_at is not null
        or a.id is null
        or private.arcade_profile_banned(play.profile_id)
        or not private.arcade_playable(a, private.arcade_role_kind(play.role))
        or (play.role = 'reviewer' and not private.arcade_review_open(play))
        or (play.via_override and not private.arcade_override_play_open(play))
        -- The play's own origin: a review or test play, or a live play of a
        -- release no longer live, is not covered by the live release's.
        or case when play.via_override
          then private.arcade_override_host_denied(private.arcade_origin_host(play.origin))
          else private.arcade_host_denied(private.arcade_origin_host(play.origin))
        end as closed,
      case when play.role = 'reviewer' then coalesce(play.persona_scopes, '{}'::text[])
        else coalesce((
          select g.scopes from public.arcade_grants g
           where g.profile_id = play.profile_id and g.app_id = play.app_id and g.revoked_at is null
        ), '{}'::text[])
      end as scopes
    from (select 1) as one
    left join public.arcade_apps a on a.id = play.app_id
  )
  select jsonb_build_object(
    'state', case when f.closed then 'closed' else 'ok' end,
    'close_code', case when f.closed then 4010 end,
    'scopes', to_jsonb(f.scopes),
    'app_id', play.app_id,
    'slug', f.slug
  )
  from facts f
$$;

-- A play still running: not ended, seen in the last three minutes, and
-- still allowed what the heartbeat would allow it (arcade_play_state_json),
-- so consent and identity stop the moment the heartbeat would close it. A
-- play on a development URL as arcade_play_state_json reads it (0129).
CREATE OR REPLACE FUNCTION private.arcade_live_play(instance uuid)
RETURNS public.arcade_plays LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  play public.arcade_plays := private.arcade_own_play(instance, null, false);
  the_app public.arcade_apps;
begin
  if play.ended_at is not null or play.last_seen_at < now() - interval '3 minutes' then
    raise exception 'play_inactive' using errcode = '42501';
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = play.app_id;
  if not private.arcade_playable(the_app, private.arcade_role_kind(play.role))
     or private.arcade_profile_banned(play.profile_id)
     or (play.role = 'reviewer' and not private.arcade_review_open(play))
     or (play.via_override and not private.arcade_override_play_open(play))
     or (case when play.via_override
           then private.arcade_override_host_denied(private.arcade_origin_host(play.origin))
           else private.arcade_host_denied(private.arcade_origin_host(play.origin))
         end) then
    raise exception 'not_playable' using errcode = '42501';
  end if;
  return play;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The export and the prune.
-- ---------------------------------------------------------------------------

-- The account export gains the developer apps it missed and every Arcade
-- table: the caller's apps with their listings, media, releases, checks and
-- timeline (never who reviewed them, who claimed or ran a staff check, or a
-- check's token, and nothing the owner view keeps from them: a report's
-- re-check reads as scheduled, a re-review scheduled by hand is left out),
-- their terms acceptances and origin claims, and as a player their grants,
-- the data events about them, notices and plays, and as a reviewer their
-- reviews. Since 0129 the development URLs the account set, too.
--
-- Since 0129 a session that still owes its second factor gets nothing at
-- all (`mfa_required`, 42501, as 0101 and 0108 refuse it every account
-- change), whatever the route in front of it checks. One call returns every
-- private field the account has, and a development URL can be a tunnel into
-- the owner's machine that a play's origin and a notice carry too, so a
-- password alone must not be enough. An account with no second factor has
-- nothing but the password to ask for.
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
    -- which the owner view leaves out too (the column grants above), and
    -- with each check's kind as the owner view shows it.
    'arcade_apps', (
      select coalesce(jsonb_agg(
          to_jsonb(a) - 'report_check_at' - 'rereview_requested_at' - 'next_check_at'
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

/**
 * Retention (5.6): plays 90 days; checks 180 days, except the approved
 * check of a game's live or previous live release while the game is not
 * removed (what the check diff compares with); delivered or failed data
 * events 30 days, and an event held because its game has no events URL 30
 * days after its first attempt, or after it was written when it was never
 * attempted (one attempted and then held again, its URL gone, would fail at
 * its next attempt anyway: its seven days are over); development URLs 30
 * days after they expired; removed apps' evidence 180 days. Slugs and
 * origin claims are never pruned. Run hourly by the Arcade worker; no
 * lease, and running it twice deletes nothing more.
 */
CREATE OR REPLACE FUNCTION private.prune_arcade()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
begin
  delete from public.arcade_plays p where p.last_seen_at < now() - interval '90 days';
  delete from public.arcade_url_checks c
   where c.created_at < now() - interval '180 days'
     and not exists (
       select 1
         from public.arcade_releases r
         join public.arcade_apps a on a.id = r.app_id
        where r.approved_check_id = c.id
          and (r.id = a.live_release_id or r.id = a.previous_live_release_id)
          and a.status <> 'removed'
     );
  delete from private.arcade_data_events e
   where coalesce(e.delivered_at, e.failed_at) < now() - interval '30 days';
  delete from private.arcade_data_events e
   where e.delivered_at is null and e.failed_at is null
     and coalesce(e.first_attempted_at, e.created_at) < now() - interval '30 days'
     and private.arcade_events_url(e.app_id) is null;
  delete from public.arcade_dev_overrides o where o.expires_at < now() - interval '30 days';
  delete from public.arcade_apps a
   where a.status = 'removed' and a.removed_at < now() - interval '180 days';
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Privileges. Every new function is closed to all four roles; the
-- owner's and staff's readers and the owner's writers open to
-- uloggd_authenticated (each checks who calls), the sampler to
-- uloggd_backend alone, and no role may call a helper or the draw. The
-- replaced functions keep the grants they had.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.arcade_override_origin_valid(text),
  private.arcade_rereview_weight(integer, integer, integer),
  private.arcade_release_approver(uuid),
  private.arcade_other_reviewer(public.arcade_apps, uuid),
  private.arcade_last_review(public.arcade_apps),
  private.arcade_rereview_eligible(public.arcade_apps),
  private.arcade_rereview_candidates(),
  private.arcade_rereview_draw(integer),
  private.arcade_rereview_source(public.arcade_apps),
  private.sample_arcade_rereviews(),
  private.arcade_check_side(public.arcade_url_checks, text),
  private.arcade_data_event_counts(uuid),
  private.arcade_override_host_denied(text),
  private.arcade_override_blocked(public.arcade_dev_overrides, public.arcade_apps),
  private.arcade_override_target(text, uuid),
  private.arcade_override_play_open(public.arcade_plays),
  private.arcade_dev_override_json(public.arcade_dev_overrides, public.arcade_apps),
  public.arcade_rereview_coverage(),
  public.arcade_check_diff(uuid, uuid, uuid),
  public.arcade_owner_summary(uuid),
  public.arcade_dev_override(uuid),
  public.set_arcade_dev_override(uuid, uuid, text),
  public.clear_arcade_dev_override(uuid)
FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

GRANT EXECUTE ON FUNCTION
  public.arcade_rereview_coverage(),
  public.arcade_check_diff(uuid, uuid, uuid),
  public.arcade_owner_summary(uuid),
  public.arcade_dev_override(uuid),
  public.set_arcade_dev_override(uuid, uuid, text),
  public.clear_arcade_dev_override(uuid)
TO uloggd_authenticated;

GRANT EXECUTE ON FUNCTION private.sample_arcade_rereviews() TO uloggd_backend;
