-- Arcade, phase 1: the staff side. Reviews and their decisions, the kill
-- switch, access, reports about games, and the notices developers get.
--
-- The design is docs/architecture/arcade.md (9.3, 9.4 and 10); the
-- signatures and refusal reasons are docs/architecture/arcade-contract.md,
-- sections 1 and 2 ("0128, staff"); the readers' JSON is written down in
-- src/features/arcade/contracts.ts (ArcadeQueuePage, ArcadeReviewItem,
-- ArcadePublishedPage, ArcadeAccessOverview). 0127 made the tables; this
-- file adds, in order:
--
--  1. Notifications without an actor. `notifications.actor_id` becomes
--     nullable, the not-self check becomes IS DISTINCT FROM, only a system
--     kind (arcade_*, moderation_*) may go without an actor, and five Arcade
--     kinds are always delivered. A developer is never told who reviewed
--     them.
--  2. `moderation_actions` accepts the eleven ARCADE_* actions of 9.4.
--  3. Staff helpers, and the readers: the review queue, one item in full,
--     the published games, where one game stands before an action, and the
--     access lists.
--  4. Claims (two hours, with a fresh persona), staff checks, and the
--     decisions on a release, a listing revision and a re-review. Approving a
--     release needs a named reviewer who is not its developer, a passkey
--     session, the claim, 180 seconds of the persona's play under it and a
--     passing `approval` check of the release from the last ten minutes.
--  5. Suspending and restoring a game, scheduling a re-review, the kill
--     switch, the publishers, the reviewers, the host denylist, the settings.
--  6. `report_arcade_app`, the play a report came from, one open report per
--     reporter and game, and the case readers taught `ARCADE_APP`.
--  7. The re-check's auto-hide, and its relisting, tell the developer.
--  8. A developer's site ban writes their games' timelines and denylists
--     the hosts they proved control of.
--
-- Every decision writes the audit line (`moderation_actions`, under the
-- staff member's name), the game's timeline (`arcade_app_events`) and the
-- developer's notice in the transaction that makes the change.
--
-- Passkeys (10.2). While `private.arcade_settings.require_staff_passkey` is
-- on, a session that did not sign in with a passkey is refused with
-- `passkey_required`: a claim; every decision that approves (a release, a
-- listing revision, a re-review passed); a restore; clearing a flag; an
-- access or settings change; removing a denylist entry. What only
-- restricts never waits for one, so an emergency is never blocked: a
-- rejection, a re-review that suspends, a suspension, setting a flag,
-- scheduling a re-review, adding a denylist entry. A rejection still needs
-- the claim, which needed the passkey.
--
-- Refusals raise MESSAGE = one reason of arcade-contract.md section 1, with
-- ERRCODE 42501, P0002, 22023 or 55006; DETAIL names the field of a
-- `fields_invalid`.
--
-- The build running before this one keeps working, object by object:
--
--  - notifications: the column only loses NOT NULL and the checks only
--    widen (NOT VALID: every stored row met the narrower rule, so it meets
--    this one, and nothing is scanned under the table lock). The previous
--    build's inbox (`GET /api/v1/notifications`) and its push payload
--    (`private.push_delivery_payload`) left-join the actor and read a
--    missing one as null; its push worker does not know the Arcade kinds and
--    answers 503, so those jobs wait for a replica of the new build.
--    `notification_preference_enabled` keeps its signature and answers every
--    kind it answered before the same way.
--  - moderation_actions: the check only widens (NOT VALID, as above). The
--    previous console's audit log writes an action it has no words for as
--    the action's name.
--  - The case readers (`moderation_report_target`, `moderation_case_target`,
--    `moderation_cases`, `moderation_case`, `moderation_reason_weight`,
--    `moderation_content_ref`, `moderation_account_content`) keep their
--    signatures and result types and answer every kind they knew exactly as
--    0124 did; SCAM, which the previous build never files, weighs 90. No
--    ARCADE_APP report or Arcade app exists until the new build's report
--    button and portal, so the previous console never meets one.
--  - reports: a new partial unique index on ARCADE_APP rows and a side
--    table; the previous reports route never writes ARCADE_APP.
--  - profile_moderation_state: a new AFTER trigger that does nothing for an
--    account without Arcade apps.
--  - private.complete_arcade_url_check: the same signature and result; it
--    now also notifies the developer when it hides their game or lists it
--    again.
--  - Everything else is new and called only by the new build; its paths
--    answer 404 on old replicas during the roll.
--
-- Locks. `profiles` is taken first (SHARE ROW EXCLUSIVE, released at the
-- commit, a fraction of a second later): an account deletion holds
-- `profiles` and then cascades into notifications, reports,
-- moderation_actions and profile_moderation_state, which this file alters,
-- so either this file waits for a deletion before it holds anything, or the
-- deletion waits for this file, and neither waits for the other in a circle.
-- Profile writes wait for the commit meanwhile, as they did for 0121.
--
-- Safe to run twice: constraints are dropped and added, the table and the
-- index are IF NOT EXISTS, policies are dropped and created, functions and
-- triggers are replaced.
--
-- Forward only.

LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

-- ---------------------------------------------------------------------------
-- 1. Notifications without an actor.
-- ---------------------------------------------------------------------------

-- A system notice (a decision on a game, a suspension) is from uloggd, not
-- from the staff member who took it: the developer must never learn who
-- reviewed them (arcade.md 10.2), so these rows carry no actor at all.
ALTER TABLE public.notifications ALTER COLUMN actor_id DROP NOT NULL;

-- Nobody is notified of their own act; a notice without an actor is from
-- nobody, so it passes.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_not_self_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_not_self_check
  CHECK (recipient_id IS DISTINCT FROM actor_id) NOT VALID;

-- Only a system kind may be from nobody: a like or a follow always names
-- who did it, and the inbox draws it with their name.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_system_actor_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_system_actor_check
  CHECK (
    actor_id IS NOT NULL
    OR starts_with(kind, 'arcade_')
    OR starts_with(kind, 'moderation_')
  ) NOT VALID;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'arcade_release_decided'::text, 'arcade_listing_decided'::text, 'arcade_app_suspended'::text, 'arcade_app_restored'::text, 'arcade_app_hidden'::text])) NOT VALID;

-- What happened to a developer's own game is always delivered: it is about
-- their work being shown or not, not engagement.
CREATE OR REPLACE FUNCTION public.notification_preference_enabled(owner_id uuid, preference_kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case preference_kind
    when 'follow' then coalesce(p.follows_enabled, true)
    when 'review_like' then coalesce(p.review_likes_enabled, true)
    when 'list_like' then coalesce(p.list_likes_enabled, true)
    when 'award_like' then coalesce(p.list_likes_enabled, true)
    when 'list_collaborator' then true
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
    when 'arcade_release_decided' then true
    when 'arcade_listing_decided' then true
    when 'arcade_app_suspended' then true
    when 'arcade_app_restored' then true
    when 'arcade_app_hidden' then true
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

-- ---------------------------------------------------------------------------
-- 2. The audit log accepts Arcade's actions.
-- ---------------------------------------------------------------------------

ALTER TABLE public.moderation_actions
  DROP CONSTRAINT IF EXISTS moderation_actions_type_check;
ALTER TABLE public.moderation_actions
  ADD CONSTRAINT moderation_actions_type_check CHECK (action IN (
    'REPORT_REVIEWING', 'REPORT_RESOLVED', 'REPORT_DISMISSED',
    'REPORT_RELEASED', 'REPORT_REOPENED',
    'USER_WARNED', 'USER_BANNED', 'USER_UNBANNED',
    'USER_VERIFIED', 'USER_UNVERIFIED', 'USER_ORG_REVOKED',
    'COMMENT_REMOVED', 'SCREENSHOT_REMOVED', 'REVIEW_REMOVED',
    'ENTRY_REMOVED', 'LIST_REMOVED',
    'SPOILER_MARKED', 'SPOILER_UNMARKED',
    'ARCADE_RELEASE_APPROVED', 'ARCADE_RELEASE_REJECTED',
    'ARCADE_LISTING_APPROVED', 'ARCADE_LISTING_REJECTED',
    'ARCADE_REREVIEW_PASSED', 'ARCADE_REREVIEW_SCHEDULED',
    'ARCADE_APP_SUSPENDED', 'ARCADE_APP_RESTORED',
    'ARCADE_FLAG_SET', 'ARCADE_FLAG_CLEARED', 'ARCADE_ACCESS_CHANGED'
  )) NOT VALID;

-- ---------------------------------------------------------------------------
-- 3a. Staff helpers. Called only by the definer functions below (no grant).
-- ---------------------------------------------------------------------------

-- The caller, when they are staff (MODERATOR or ADMIN) and, when asked, a
-- named reviewer too. Anybody else meets `not_reviewer`, the one reason the
-- contract has for "this is staff work".
CREATE OR REPLACE FUNCTION private.arcade_staff_caller(named_reviewer boolean)
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null or not private.is_moderator(caller) then
    raise exception 'not_reviewer' using errcode = '42501';
  end if;
  if named_reviewer and not exists (
    select 1 from private.arcade_reviewers v where v.profile_id = caller
  ) then
    raise exception 'not_reviewer' using errcode = '42501';
  end if;
  return caller;
end;
$$;

-- A session signed in with a passkey, while the setting asks for one.
CREATE OR REPLACE FUNCTION private.arcade_require_passkey()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
begin
  if coalesce((select s.require_staff_passkey from private.arcade_settings s where s.id), true)
     and not private.current_passkey_verified() then
    raise exception 'passkey_required' using errcode = '42501';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION private.arcade_require_admin(caller uuid)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
begin
  if not exists (select 1 from public.profiles p where p.id = caller and p.role = 'ADMIN') then
    raise exception 'admin_required' using errcode = '42501';
  end if;
end;
$$;

-- The app, locked for a staff change. The developer's profile row is taken
-- first, shared: the owner's own writes take their profile and then the app
-- (private.arcade_owner_app), and a staff change reaches that profile row
-- through the foreign keys of the notice and the audit line it writes, so
-- taking it after the app would let the two wait for each other. An account
-- deletion that got there first leaves the app with no developer, which the
-- row read after the lock says.
CREATE OR REPLACE FUNCTION private.arcade_lock_app(target_app uuid)
RETURNS public.arcade_apps LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  developer uuid;
  locked public.arcade_apps;
begin
  select a.profile_id into developer from public.arcade_apps a where a.id = target_app;
  if not found then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles p where p.id = developer for key share;
  select a.* into locked from public.arcade_apps a where a.id = target_app for update;
  if not found then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  return locked;
end;
$$;

-- The canned refusal reasons (arcade.md 10.2), as ARCADE_REVIEW_REASONS in
-- src/features/arcade/contracts.ts lists them.
CREATE OR REPLACE FUNCTION private.arcade_review_reasons()
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select array[
    'credential_or_payment_form', 'clickfix_or_install', 'loot_box_or_paid_random',
    'ads_tracking_or_fingerprinting', 'user_chat_or_ugc', 'undeclared_third_party',
    'rating_mismatch', 'sexual_content', 'child_safety',
    'impersonation_or_uloggd_lookalike', 'unlicensed_ip', 'broken_or_not_as_described',
    'privacy_policy_or_controller_missing', 'scope_or_capability_unjustified', 'other'
  ]::text[]
$$;

-- The review checklist (10.2), as ARCADE_CHECKLIST lists it.
CREATE OR REPLACE FUNCTION private.arcade_checklist_keys()
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select array[
    'plays_as_described', 'no_credential_forms', 'no_clickfix',
    'no_monetization_or_tracking', 'no_user_communication', 'justified_permissions',
    'privacy_and_controller_work', 'no_deception_or_unlicensed_ip'
  ]::text[]
$$;

-- A decision's canned reasons: each one of the list, no repeats, in the
-- list's order; at least one when the decision refuses something.
CREATE OR REPLACE FUNCTION private.arcade_clean_reasons(value text[], required boolean)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
declare
  canned text[] := private.arcade_review_reasons();
  cleaned text[];
begin
  if exists (select 1 from unnest(coalesce(value, '{}'::text[])) as r(item) where r.item is null or not (r.item = any (canned))) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'reasons';
  end if;
  select coalesce(array_agg(d.item order by array_position(canned, d.item)), '{}'::text[])
    into cleaned
    from (select distinct r.item from unnest(coalesce(value, '{}'::text[])) as r(item)) d;
  if required and cardinality(cleaned) = 0 then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'reasons';
  end if;
  return cleaned;
end;
$$;

-- The checklist as stored: an object of the listed keys, each a boolean.
-- Approving needs every one present and true.
CREATE OR REPLACE FUNCTION private.arcade_clean_checklist(value jsonb, complete boolean)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
declare
  keys text[] := private.arcade_checklist_keys();
begin
  if value is null or jsonb_typeof(value) = 'null' then
    value := '{}'::jsonb;
  end if;
  if jsonb_typeof(value) <> 'object'
     or exists (
       select 1 from jsonb_each(value) as e(key, item)
        where not (e.key = any (keys)) or jsonb_typeof(e.item) <> 'boolean'
     )
     or (complete and exists (
       select 1 from unnest(keys) as k(key)
        where (value -> k.key) is distinct from 'true'::jsonb
     )) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'checklist';
  end if;
  return value;
end;
$$;

-- A note as stored: trimmed, null when empty, at most `cap` characters of
-- text a person reads in uloggd's own interface.
CREATE OR REPLACE FUNCTION private.arcade_clean_note(value text, field text, cap integer)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
declare
  cleaned text := nullif(btrim(coalesce(value, '')), '');
begin
  if cleaned is not null and (char_length(cleaned) > cap or not private.arcade_plain_text(cleaned, true)) then
    raise exception 'fields_invalid' using errcode = '22023', detail = field;
  end if;
  return cleaned;
end;
$$;

-- The listing staff see a game by: the approved one, else its newest
-- revision.
CREATE OR REPLACE FUNCTION private.arcade_display_listing(target_app uuid)
RETURNS public.arcade_listings LANGUAGE sql STABLE SET search_path = ''
AS $$
  select l.*
    from public.arcade_listings l
    join public.arcade_apps a on a.id = l.app_id
   where l.app_id = target_app
   order by (l.id = a.approved_listing_id) desc nulls last, l.number desc
   limit 1
$$;

-- The open claim on a review item (anybody's): a release, a listing
-- revision, or a game's re-review by app id.
CREATE OR REPLACE FUNCTION private.arcade_active_claim(claim_kind text, target uuid)
RETURNS public.arcade_reviews LANGUAGE sql STABLE SET search_path = ''
AS $$
  select v.*
    from public.arcade_reviews v
   where v.kind = claim_kind
     and v.decided_at is null
     and v.claimed_until > now()
     and case claim_kind
       when 'release' then v.release_id = target
       when 'listing' then v.listing_id = target
       else v.app_id = target
     end
   order by v.claimed_at desc
   limit 1
$$;

-- The caller's own open claim on an item, locked, or `claim_required`.
CREATE OR REPLACE FUNCTION private.arcade_held_claim(claim_kind text, target uuid, caller uuid)
RETURNS public.arcade_reviews LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  held public.arcade_reviews;
begin
  select v.* into held
    from public.arcade_reviews v
   where v.kind = claim_kind
     and v.reviewer_id = caller
     and v.decided_at is null
     and v.claimed_until > now()
     and case claim_kind
       when 'release' then v.release_id = target
       when 'listing' then v.listing_id = target
       else v.app_id = target
     end
   order by v.claimed_at desc
   limit 1
   for update;
  if not found then
    raise exception 'claim_required' using errcode = '42501';
  end if;
  return held;
end;
$$;

-- Seconds the claim's reviewer has played the claim's release as its
-- persona since the claim began: the plays launched under it (a review
-- launch records the claim it opened under) and any other reviewer play of
-- that release they started since. Never more than the wall clock those
-- plays span: three tabs open at once are a minute of play a minute, not
-- three.
CREATE OR REPLACE FUNCTION private.arcade_played_seconds(claim public.arcade_reviews)
RETURNS integer LANGUAGE sql STABLE SET search_path = ''
AS $$
  select least(
      coalesce(sum(p.active_seconds), 0),
      coalesce(floor(extract(epoch from max(p.last_seen_at) - min(p.started_at))), 0)
    )::integer
    from public.arcade_plays p
   where claim.release_id is not null
     and p.profile_id = claim.reviewer_id
     and p.role = 'reviewer'
     and p.release_id = claim.release_id
     and (p.review_id = claim.id or p.started_at >= claim.claimed_at)
$$;

-- What a passing check saw of the network, recorded on approval: make-live
-- and the re-checks compare `provider` and `tls_spki_sha256` with it.
CREATE OR REPLACE FUNCTION private.arcade_fingerprint(c public.arcade_url_checks)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'check_id', c.id,
    'provider', c.provider,
    'tls_spki_sha256', c.tls_spki_sha256,
    'tls_issuer', c.tls_issuer,
    'cname_chain', to_jsonb(coalesce(c.cname_chain, '{}'::text[])),
    'addresses', coalesce((select jsonb_agg(host(a.address)) from unnest(c.addresses) as a(address)), '[]'::jsonb),
    'hsts', c.hsts
  )
$$;

-- Whether a check saw the game's site move (10.3): a provider and a TLS key
-- both unlike the approved fingerprint's. A re-check of the live release
-- hides the game on it, and a re-review that certifies such a check makes
-- its network the approved one. One test, so the two never disagree.
CREATE OR REPLACE FUNCTION private.arcade_provider_changed(c public.arcade_url_checks, approved jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  select c.provider is not null and c.tls_spki_sha256 is not null
    and approved is not null
    and c.provider is distinct from (approved ->> 'provider')
    and c.tls_spki_sha256 is distinct from (approved ->> 'tls_spki_sha256')
$$;

-- Tells a game's developer what happened to it, from nobody: no actor, the
-- game as the target (its id is the developer app's, which the inbox links
-- to the portal) and its approved name, else its slug, as the title. A newer
-- notice of the same kind about the same game replaces the older one, and is
-- inserted anew so that it is pushed again.
CREATE OR REPLACE FUNCTION private.arcade_notify(target_app uuid, notice_kind text)
RETURNS void LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  recipient uuid;
  title text;
begin
  select a.profile_id, coalesce(l.name, a.slug)
    into recipient, title
    from public.arcade_apps a
    left join public.arcade_listings l on l.id = a.approved_listing_id
   where a.id = target_app;
  if recipient is null then
    return;
  end if;
  delete from public.notifications n
   where n.recipient_id = recipient and n.actor_id is null
     and n.kind = notice_kind and n.target_id = target_app;
  insert into public.notifications (recipient_id, actor_id, kind, target_id, target_title)
  values (recipient, null, notice_kind, target_app, title);
end;
$$;

-- Tells a developer their game is back (`arcade_app_restored`) only when it
-- is: playable again as far as the game itself goes (private.arcade_live_ready:
-- listed, live, no kill switch of its own, its origin and host still good)
-- and the developer not banned. Clearing a flag on a suspended game, or
-- restoring one a flag still holds, says nothing. A global kill is uloggd's
-- own outage and tells nobody either way. Answers whether it told them.
CREATE OR REPLACE FUNCTION private.arcade_notify_restored(app public.arcade_apps)
RETURNS boolean LANGUAGE plpgsql SET search_path = ''
AS $$
begin
  if not private.arcade_live_ready(app)
     or (app.profile_id is not null and private.arcade_profile_banned(app.profile_id)) then
    return false;
  end if;
  perform private.arcade_notify(app.id, 'arcade_app_restored');
  return true;
end;
$$;

-- An audit line about a game, under the caller's name and against its
-- developer, with the game as its content (`kind` and `content_id`, which
-- the audit log and an ARCADE_APP case's history read).
CREATE OR REPLACE FUNCTION private.arcade_audit(action_name text, app public.arcade_apps, reason text, details jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = ''
AS $$
declare
  line uuid;
begin
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (
    private.current_profile_id(), app.profile_id, action_name,
    left(nullif(btrim(coalesce(reason, '')), ''), 1000),
    jsonb_build_object('kind', 'ARCADE_APP', 'content_id', app.id, 'slug', app.slug)
      || coalesce(details, '{}'::jsonb)
  )
  returning id into line;
  return line;
end;
$$;

-- A game's timeline as staff read it: who did what (by handle), newest
-- first.
CREATE OR REPLACE FUNCTION private.arcade_timeline(target_app uuid, max_rows integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', e.kind, 'at', e.at, 'release_id', e.release_id,
      'actor', p.username, 'metadata', e.metadata
    ) order by e.at desc, e.id desc), '[]'::jsonb)
  from (
    select x.* from public.arcade_app_events x
     where x.app_id = target_app
     order by x.at desc, x.id desc
     limit greatest(1, coalesce(max_rows, 50))
  ) e
  left join public.profiles p on p.id = e.actor_id
$$;

-- The origins a check saw the entry use (scripts, frames, forms, connection
-- hints, known trackers), the game's own left out, for setting beside the
-- ones the release declares. Signals, not verdicts.
CREATE OR REPLACE FUNCTION private.arcade_detected_origins(c public.arcade_url_checks, own_origin text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select coalesce(jsonb_agg(d.value order by d.value), '[]'::jsonb)
    from (
      select distinct e.value
        from unnest(array['script_origins', 'frame_origins', 'form_actions', 'connect_hints', 'tracker_origins']) as k(key)
        cross join lateral jsonb_array_elements_text(
          case when jsonb_typeof(c.signals -> k.key) = 'array' then c.signals -> k.key else '[]'::jsonb end
        ) as e(value)
       where e.value is distinct from own_origin
       limit 100
    ) d
$$;

-- The settings as the access view and set_arcade_settings answer them.
CREATE OR REPLACE FUNCTION private.arcade_settings_json()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'require_staff_passkey', s.require_staff_passkey,
    'min_player_age', s.min_player_age,
    'terms_version', s.terms_version,
    'consent_version', s.consent_version
  )
  from private.arcade_settings s where s.id
$$;

-- `<microseconds>_<uuid>`, as arcade_directory's cursor.
CREATE OR REPLACE FUNCTION private.arcade_cursor(after_cursor text, OUT after_at timestamptz, OUT after_id uuid)
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
begin
  if after_cursor is null then
    return;
  end if;
  if after_cursor !~ '^[0-9]{1,19}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'cursor';
  end if;
  after_at := timestamptz 'epoch' + split_part(after_cursor, '_', 1)::bigint * interval '1 microsecond';
  after_id := split_part(after_cursor, '_', 2)::uuid;
end;
$$;

REVOKE ALL ON FUNCTION
  private.arcade_staff_caller(boolean), private.arcade_require_passkey(),
  private.arcade_require_admin(uuid), private.arcade_lock_app(uuid),
  private.arcade_review_reasons(), private.arcade_checklist_keys(),
  private.arcade_clean_reasons(text[], boolean), private.arcade_clean_checklist(jsonb, boolean),
  private.arcade_clean_note(text, text, integer), private.arcade_display_listing(uuid),
  private.arcade_active_claim(text, uuid), private.arcade_held_claim(text, uuid, uuid),
  private.arcade_played_seconds(public.arcade_reviews), private.arcade_fingerprint(public.arcade_url_checks),
  private.arcade_provider_changed(public.arcade_url_checks, jsonb),
  private.arcade_notify(uuid, text), private.arcade_notify_restored(public.arcade_apps),
  private.arcade_audit(text, public.arcade_apps, text, jsonb),
  private.arcade_timeline(uuid, integer), private.arcade_detected_origins(public.arcade_url_checks, text),
  private.arcade_settings_json(), private.arcade_cursor(text)
FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 3b. The readers (staff; the access view ADMIN only).
-- ---------------------------------------------------------------------------

-- One queue row (ArcadeQueueItem).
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
    )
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
 * The review queue (ArcadeQueuePage), oldest first, paged by a cursor of
 * the last item. `pending`: releases and listing revisions waiting for
 * review; `rereview`: games a re-review was asked for, by hand or by a
 * provider change; `mine`: whatever the caller holds a claim on. A game of
 * the caller's own is never offered to them. Staff only.
 */
CREATE OR REPLACE FUNCTION public.arcade_review_queue(queue_kind text, after_cursor text, page_size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  wanted integer := greatest(1, least(coalesce(page_size, 50), 100));
  after_at timestamptz;
  after_id uuid;
  items jsonb;
  last_key text;
  more boolean;
begin
  if queue_kind is null or queue_kind not in ('pending', 'mine', 'rereview') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'queue';
  end if;
  select c.after_at, c.after_id into after_at, after_id from private.arcade_cursor(after_cursor) c;

  with waiting as (
    select 'release'::text as item_kind, r.id as item_id, r.app_id, r.submitted_at as queued_at
      from public.arcade_releases r
      join public.arcade_apps a on a.id = r.app_id
     where r.status in ('submitted', 'in_review') and a.status <> 'removed'
    union all
    select 'listing'::text, l.id, l.app_id, l.submitted_at
      from public.arcade_listings l
      join public.arcade_apps a on a.id = l.app_id
     where l.status in ('submitted', 'in_review') and a.status <> 'removed'
    union all
    select 'rereview'::text, a.id, a.id, a.rereview_requested_at
      from public.arcade_apps a
     where a.rereview_requested_at is not null
       and a.live_release_id is not null
       and a.status in ('draft', 'listed', 'hidden')
  ), page as (
    select w.*, held.reviewer_id as holder, held.claimed_until as held_until
      from waiting w
      join public.arcade_apps a on a.id = w.app_id
      left join lateral (
        select v.reviewer_id, v.claimed_until
          from public.arcade_reviews v
         where v.kind = w.item_kind
           and v.decided_at is null
           and v.claimed_until > now()
           and case w.item_kind
             when 'release' then v.release_id = w.item_id
             when 'listing' then v.listing_id = w.item_id
             else v.app_id = w.item_id
           end
         order by v.claimed_at desc
         limit 1
      ) held on true
     where case queue_kind
         when 'pending' then w.item_kind in ('release', 'listing') and a.profile_id is distinct from caller
         when 'rereview' then w.item_kind = 'rereview' and a.profile_id is distinct from caller
         else held.reviewer_id = caller
       end
       and w.queued_at is not null
       and (after_at is null or (w.queued_at, w.item_id) > (after_at, after_id))
     order by w.queued_at, w.item_id
     limit wanted + 1
  ), numbered as (
    select p.*, row_number() over (order by p.queued_at, p.item_id) as n from page p
  )
  select
    coalesce(jsonb_agg(private.arcade_queue_item(
      n.item_kind, n.item_id, n.app_id, n.queued_at, n.holder, n.held_until, caller
    ) order by n.n) filter (where n.n <= wanted), '[]'::jsonb),
    max(case when n.n = wanted then
      (floor(extract(epoch from n.queued_at) * 1000000))::bigint::text || '_' || n.item_id::text end),
    count(*) > wanted
    into items, last_key, more
    from numbered n;
  return jsonb_build_object('data', items, 'next', case when more then last_key end);
end;
$$;

/**
 * One review item in full (ArcadeReviewItem), or null when there is no
 * such release, listing or app: `release` by release id (any status, the
 * live one included), `listing` by listing id, `rereview` by app id (its live
 * release). The checks are the release's ten newest completed ones, newest
 * first; the detected origins come from the newest. A claim shows its
 * persona and played seconds; another reviewer's persona is never shown.
 * Staff only.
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
      'played_seconds', private.arcade_played_seconds(claim)
    ) end,
    'timeline', private.arcade_timeline(the_app.id, 50)
  );
end;
$$;

-- One published game (ArcadePublishedItem).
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
    'timeline', private.arcade_timeline(app.id, 10)
  )
$$;

/**
 * The published games (ArcadePublishedPage): every game with a live
 * release or a listed, hidden or suspended status, newest listing first,
 * paged by a cursor of the last item. `search` matches the slug or the
 * approved name, or is an app id. Staff only.
 */
CREATE OR REPLACE FUNCTION public.arcade_published(search text, after_cursor text, page_size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  wanted integer := greatest(1, least(coalesce(page_size, 50), 100));
  needle text := nullif(btrim(left(coalesce(search, ''), 80)), '');
  exact uuid;
  after_at timestamptz;
  after_id uuid;
  items jsonb;
  last_key text;
  more boolean;
begin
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
  return jsonb_build_object('data', items, 'next', case when more then last_key end);
end;
$$;

/**
 * Where one game stands for a staff action about to be taken: `{status,
 * flagged}` (its own kill switch). The staff route reads it before
 * moderate_arcade_app or set_arcade_flag and emails the developer only when
 * the action changed something; the functions themselves write nothing on
 * an action that changes nothing. Null for an id with no game. Staff only.
 */
CREATE OR REPLACE FUNCTION public.arcade_app_moderation_state(target_app uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
begin
  perform private.arcade_staff_caller(false);
  return (
    select jsonb_build_object(
      'status', a.status,
      'flagged', exists (
        select 1 from private.arcade_flags f where f.app_id = a.id and f.cleared_at is null
      )
    )
    from public.arcade_apps a
    where a.id = target_app
  );
end;
$$;

/**
 * The Acesso tab (ArcadeAccessOverview): publishers, reviewers, the host
 * denylist, the settings and whether the global kill is on. ADMIN only. A
 * denylist entry is deleted when it is lifted, so every one listed is
 * active.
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
    'settings', private.arcade_settings_json(),
    'global_kill', exists (
      select 1 from private.arcade_flags f where f.level = 'global' and f.cleared_at is null
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4a. Claims and staff checks.
-- ---------------------------------------------------------------------------

/**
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
 * Gives a claim back: the caller's own open claim on the item ends now, its
 * review launches close, and the item waits in the queue again. Nothing
 * held by the caller is nothing to do.
 */
CREATE OR REPLACE FUNCTION public.release_arcade_review(item_kind text, target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  caller uuid := private.arcade_staff_caller(false);
  app_id uuid;
  held public.arcade_reviews;
begin
  if item_kind is null or item_kind not in ('release', 'listing', 'rereview') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'item_kind';
  end if;
  app_id := case item_kind
    when 'release' then (select r.app_id from public.arcade_releases r where r.id = target)
    when 'listing' then (select l.app_id from public.arcade_listings l where l.id = target)
    else target
  end;
  if app_id is null or not exists (select 1 from public.arcade_apps a where a.id = app_id) then
    return;
  end if;
  perform private.arcade_lock_app(app_id);
  begin
    held := private.arcade_held_claim(item_kind, target, caller);
  exception when sqlstate '42501' then
    return;
  end;
  update public.arcade_reviews v set claimed_until = now() where v.id = held.id;
  if item_kind = 'release' then
    update public.arcade_releases r
       set status = 'submitted', review_claimed_by = null, review_claimed_until = null, updated_at = now()
     where r.id = target and r.status = 'in_review' and r.review_claimed_by = caller;
  elsif item_kind = 'listing' then
    update public.arcade_listings l set status = 'submitted', updated_at = now()
     where l.id = target and l.status = 'in_review';
  end if;
end;
$$;

/**
 * Starts a check of a release's URL for staff (3.3): `approval`, the fresh
 * check an approval names, only by the named reviewer holding the claim on
 * that release (a release review, or a re-review of the live release); or
 * `staff` (Verificar agora), by any staff member. Never on one's own game.
 * The URL comes from the release; the backend completes the check as any
 * other. 20 checks per staff member per game per day, the owner's allowance.
 */
CREATE OR REPLACE FUNCTION public.begin_arcade_staff_check(target_app uuid, target_release uuid, check_kind text)
RETURNS TABLE (
  check_id uuid, check_token uuid, url text, origin text, data_events_url text,
  third_party_origins text[]
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(begin_arcade_staff_check.check_kind = 'approval');
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  started public.arcade_url_checks;
begin
  if begin_arcade_staff_check.check_kind is null
     or begin_arcade_staff_check.check_kind not in ('approval', 'staff') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'check_kind';
  end if;
  select a.* into the_app from public.arcade_apps a where a.id = target_app;
  if not found then
    raise exception 'app_not_found' using errcode = 'P0002';
  end if;
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  select r.* into the_release from public.arcade_releases r
   where r.id = target_release and r.app_id = the_app.id;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  if begin_arcade_staff_check.check_kind = 'approval' then
    if not exists (
      select 1 from public.arcade_reviews v
       where v.reviewer_id = caller and v.decided_at is null and v.claimed_until > now()
         and v.kind in ('release', 'rereview') and v.release_id = the_release.id
    ) then
      raise exception 'claim_required' using errcode = '42501';
    end if;
    -- A host denied since submission cannot be approved; a staff check of
    -- one still runs, as evidence.
    if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
      raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
    end if;
  end if;
  perform private.claim_rate_limit('arcade_check:' || the_app.id::text, 20, interval '1 day');

  insert into public.arcade_url_checks (
    app_id, release_id, requested_by, kind, url, origin, data_events_url, pending_until
  )
  values (
    the_app.id, the_release.id, caller, begin_arcade_staff_check.check_kind,
    the_release.entry_url, the_release.entry_origin, the_release.data_events_url,
    now() + interval '5 minutes'
  )
  returning * into started;
  return query select started.id, started.check_token, started.url, started.origin,
    started.data_events_url, private.arcade_third_party_origins(the_release.third_parties);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4b. Decisions.
-- ---------------------------------------------------------------------------

/**
 * Decides a release under the caller's claim. `approved` needs a passkey
 * session, every checklist line, 180 seconds of the persona's play under
 * the claim, and `passing_check`: a passing `approval` check of this
 * release the caller began through begin_arcade_staff_check, completed in
 * the last ten minutes (`check_required`, `check_failed`, `check_stale`),
 * with the origin still the game's and its host not denied. Approval
 * records that check, the entry hash it saw and the network fingerprint
 * (3.4). `rejected` needs at least one canned reason, and no passkey.
 */
CREATE OR REPLACE FUNCTION public.decide_arcade_release(
  target_release uuid,
  decision text,
  reasons text[],
  note_to_developer text,
  staff_note text,
  checklist jsonb,
  passing_check uuid
)
RETURNS public.arcade_reviews LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(true);
  wanted text := decide_arcade_release.decision;
  app_id uuid;
  the_app public.arcade_apps;
  the_release public.arcade_releases;
  claim public.arcade_reviews;
  the_check public.arcade_url_checks;
  clean_reasons text[];
  clean_checklist jsonb;
  developer_note text;
  internal_note text;
  decided public.arcade_reviews;
begin
  if wanted is null or wanted not in ('approved', 'rejected') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'decision';
  end if;
  select r.app_id into app_id from public.arcade_releases r where r.id = target_release;
  if not found then
    raise exception 'release_not_found' using errcode = 'P0002';
  end if;
  the_app := private.arcade_lock_app(app_id);
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  if wanted = 'approved' then
    perform private.arcade_require_passkey();
  end if;
  select r.* into the_release from public.arcade_releases r where r.id = target_release for update;
  if the_release.status not in ('submitted', 'in_review') then
    raise exception 'release_locked' using errcode = '55006';
  end if;
  claim := private.arcade_held_claim('release', the_release.id, caller);

  clean_reasons := private.arcade_clean_reasons(decide_arcade_release.reasons, wanted = 'rejected');
  clean_checklist := private.arcade_clean_checklist(decide_arcade_release.checklist, wanted = 'approved');
  developer_note := private.arcade_clean_note(decide_arcade_release.note_to_developer, 'note_to_developer', 2000);
  internal_note := private.arcade_clean_note(decide_arcade_release.staff_note, 'staff_note', 2000);

  if wanted = 'approved' then
    if private.arcade_played_seconds(claim) < 180 then
      raise exception 'play_time_required' using errcode = '42501';
    end if;
    the_check := private.arcade_fresh_check(passing_check, the_release.id, 'approval');
    if the_check.requested_by is distinct from caller then
      raise exception 'check_required' using errcode = '55006';
    end if;
    if not private.arcade_origin_held(the_release.entry_origin, the_app.id) then
      raise exception 'origin_in_use' using errcode = '55006';
    end if;
    if private.arcade_host_denied(private.arcade_origin_host(the_release.entry_origin)) then
      raise exception 'url_denied' using errcode = '22023', detail = 'entry_url';
    end if;
    update public.arcade_releases r
       set status = 'approved', decided_at = now(), approved_at = now(),
           approved_check_id = the_check.id,
           approved_entry_sha256 = the_check.entry_sha256,
           approved_fingerprint = private.arcade_fingerprint(the_check),
           review_claimed_by = null, review_claimed_until = null, updated_at = now()
     where r.id = the_release.id;
  else
    update public.arcade_releases r
       set status = 'rejected', decided_at = now(),
           review_claimed_by = null, review_claimed_until = null, updated_at = now()
     where r.id = the_release.id;
  end if;

  update public.arcade_reviews v
     set decision = wanted, reasons = case when wanted = 'rejected' then clean_reasons else '{}'::text[] end,
         note_to_developer = developer_note, staff_note = internal_note,
         checklist = clean_checklist, check_id = the_check.id, decided_at = now()
   where v.id = claim.id
  returning v.* into decided;

  insert into public.arcade_app_events (app_id, kind, actor_id, release_id, metadata)
  values (
    the_app.id, wanted, caller, the_release.id,
    jsonb_build_object('review_id', decided.id, 'number', the_release.number)
      || case when wanted = 'approved' then jsonb_build_object('check_id', the_check.id)
         else jsonb_build_object('reasons', to_jsonb(decided.reasons)) end
  );
  perform private.arcade_audit(
    case when wanted = 'approved' then 'ARCADE_RELEASE_APPROVED' else 'ARCADE_RELEASE_REJECTED' end,
    the_app, array_to_string(decided.reasons, ', '),
    jsonb_build_object('release_id', the_release.id, 'number', the_release.number,
      'review_id', decided.id, 'reasons', to_jsonb(decided.reasons), 'check_id', the_check.id)
  );
  perform private.arcade_notify(the_app.id, 'arcade_release_decided');
  return decided;
end;
$$;

/**
 * Decides a listing revision under the caller's claim. There is nothing to
 * play, so `approved` needs only the passkey session: the revision becomes
 * the store page (the one before it superseded), its rating replaces any
 * pending increase, and a game whose release is live but that had no
 * approved page is listed. `rejected` needs a canned reason; a rating
 * increase the revision declared stays in force.
 */
CREATE OR REPLACE FUNCTION public.decide_arcade_listing(
  target_listing uuid,
  decision text,
  reasons text[],
  note_to_developer text,
  staff_note text
)
RETURNS public.arcade_reviews LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(true);
  wanted text := decide_arcade_listing.decision;
  app_id uuid;
  the_app public.arcade_apps;
  the_listing public.arcade_listings;
  claim public.arcade_reviews;
  clean_reasons text[];
  developer_note text;
  internal_note text;
  decided public.arcade_reviews;
begin
  if wanted is null or wanted not in ('approved', 'rejected') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'decision';
  end if;
  select l.app_id into app_id from public.arcade_listings l where l.id = target_listing;
  if not found then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;
  the_app := private.arcade_lock_app(app_id);
  if the_app.status = 'removed' then
    raise exception 'app_not_found' using errcode = 'P0002', detail = 'removed';
  end if;
  if the_app.profile_id is not distinct from caller then
    raise exception 'own_app' using errcode = '42501';
  end if;
  if wanted = 'approved' then
    perform private.arcade_require_passkey();
  end if;
  select l.* into the_listing from public.arcade_listings l where l.id = target_listing for update;
  if the_listing.status not in ('submitted', 'in_review') then
    raise exception 'listing_locked' using errcode = '55006';
  end if;
  claim := private.arcade_held_claim('listing', the_listing.id, caller);
  clean_reasons := private.arcade_clean_reasons(decide_arcade_listing.reasons, wanted = 'rejected');
  developer_note := private.arcade_clean_note(decide_arcade_listing.note_to_developer, 'note_to_developer', 2000);
  internal_note := private.arcade_clean_note(decide_arcade_listing.staff_note, 'staff_note', 2000);

  if wanted = 'approved' then
    update public.arcade_listings l
       set status = 'superseded', updated_at = now()
     where l.id = the_app.approved_listing_id and l.id <> the_listing.id;
    update public.arcade_listings l
       set status = 'approved', decided_at = now(), updated_at = now()
     where l.id = the_listing.id;
    update public.arcade_apps a
       set approved_listing_id = the_listing.id,
           age_rating_floor = null,
           status = case when a.status = 'draft' and a.live_release_id is not null then 'listed' else a.status end,
           listed_at = case when a.status = 'draft' and a.live_release_id is not null
             then coalesce(a.listed_at, now()) else a.listed_at end,
           updated_at = now()
     where a.id = the_app.id;
  else
    update public.arcade_listings l
       set status = 'rejected', decided_at = now(), updated_at = now()
     where l.id = the_listing.id;
  end if;

  update public.arcade_reviews v
     set decision = wanted, reasons = case when wanted = 'rejected' then clean_reasons else '{}'::text[] end,
         note_to_developer = developer_note, staff_note = internal_note, decided_at = now()
   where v.id = claim.id
  returning v.* into decided;

  insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
  values (
    the_app.id, case when wanted = 'approved' then 'listing_approved' else 'listing_rejected' end, caller,
    jsonb_build_object('review_id', decided.id, 'listing_id', the_listing.id, 'number', the_listing.number,
      'reasons', to_jsonb(decided.reasons))
  );
  perform private.arcade_audit(
    case when wanted = 'approved' then 'ARCADE_LISTING_APPROVED' else 'ARCADE_LISTING_REJECTED' end,
    the_app, array_to_string(decided.reasons, ', '),
    jsonb_build_object('listing_id', the_listing.id, 'number', the_listing.number,
      'review_id', decided.id, 'reasons', to_jsonb(decided.reasons))
  );
  perform private.arcade_notify(the_app.id, 'arcade_listing_decided');
  return decided;
end;
$$;

/**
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
            jsonb_build_object('review_id', decided.id, 'check_id', newest.id, 'relisted', relisted));
    perform private.arcade_audit('ARCADE_REREVIEW_PASSED', the_app, null,
      jsonb_build_object('release_id', live.id, 'review_id', decided.id, 'check_id', newest.id,
        'relisted', relisted));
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
              'reason', developer_note));
    perform private.arcade_audit('ARCADE_APP_SUSPENDED', the_app, array_to_string(decided.reasons, ', '),
      jsonb_build_object('release_id', live.id, 'review_id', decided.id, 'rereview', true,
        'reasons', to_jsonb(decided.reasons)));
    perform private.arcade_notify(the_app.id, 'arcade_app_suspended');
  end if;
  return decided;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The game, the kill switch, access and settings.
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
 *
 * Suspending a suspended game or restoring one that is not suspended
 * changes nothing and writes nothing (the named reports are still
 * resolved, as answered by an action that found nothing to change).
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
begin
  if app_action is null or app_action not in ('suspend', 'restore', 'schedule_rereview') then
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
  if app_action = 'restore' then
    perform private.arcade_require_passkey();
  end if;
  details := jsonb_build_object('note', clean_note);

  if app_action = 'suspend' then
    if the_app.status <> 'suspended' then
      update public.arcade_apps a
         set status = 'suspended', hidden_reason = null, updated_at = now()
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

/**
 * The kill switch (10.5). `app`: one game stops for live and test plays (a
 * reviewer can still open it), by any staff member, never on their own
 * game; the developer is told, as for a suspension (not again when the game
 * is suspended already), and told it is back when the flag clears only if
 * players can open it again. `global`: every game stops, ADMIN only.
 * Setting a flag never needs a passkey; clearing one does. Setting an
 * active flag again or clearing none changes nothing and writes nothing.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_flag(flag_level text, target_app uuid, active boolean, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(false);
  the_app public.arcade_apps;
  clean_reason text := private.arcade_clean_note(set_arcade_flag.reason, 'reason', 1000);
  touched integer;
begin
  if flag_level is null or flag_level not in ('global', 'app') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'level';
  end if;
  if set_arcade_flag.active is null then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'active';
  end if;
  if flag_level = 'global' then
    perform private.arcade_require_admin(caller);
    if target_app is not null then
      raise exception 'fields_invalid' using errcode = '22023', detail = 'app_id';
    end if;
    -- One global flag at a time: two admins at once take turns here.
    perform pg_advisory_xact_lock(hashtextextended('arcade_global_flag', 0));
  else
    if target_app is null then
      raise exception 'fields_invalid' using errcode = '22023', detail = 'app_id';
    end if;
    the_app := private.arcade_lock_app(target_app);
    if the_app.profile_id is not distinct from caller then
      raise exception 'own_app' using errcode = '42501';
    end if;
  end if;
  if not set_arcade_flag.active then
    perform private.arcade_require_passkey();
  end if;

  if set_arcade_flag.active then
    if exists (
      select 1 from private.arcade_flags f
       where f.level = flag_level and f.app_id is not distinct from the_app.id and f.cleared_at is null
    ) then
      return;
    end if;
    insert into private.arcade_flags (level, app_id, reason, set_by)
    values (flag_level, the_app.id, coalesce(clean_reason, 'kill switch'), caller);
  else
    update private.arcade_flags f
       set cleared_at = now(), cleared_by = caller
     where f.level = flag_level and f.app_id is not distinct from the_app.id and f.cleared_at is null;
    get diagnostics touched = row_count;
    if touched = 0 then
      return;
    end if;
  end if;

  if flag_level = 'app' then
    insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
    values (the_app.id, case when set_arcade_flag.active then 'flagged' else 'unflagged' end, caller,
            jsonb_build_object('reason', clean_reason));
    perform private.arcade_audit(
      case when set_arcade_flag.active then 'ARCADE_FLAG_SET' else 'ARCADE_FLAG_CLEARED' end,
      the_app, clean_reason, jsonb_build_object('level', 'app'));
    if set_arcade_flag.active then
      if the_app.status <> 'suspended' then
        perform private.arcade_notify(the_app.id, 'arcade_app_suspended');
      end if;
    else
      perform private.arcade_notify_restored(the_app);
    end if;
  else
    insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
    values (caller, null,
            case when set_arcade_flag.active then 'ARCADE_FLAG_SET' else 'ARCADE_FLAG_CLEARED' end,
            clean_reason, jsonb_build_object('level', 'global'));
  end if;
end;
$$;

/**
 * Who may publish (the preview allowlist) and who may review (named
 * reviewers, who must be MODERATOR or ADMIN when named). ADMIN only, on a
 * passkey session.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_access(access_kind text, target_profile uuid, allowed boolean, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(false);
  clean_note text := private.arcade_clean_note(set_arcade_access.note, 'note', 1000);
  target_role text;
  touched integer;
begin
  perform private.arcade_require_admin(caller);
  perform private.arcade_require_passkey();
  if access_kind is null or access_kind not in ('publisher', 'reviewer') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'kind';
  end if;
  if set_arcade_access.allowed is null then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'allowed';
  end if;
  select p.role::text into target_role from public.profiles p where p.id = target_profile for key share;
  if not found then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'profile_id';
  end if;
  if access_kind = 'reviewer' and set_arcade_access.allowed and target_role not in ('MODERATOR', 'ADMIN') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'role';
  end if;

  if access_kind = 'publisher' then
    if set_arcade_access.allowed then
      insert into private.arcade_publishers as x (profile_id, note, added_by)
      values (target_profile, clean_note, caller)
      on conflict (profile_id) do update set note = excluded.note
        where x.note is distinct from excluded.note;
    else
      delete from private.arcade_publishers x where x.profile_id = target_profile;
    end if;
  else
    if set_arcade_access.allowed then
      insert into private.arcade_reviewers as x (profile_id, note, added_by)
      values (target_profile, clean_note, caller)
      on conflict (profile_id) do update set note = excluded.note
        where x.note is distinct from excluded.note;
    else
      delete from private.arcade_reviewers x where x.profile_id = target_profile;
    end if;
  end if;
  get diagnostics touched = row_count;
  if touched = 0 then
    return;
  end if;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, target_profile, 'ARCADE_ACCESS_CHANGED', clean_note,
          jsonb_build_object('access', access_kind, 'allowed', set_arcade_access.allowed));
end;
$$;

/**
 * Adds a host to the denylist (an exact host, or `*.suffix`), by any staff
 * member at once, or lifts one, ADMIN only on a passkey session. Every
 * launch, check and make-live reads the list.
 */
CREATE OR REPLACE FUNCTION public.set_arcade_host_denylist(host_pattern text, active boolean, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
declare
  caller uuid := private.arcade_staff_caller(false);
  clean_pattern text := lower(btrim(coalesce(host_pattern, '')));
  clean_reason text := private.arcade_clean_note(set_arcade_host_denylist.reason, 'reason', 1000);
  touched integer;
begin
  if clean_pattern !~ '^(\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'
     or char_length(clean_pattern) > 255 then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'pattern';
  end if;
  if set_arcade_host_denylist.active is null then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'active';
  end if;
  if set_arcade_host_denylist.active then
    insert into private.arcade_host_denylist (pattern, reason, added_by)
    values (clean_pattern, coalesce(clean_reason, 'denied by staff'), caller)
    on conflict (pattern) do nothing;
  else
    perform private.arcade_require_admin(caller);
    perform private.arcade_require_passkey();
    delete from private.arcade_host_denylist d where d.pattern = clean_pattern;
  end if;
  get diagnostics touched = row_count;
  if touched = 0 then
    return;
  end if;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, null, 'ARCADE_ACCESS_CHANGED', clean_reason,
          jsonb_build_object('access', 'denylist', 'pattern', clean_pattern,
            'allowed', not set_arcade_host_denylist.active));
end;
$$;

/**
 * Changes the Arcade settings (`require_staff_passkey`, `min_player_age`
 * 12 to 18), ADMIN only on a passkey session. Answers the settings as they
 * now are. The terms and consent versions are not settings: each names a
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
     where k.key not in ('require_staff_passkey', 'min_player_age')
     order by k.key
     limit 1
  );
  bad := coalesce(bad, case
    when changes ? 'require_staff_passkey' and jsonb_typeof(changes -> 'require_staff_passkey') <> 'boolean'
      then 'require_staff_passkey'
    when changes ? 'min_player_age'
      and coalesce(private.arcade_json_int(changes -> 'min_player_age') not between 12 and 18, true)
      then 'min_player_age'
  end);
  if bad is not null then
    raise exception 'fields_invalid' using errcode = '22023', detail = bad;
  end if;
  update private.arcade_settings s
     set require_staff_passkey = coalesce(private.arcade_json_bool(changes -> 'require_staff_passkey'), s.require_staff_passkey),
         min_player_age = coalesce(private.arcade_json_int(changes -> 'min_player_age')::smallint, s.min_player_age),
         updated_at = now(), updated_by = caller
   where s.id;
  insert into public.moderation_actions (moderator_id, target_profile_id, action, reason, metadata)
  values (caller, null, 'ARCADE_ACCESS_CHANGED', null,
          jsonb_build_object('access', 'settings', 'changes', changes));
  return private.arcade_settings_json();
end;
$$;

-- ---------------------------------------------------------------------------
-- 6a. Reports about a game.
-- ---------------------------------------------------------------------------

-- Where an ARCADE_APP report was made from (10.4): the reporter's own play
-- (none from the store page), the release and origin it framed, and the
-- game's newest completed check of that release at that moment. Kept with
-- its report; read by the case readers only.
CREATE TABLE IF NOT EXISTS private.arcade_report_context (
  report_id uuid PRIMARY KEY REFERENCES public.reports(id) ON DELETE CASCADE,
  app_id uuid NOT NULL,
  instance_id uuid,
  release_id uuid,
  origin text,
  check_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.arcade_report_context ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arcade_report_context
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- One open report per reporter and game, as every other kind has.
CREATE UNIQUE INDEX IF NOT EXISTS reports_one_open_arcade_app_idx
  ON public.reports (reporter_id, content_id)
  WHERE content_type = 'ARCADE_APP' AND status IN ('OPEN', 'REVIEWING');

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
  return filed;
end;
$$;

-- A report's play context as the console reads it (ArcadePlayContext).
CREATE OR REPLACE FUNCTION private.arcade_report_play(target_report uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  select jsonb_build_object(
    'instance_id', x.instance_id,
    'release_id', x.release_id,
    'release_number', r.number,
    'origin', x.origin,
    'check', case when c.id is null then null else jsonb_build_object(
      'id', c.id,
      'passed', coalesce(c.passed, false),
      'checked_at', coalesce(c.completed_at, c.created_at),
      'changed_since_approval', coalesce(
        r.approved_entry_sha256 is not null and c.entry_sha256 is not null
        and c.entry_sha256 <> r.approved_entry_sha256, false)
    ) end
  )
  from private.arcade_report_context x
  left join public.arcade_releases r on r.id = x.release_id
  left join public.arcade_url_checks c on c.id = x.check_id
  where x.report_id = target_report
$$;
REVOKE ALL ON FUNCTION private.arcade_report_play(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 6b. The case readers, taught ARCADE_APP. Each is 0124's (or, for the
-- target, the content ref and the account content, the version 0124 left in
-- place) with an ARCADE_APP branch and nothing else changed, except that
-- SCAM now weighs 90.
-- ---------------------------------------------------------------------------

-- SCAM, new with Arcade, waits right after what cannot wait: above every
-- other reason, below CHILD_SAFETY, SELF_HARM and VIOLENCE, so a scam case
-- is always at least `high` and sorts before any non-critical case of equal
-- volume, history and age. SEXUAL_CONTENT keeps 0124's 50, for games as
-- for everything else: raising it would reorder the profile, review and
-- comment cases this file keeps exactly as 0124 left them. Of the reasons
-- arcade.md 10.4 puts first, CHILD_SAFETY is critical and SCAM weighs 90.
CREATE OR REPLACE FUNCTION private.moderation_reason_weight(reason text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  select case reason
    when 'CHILD_SAFETY' then 100
    when 'SELF_HARM' then 100
    when 'VIOLENCE' then 100
    when 'SCAM' then 90
    when 'HATE_SPEECH' then 50
    when 'SEXUAL_CONTENT' then 50
    when 'HARASSMENT' then 45
    when 'PRIVACY' then 45
    when 'IMPERSONATION' then 35
    when 'SPAM' then 25
    when 'SPOILER' then 5
    else 20
  end
$$;
REVOKE ALL ON FUNCTION private.moderation_reason_weight(text) FROM PUBLIC;

-- A game as a report's target: its approved name (`title`) and tagline,
-- slug, approved icon, the live release's entry URL, its status, and its
-- developer as a party. A removed game is `deleted`; a pruned one no longer
-- exists.
CREATE OR REPLACE FUNCTION private.moderation_report_target(report_kind text, report_content uuid, report_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case coalesce(report_kind, 'PROFILE')
    when 'PROFILE' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE', 'id', p.id, 'exists', true,
          'title', p.display_name, 'excerpt', left(p.bio, 500), 'username', p.username,
          'avatar_url', p.avatar_url, 'banner_url', p.banner_url,
          'owner', private.moderation_party(p.id))
         from public.profiles p where p.id = report_account),
      jsonb_build_object('kind', 'PROFILE', 'id', report_account, 'exists', false))
    when 'REVIEW' then coalesce(
      (select jsonb_build_object('kind', 'REVIEW', 'id', r.id, 'public_id', r.public_id,
          'exists', true, 'deleted', false, 'title', r.title, 'excerpt', left(r.content, 500),
          'rating', r.rating, 'rating_mode', r.rating_mode, 'recommended', r.recommended,
          'contains_spoilers', r.contains_spoilers, 'visibility', r.visibility,
          'igdb_id', r.igdb_id, 'game_slug', r.game_slug, 'created_at', r.created_at,
          'owner', private.moderation_party(r.profile_id))
         from public.reviews r where r.id = report_content),
      jsonb_build_object('kind', 'REVIEW', 'id', report_content, 'exists', false))
    when 'DIARY' then coalesce(
      (select jsonb_build_object('kind', 'DIARY', 'id', d.id, 'public_id', d.public_id,
          'exists', true, 'deleted', false, 'title', null, 'excerpt', left(d.note, 500),
          'played_on', d.played_on, 'minutes', d.minutes,
          'contains_spoilers', d.contains_spoilers, 'sensitive', d.sensitive,
          'visibility', d.visibility, 'igdb_id', d.igdb_id, 'game_slug', d.game_slug,
          'created_at', d.created_at, 'owner', private.moderation_party(d.profile_id))
         from public.diary_entries d where d.id = report_content),
      jsonb_build_object('kind', 'DIARY', 'id', report_content, 'exists', false))
    when 'LIST' then coalesce(
      (select jsonb_build_object('kind', 'LIST', 'id', l.id, 'public_id', l.public_id,
          'exists', true, 'deleted', false, 'title', l.name, 'excerpt', left(l.description, 500),
          'list_kind', l.kind, 'ranked', l.ranked, 'visibility', l.visibility,
          'item_count', case when l.kind = 'TIERLIST'
            then (select count(*) from public.tierlist_items t where t.list_id = l.id)
            else (select count(*) from public.game_list_items i where i.list_id = l.id) end,
          'created_at', l.created_at, 'owner', private.moderation_party(l.profile_id))
         from public.game_lists l where l.id = report_content),
      jsonb_build_object('kind', 'LIST', 'id', report_content, 'exists', false))
    when 'SCREENSHOT' then coalesce(
      (select jsonb_build_object('kind', 'SCREENSHOT', 'id', s.id, 'public_id', s.public_id,
          'exists', true, 'deleted', s.deleted_at is not null, 'deleted_at', s.deleted_at,
          'title', null, 'excerpt', s.description, 'image_url', s.image_url,
          'width', s.width, 'height', s.height, 'contains_spoilers', s.contains_spoilers,
          'sensitive', s.sensitive, 'visibility', s.visibility,
          'igdb_id', s.igdb_id, 'game_slug', s.game_slug, 'created_at', s.created_at,
          'owner', private.moderation_party(s.profile_id))
         from public.screenshots s where s.id = report_content),
      jsonb_build_object('kind', 'SCREENSHOT', 'id', report_content, 'exists', false))
    when 'CONTENT_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref(c.content_type, c.content_id))
         from public.content_comments c where c.id = report_content),
      jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', report_content, 'exists', false))
    when 'PROFILE_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = report_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', report_content, 'exists', false))
    when 'ARCADE_APP' then coalesce(
      (select jsonb_build_object('kind', 'ARCADE_APP', 'id', a.id,
          'exists', true, 'deleted', a.status = 'removed',
          'title', l.name, 'excerpt', nullif(l.tagline, ''),
          'slug', a.slug, 'icon_url', private.arcade_media_key(l.id, 'icon', 0),
          'entry_url', r.entry_url, 'status', a.status, 'created_at', a.created_at,
          'owner', private.moderation_party(a.profile_id))
         from public.arcade_apps a
         left join public.arcade_listings l on l.id = a.approved_listing_id
         left join public.arcade_releases r on r.id = a.live_release_id
        where a.id = report_content),
      jsonb_build_object('kind', 'ARCADE_APP', 'id', report_content, 'exists', false))
    else jsonb_build_object('kind', report_kind, 'id', report_content, 'exists', false)
  end
$function$;
REVOKE ALL ON FUNCTION private.moderation_report_target(text, uuid, uuid) FROM PUBLIC;

-- A game in full adds the approved description in its default language
-- (`body`) and where the newest report about it was made from (`play`).
CREATE OR REPLACE FUNCTION private.moderation_case_target(report_kind text, report_content uuid, report_account uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select private.moderation_report_target(report_kind, report_content, report_account)
    || coalesce(case coalesce(report_kind, 'PROFILE')
      when 'PROFILE' then (
        select jsonb_build_object('body', p.bio)
          from public.profiles p where p.id = report_account)
      when 'REVIEW' then (
        select jsonb_build_object('body', r.content)
          from public.reviews r where r.id = report_content)
      when 'DIARY' then (
        select jsonb_build_object('body', d.note)
          from public.diary_entries d where d.id = report_content)
      when 'LIST' then (
        select jsonb_build_object('body', l.description, 'items',
          case when l.kind = 'TIERLIST' then (
            select coalesce(jsonb_agg(jsonb_build_object('igdb_id', t.igdb_id,
                'game_slug', t.game_slug, 'position', t.position)
                order by t.position, t.id), '[]'::jsonb)
              from (select * from public.tierlist_items ti where ti.list_id = l.id
                     order by ti.position, ti.id limit 8) t)
          else (
            select coalesce(jsonb_agg(jsonb_build_object('igdb_id', i.igdb_id,
                'game_slug', i.game_slug, 'position', i.position)
                order by i.position, i.id), '[]'::jsonb)
              from (select * from public.game_list_items gi where gi.list_id = l.id
                     order by gi.position, gi.id limit 8) i)
          end)
          from public.game_lists l where l.id = report_content)
      when 'SCREENSHOT' then (
        select jsonb_build_object('body', s.description)
          from public.screenshots s where s.id = report_content)
      when 'CONTENT_COMMENT' then (
        select jsonb_build_object('body', c.body, 'parent', (
            select jsonb_build_object('id', parent.id,
              'excerpt', left(parent.body, 280),
              'deleted', parent.deleted_at is not null,
              'owner', private.moderation_party(parent.author_id))
              from public.content_comments parent where parent.id = c.parent_id))
          from public.content_comments c where c.id = report_content)
      when 'PROFILE_COMMENT' then (
        select jsonb_build_object('body', c.body, 'parent', (
            select jsonb_build_object('id', parent.id,
              'excerpt', left(parent.body, 280),
              'deleted', parent.deleted_at is not null,
              'owner', private.moderation_party(parent.author_id))
              from public.profile_comments parent where parent.id = c.parent_id))
          from public.profile_comments c where c.id = report_content)
      when 'ARCADE_APP' then (
        select jsonb_build_object(
            'body', l.description ->> (l.description ->> 'default_locale'),
            'play', (
              select private.arcade_report_play(x.id)
                from public.reports x
               where x.content_type = 'ARCADE_APP' and x.content_id = report_content
               order by x.created_at desc, x.id desc
               limit 1))
          from public.arcade_apps a
          left join public.arcade_listings l on l.id = a.approved_listing_id
         where a.id = report_content)
    end, '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION private.moderation_case_target(text, uuid, uuid) FROM PUBLIC;

-- 0124's queue with ARCADE_APP among the kinds it may be narrowed to.
CREATE OR REPLACE FUNCTION public.moderation_cases(
  case_status text DEFAULT 'OPEN',
  report_reason text DEFAULT NULL,
  target_kind text DEFAULT NULL,
  sort text DEFAULT 'priority',
  search text DEFAULT NULL,
  page_limit integer DEFAULT 25,
  page_offset integer DEFAULT 0,
  case_keys text[] DEFAULT NULL
)
RETURNS TABLE(
  case_key text,
  content_type text,
  content_id uuid,
  target_profile_id uuid,
  status text,
  open_count integer,
  report_count integer,
  reporter_count integer,
  reasons jsonb,
  critical boolean,
  priority integer,
  priority_level text,
  first_reported_at timestamptz,
  last_reported_at timestamptz,
  claimed_by jsonb,
  claimed_by_me boolean,
  report_ids uuid[],
  target jsonb,
  author jsonb,
  author_open_cases integer,
  author_upheld_90d integer,
  total_count bigint,
  decided_at timestamptz,
  report_statuses text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
declare
  wanted_status text := coalesce(case_status, 'OPEN');
  wanted_sort text := coalesce(sort, 'priority');
  term text := lower(ltrim(btrim(coalesce(search, '')), '@'));
  keys text[];
begin
  if not (select private.is_moderator()) then
    return;
  end if;
  if wanted_status not in ('OPEN', 'REVIEWING', 'MINE', 'RESOLVED', 'DISMISSED', 'ALL') then
    raise exception 'invalid case status' using errcode = '22023';
  end if;
  if report_reason is not null and report_reason not in (
    select unnest(enum_range(null::public."ReportReason"))::text
  ) then
    raise exception 'invalid report reason' using errcode = '22023';
  end if;
  if target_kind is not null and target_kind not in (
    'PROFILE', 'REVIEW', 'LIST', 'SCREENSHOT', 'DIARY', 'PROFILE_COMMENT', 'CONTENT_COMMENT',
    'ARCADE_APP'
  ) then
    raise exception 'invalid target kind' using errcode = '22023';
  end if;
  if wanted_sort not in ('priority', 'oldest', 'newest') then
    raise exception 'invalid sort' using errcode = '22023';
  end if;
  if term = '' then
    term := null;
  elsif char_length(term) < 2 then
    raise exception 'a search needs at least two characters' using errcode = '22023';
  elsif char_length(term) > 80 then
    raise exception 'search too long' using errcode = '22023';
  end if;
  if coalesce(cardinality(case_keys), 0) > 100 then
    raise exception 'at most 100 case keys' using errcode = '22023';
  end if;
  -- Keys are built with the kind in capitals and the uuid in lower case; a
  -- key typed or copied another way still names the same case.
  keys := case when case_keys is not null then array(
    select upper(split_part(named.value, ':', 1)) || ':' || lower(split_part(named.value, ':', 2))
      from unnest(case_keys) named(value)
  ) end;

  return query
  with page as (
    select i.*,
      count(*) over () as total,
      row_number() over (order by
        case when wanted_sort = 'priority' then i.priority end desc nulls last,
        case when wanted_sort = 'newest'
          then coalesce(i.decided_at, i.last_reported_at) end desc nulls last,
        i.first_reported_at,
        i.case_key) as place
    from private.moderation_case_index(
      wanted_status, report_reason, target_kind, term, keys, null) i
    order by place
    limit greatest(1, least(coalesce(page_limit, 25), 100))
    offset greatest(0, coalesce(page_offset, 0))
  )
  select p.case_key, p.content_type, p.content_id, p.author_id, p.status,
    p.open_count, p.report_count, p.reporter_count, p.reasons, p.critical,
    p.priority, p.priority_level, p.first_reported_at, p.last_reported_at,
    private.moderation_party(p.claimed_by),
    p.claimed_by_me, p.report_ids,
    private.moderation_report_target(p.content_type, p.content_id, p.author_id),
    private.moderation_party(p.author_id),
    coalesce((
      select count(distinct private.moderation_case_key(o.content_type::text,
          o.content_id, o.target_profile_id, o.id))::integer
        from public.reports o
       where o.target_profile_id = p.author_id
         and o.status in ('OPEN', 'REVIEWING')
         and private.moderation_case_key(o.content_type::text, o.content_id,
           o.target_profile_id, o.id) <> p.case_key
    ), 0),
    p.author_upheld_90d, p.total, p.decided_at, p.report_statuses
  from page p
  order by p.place;
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_cases(text, text, text, text, text, integer, integer, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_cases(text, text, text, text, text, integer, integer, text[])
  TO uloggd_authenticated, uloggd_backend;

-- 0124's case document. An ARCADE_APP key is a case; each of its reports
-- carries `play`, where it was made from. The audit lines of a game's
-- staff actions name it as their content (`kind` and `content_id`, written
-- by private.arcade_audit), so its history needs nothing new.
CREATE OR REPLACE FUNCTION public.moderation_case(case_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  wanted text;
  subject_kind text;
  subject uuid;
  head jsonb;
  author uuid;
  members uuid[];
  reports_json jsonb;
  history_json jsonb;
  record_json jsonb;
  others_json jsonb;
begin
  if not (select private.is_moderator()) then
    return null;
  end if;
  if case_key is null or case_key !~* (
    '^(PROFILE|REVIEW|DIARY|LIST|SCREENSHOT|CONTENT_COMMENT|PROFILE_COMMENT|ARCADE_APP|REPORT):'
    || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'invalid case key' using errcode = '22023';
  end if;
  subject_kind := upper(split_part(case_key, ':', 1));
  subject := split_part(case_key, ':', 2)::uuid;
  wanted := subject_kind || ':' || subject::text;

  select to_jsonb(c) - 'total_count' into head
    from public.moderation_cases(case_status => 'ALL', case_keys => array[wanted],
      page_limit => 1) c;
  if head is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  author := (head ->> 'target_profile_id')::uuid;
  head := head || jsonb_build_object('target', private.moderation_case_target(
    head ->> 'content_type', (head ->> 'content_id')::uuid, author));

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'reason', r.reason,
      'details', r.details,
      'status', r.status,
      'created_at', r.created_at,
      'updated_at', r.updated_at,
      'moderator_note', r.moderator_note,
      'reviewed_at', r.reviewed_at,
      'reviewer', private.moderation_party(r.reviewed_by),
      'decider', private.moderation_party(r.decided_by),
      'decided_at', case when r.status in ('RESOLVED', 'DISMISSED') then r.reviewed_at end,
      'reporter', private.moderation_party(r.reporter_id),
      'reporter_stats', (
        select jsonb_build_object(
          'filed', count(*),
          'resolved', count(*) filter (where filed.status = 'RESOLVED'),
          'dismissed', count(*) filter (where filed.status = 'DISMISSED'),
          'open', count(*) filter (where filed.status in ('OPEN', 'REVIEWING')))
          from public.reports filed where filed.reporter_id = r.reporter_id)
    ) || case when r.content_type = 'ARCADE_APP'
           then jsonb_build_object('play', private.arcade_report_play(r.id))
           else '{}'::jsonb end
    order by r.status in ('OPEN', 'REVIEWING') desc, r.created_at desc, r.id), '[]'::jsonb),
    coalesce(array_agg(r.id), '{}')
    into reports_json, members
  from public.reports r
  where case subject_kind
      when 'PROFILE' then r.target_profile_id = subject
      when 'REPORT' then r.id = subject
      else r.content_id = subject
    end
    and private.moderation_case_key(r.content_type::text, r.content_id,
      r.target_profile_id, r.id) = wanted;

  -- The lines about the case, newest first. One decision over many reports
  -- (a bulk decision, a warning or a removal from the case) writes one
  -- REPORT_* line per report in the same instant; those are folded into one
  -- line with `count` and `report_ids`: same action, moderator, instant, note
  -- and metadata but for `from`, which stays only when every folded line had
  -- the same. A case of 130 reports warned at once reads as two lines, the
  -- warning and "130 resolved", instead of 130 lines of which the newest 50
  -- often left the warning out. Lines of one instant list the action (a
  -- warning, a removal) before the report moves it caused, then by action and
  -- id, so the order no longer falls to random ids.
  select coalesce(jsonb_agg(line.value
      order by line.created_at desc, line.per_report, line.action, line.id), '[]'::jsonb)
    into history_json
  from (
    select g.id, g.created_at, g.per_report, g.action,
      jsonb_build_object(
        'id', g.id,
        'moderator_id', g.moderator_id,
        'moderator_username', m.username,
        'moderator_display_name', m.display_name,
        'moderator_avatar_url', m.avatar_url,
        'moderator_deleted', g.moderator_id is null,
        'target_profile_id', g.target_profile_id,
        'target_username', t.username,
        'target_display_name', t.display_name,
        'target_avatar_url', t.avatar_url,
        'report_id', g.report_ids[1],
        'report_ids', to_jsonb(coalesce(g.report_ids, '{}'::uuid[])),
        'count', g.lines,
        'action', g.action,
        'reason', g.reason,
        'metadata', g.metadata,
        'created_at', g.created_at,
        'content', private.moderation_content_ref(
          case
            when g.metadata ? 'comment_id' then
              case when g.metadata ? 'content_type' then 'CONTENT_COMMENT' else 'PROFILE_COMMENT' end
            when g.metadata ? 'screenshot_id' then 'SCREENSHOT'
            when g.metadata ? 'kind' and g.metadata ? 'content_id' then g.metadata ->> 'kind'
            when report.id is not null then coalesce(report.content_type::text, 'PROFILE')
          end,
          case
            when g.metadata ? 'comment_id' then g.metadata ->> 'comment_id'
            when g.metadata ? 'screenshot_id' then g.metadata ->> 'screenshot_id'
            when g.metadata ? 'kind' and g.metadata ? 'content_id' then g.metadata ->> 'content_id'
            when report.id is not null then report.content_id::text
          end::uuid,
          coalesce(report.target_profile_id, g.target_profile_id))
      ) as value
    from (
      select
        (array_agg(a.id order by a.id))[1] as id,
        a.created_at,
        a.action::text as action,
        a.reason::text as reason,
        a.moderator_id,
        a.target_profile_id,
        starts_with(a.action::text, 'REPORT_') as per_report,
        count(*)::integer as lines,
        array_agg(a.report_id order by a.report_id) filter (
          where a.report_id is not null) as report_ids,
        case
          when count(*) = 1 then (array_agg(a.metadata))[1]
          else (a.metadata - 'from') || case
            when count(distinct a.metadata ->> 'from') = 1
             and bool_and(a.metadata ? 'from')
              then jsonb_build_object('from', min(a.metadata ->> 'from'))
            else '{}'::jsonb
          end
        end as metadata
      from public.moderation_actions a
      where a.report_id = any(members)
         or (subject_kind not in ('PROFILE', 'REPORT')
             and a.target_profile_id = author
             and (a.metadata ->> 'comment_id' = subject::text
               or a.metadata ->> 'screenshot_id' = subject::text
               or (a.metadata ->> 'kind' = subject_kind
                   and a.metadata ->> 'content_id' = subject::text)))
      group by
        case when starts_with(a.action::text, 'REPORT_') then null else a.id end,
        a.created_at, a.action, a.reason, a.moderator_id, a.target_profile_id,
        a.metadata - 'from'
      order by a.created_at desc, starts_with(a.action::text, 'REPORT_'),
        a.action, 1
      limit 100
    ) g
    left join public.profiles m on m.id = g.moderator_id
    left join public.profiles t on t.id = g.target_profile_id
    left join public.reports report on report.id = g.report_ids[1]
  ) line;

  if author is not null then
    select jsonb_build_object(
        'profile_id', p.id,
        'username', p.username,
        'display_name', p.display_name,
        'avatar_url', p.avatar_url,
        'role', p.role,
        'verified', p.verified,
        'created_at', p.created_at,
        'account_age_days', (current_date - p.created_at::date),
        'suspended', state.profile_id is not null
          and (state.banned_until is null or state.banned_until > now()),
        'banned_at', state.banned_at,
        'banned_until', state.banned_until,
        'ban_reason', state.reason,
        'warning_count', tally.warnings,
        'ban_count', tally.bans,
        'unban_count', tally.unbans,
        'removal_count', tally.removals,
        'spoiler_count', tally.spoilers,
        'upheld_90d', tally.upheld,
        'reports_received', (select count(*) from public.reports x
          where x.target_profile_id = p.id),
        'open_reports_against', (select count(*) from public.reports x
          where x.target_profile_id = p.id and x.status in ('OPEN', 'REVIEWING'))
      )
      into record_json
    from public.profiles p
    left join public.profile_moderation_state state on state.profile_id = p.id
    cross join lateral (
      select
        count(*) filter (where a.action = 'USER_WARNED') as warnings,
        count(*) filter (where a.action = 'USER_BANNED') as bans,
        count(*) filter (where a.action = 'USER_UNBANNED') as unbans,
        count(*) filter (where a.action in ('COMMENT_REMOVED', 'SCREENSHOT_REMOVED',
          'REVIEW_REMOVED', 'ENTRY_REMOVED', 'LIST_REMOVED')) as removals,
        count(*) filter (where a.action = 'SPOILER_MARKED') as spoilers,
        count(*) filter (where a.created_at > now() - interval '90 days'
          and a.action in ('USER_WARNED', 'USER_BANNED', 'COMMENT_REMOVED',
            'SCREENSHOT_REMOVED', 'REVIEW_REMOVED', 'ENTRY_REMOVED', 'LIST_REMOVED')) as upheld
      from public.moderation_actions a
      where a.target_profile_id = p.id
    ) tally
    where p.id = author;

    select coalesce(jsonb_agg(jsonb_build_object(
        'case_key', o.case_key,
        'content_type', o.content_type,
        'priority', o.priority,
        'priority_level', o.priority_level,
        'critical', o.critical,
        'reasons', o.reasons,
        'open_count', o.open_count,
        'last_reported_at', o.last_reported_at)
      order by o.priority desc, o.first_reported_at, o.case_key), '[]'::jsonb)
      into others_json
    from (
      select i.*
        from private.moderation_case_index('OPEN', null, null, null, null, author) i
       where i.case_key <> wanted
       order by i.priority desc, i.first_reported_at, i.case_key
       limit 10
    ) o;
  end if;

  return jsonb_build_object(
    'case', head,
    'reports', reports_json,
    'history', history_json,
    'author_record', record_json,
    'author_other_cases', coalesce(others_json, '[]'::jsonb)
  );
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_case(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_case(text)
  TO uloggd_authenticated, uloggd_backend;

-- What an audit line acted on, now a game too: enough for the console to
-- link it (its store page while it is listed).
CREATE OR REPLACE FUNCTION private.moderation_content_ref(ref_kind text, ref_content uuid, ref_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case ref_kind
    when 'PROFILE' then case when ref_account is not null then coalesce(
      (select jsonb_build_object('kind', 'PROFILE', 'id', p.id, 'exists', true,
          'title', p.display_name, 'username', p.username)
         from public.profiles p where p.id = ref_account),
      jsonb_build_object('kind', 'PROFILE', 'id', ref_account, 'exists', false)) end
    when 'REVIEW' then private.moderation_post_ref('review', ref_content)
    when 'DIARY' then private.moderation_post_ref('diary', ref_content)
    when 'LIST' then private.moderation_post_ref('list', ref_content)
    when 'SCREENSHOT' then private.moderation_post_ref('screenshot', ref_content)
    when 'CONTENT_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null,
          'removed_by_staff', c.removed_by_staff,
          'posted_on', private.moderation_post_ref(c.content_type, c.content_id))
         from public.content_comments c where c.id = ref_content),
      jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', ref_content, 'exists', false))
    when 'PROFILE_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null,
          'removed_by_staff', c.removed_by_staff,
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = ref_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', ref_content, 'exists', false))
    when 'ARCADE_APP' then coalesce(
      (select jsonb_build_object('kind', 'ARCADE_APP', 'id', a.id, 'exists', true,
          'deleted', a.status = 'removed', 'title', l.name, 'slug', a.slug,
          'status', a.status)
         from public.arcade_apps a
         left join public.arcade_listings l on l.id = a.approved_listing_id
        where a.id = ref_content),
      jsonb_build_object('kind', 'ARCADE_APP', 'id', ref_content, 'exists', false))
  end
$function$;
REVOKE ALL ON FUNCTION private.moderation_content_ref(text, uuid, uuid) FROM PUBLIC;

-- An account's own content, now with the games it publishes on Arcade:
-- named by the approved name (else the newest revision's, else the slug),
-- with the slug as the context and `removed` once the game was removed.
-- A game is suspended in the Arcade view, never removed from here.
CREATE OR REPLACE FUNCTION public.moderation_account_content(target_profile uuid, max_rows integer DEFAULT 24)
 RETURNS TABLE(kind text, id uuid, body text, context text, created_at timestamp with time zone, removed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    union all
    select
      'ARCADE_APP'::text,
      game.id,
      coalesce((select l.name from private.arcade_display_listing(game.id) l), game.slug)::text,
      game.slug::text,
      game.created_at,
      game.status = 'removed'
    from public.arcade_apps game
    where game.profile_id = target_profile
  ) written
  where (select private.is_moderator())
  order by written.created_at desc
  limit least(greatest(coalesce(max_rows, 24), 1), 50)
$function$;

-- ---------------------------------------------------------------------------
-- 7. The re-check's auto-hide, and its relisting, tell the developer.
-- ---------------------------------------------------------------------------

/**
 * 0127's complete_arcade_url_check, with two changes. The developer hears
 * what the re-checks do to their game, in the same transaction: a game
 * hidden by its re-check (two invariant failures, or a provider and key
 * change) sends an `arcade_app_hidden` notice, and a passing check that
 * lists a game hidden for `invariant` again sends `arcade_app_restored`
 * (when players can open it), so the inbox does not go on saying hidden.
 * And no check moves the app's updated_at unless it changed the status or
 * why the game is hidden, whatever its kind, so a check staff ran reads as
 * a scheduled one there too. The developer's profile row is taken
 * (shared) before the app's, the order the owner's writes take them in, as
 * 0127's does.
 */
CREATE OR REPLACE FUNCTION private.complete_arcade_url_check(target_check uuid, check_token uuid, result jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  the_check public.arcade_url_checks;
  the_app public.arcade_apps;
  live public.arcade_releases;
  holder private.arcade_origins;
  status_before text;
  claimed boolean := false;
  hide_reason text;
  relisted boolean := false;
  restored_told boolean := false;
begin
  if jsonb_typeof(result) is distinct from 'object' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'result';
  end if;
  select c.* into the_check from public.arcade_url_checks c where c.id = target_check for update;
  if not found or the_check.check_token is distinct from complete_arcade_url_check.check_token then
    raise exception 'check_not_found' using errcode = 'P0002';
  end if;
  if the_check.completed_at is not null or the_check.pending_until <= now() then
    raise exception 'check_stale' using errcode = '55006';
  end if;

  -- `entry.ok` is the checker's own verdict on the second invariant: a 200
  -- with text/html, no redirect.
  update public.arcade_url_checks c
     set completed_at = now(),
         proof_ok = coalesce(private.arcade_json_bool(result #> '{proof,ok}'), false),
         redirect_ok = coalesce(private.arcade_json_bool(result #> '{entry,ok}'), false),
         framing_ok = coalesce(private.arcade_json_bool(result #> '{framing,ok}'), false),
         status_code = private.arcade_json_int(result #> '{entry,status}'),
         location = private.arcade_json_text(result #> '{entry,location}', 1024),
         content_type = private.arcade_json_text(result #> '{entry,content_type}', 1024),
         x_frame_options = private.arcade_json_text(result #> '{framing,x_frame_options}', 1024),
         frame_ancestors = private.arcade_json_text(result #> '{framing,frame_ancestors}', 1024),
         hsts = private.arcade_json_text(result #> '{network,hsts}', 1024),
         entry_sha256 = case
           when lower(private.arcade_json_text(result #> '{entry,sha256}', 64)) ~ '^[0-9a-f]{64}$'
             then lower(private.arcade_json_text(result #> '{entry,sha256}', 64)) end,
         addresses = private.arcade_json_inets(result #> '{network,addresses}'),
         cname_chain = private.arcade_json_texts(result #> '{network,cname_chain}', 50, 300),
         tls_issuer = private.arcade_json_text(result #> '{network,tls_issuer}', 300),
         tls_spki_sha256 = private.arcade_json_text(result #> '{network,tls_spki_sha256}', 300),
         provider = private.arcade_json_text(result #> '{network,provider}', 300),
         signals = case
           when jsonb_typeof(result -> 'signals') = 'object' and octet_length((result -> 'signals')::text) <= 65536
             then result -> 'signals' else '{}'::jsonb end,
         data_events_check = case when jsonb_typeof(result -> 'data_events') = 'object' then result -> 'data_events' end,
         -- The fetch's error, else why the proof failed (proof_status,
         -- proof_invalid, proof_too_large, proof_app_missing).
         error = coalesce(
           private.arcade_json_text(result -> 'error', 300),
           private.arcade_json_text(result #> '{proof,error}', 300)
         )
   where c.id = the_check.id
  returning c.* into the_check;

  perform 1 from public.profiles p
   where p.id = (select a.profile_id from public.arcade_apps a where a.id = the_check.app_id)
   for key share;
  select a.* into the_app from public.arcade_apps a where a.id = the_check.app_id for update;
  status_before := the_app.status;

  -- The origin: claimed on a passing proof, or handed over between apps of
  -- one owner when the holder has nothing pending on it.
  if the_check.proof_ok and the_app.status <> 'removed' then
    select o.* into holder from private.arcade_origins o where o.origin = the_check.origin for update;
    if not found then
      insert into private.arcade_origins (origin, app_id, profile_id)
      values (the_check.origin, the_app.id, the_app.profile_id)
      on conflict (origin) do nothing;
      claimed := private.arcade_origin_held(the_check.origin, the_app.id);
      if claimed then
        insert into public.arcade_app_events (app_id, kind, release_id, metadata)
        values (the_app.id, 'origin_claimed', the_check.release_id, jsonb_build_object('origin', the_check.origin));
      end if;
    elsif holder.app_id = the_app.id then
      claimed := true;
    elsif private.arcade_origin_takeable(the_check.origin, the_app.id, the_app.profile_id) then
      update private.arcade_origins o
         set app_id = the_app.id, profile_id = the_app.profile_id, claimed_at = now()
       where o.origin = the_check.origin;
      claimed := true;
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'origin_claimed', the_check.release_id,
              jsonb_build_object('origin', the_check.origin, 'from_app', holder.app_id));
    end if;
  else
    claimed := private.arcade_origin_held(the_check.origin, the_app.id);
  end if;

  -- What a check of the live release says about the app.
  if the_check.release_id is not distinct from the_app.live_release_id
     and the_app.status in ('draft', 'listed', 'hidden') then
    select r.* into live from public.arcade_releases r where r.id = the_check.release_id;
    if private.arcade_provider_changed(the_check, live.approved_fingerprint) then
      hide_reason := 'provider_change';
      the_app.rereview_requested_at := coalesce(the_app.rereview_requested_at, now());
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'provider_changed', live.id, jsonb_build_object(
        'check_id', the_check.id, 'provider', the_check.provider,
        'approved_provider', live.approved_fingerprint ->> 'provider'
      ));
    elsif the_check.passed then
      the_app.first_failure_at := null;
      if the_app.status = 'hidden' and the_app.hidden_reason = 'invariant' then
        the_app.status := 'listed';
        the_app.hidden_reason := null;
        relisted := true;
        insert into public.arcade_app_events (app_id, kind, release_id, metadata)
        values (the_app.id, 'relisted', live.id, jsonb_build_object('check_id', the_check.id));
      end if;
    else
      if the_app.first_failure_at is null then
        the_app.first_failure_at := now();
      elsif the_app.first_failure_at <= now() - interval '1 hour' then
        hide_reason := 'invariant';
      end if;
    end if;
    if hide_reason is not null
       and (the_app.status = 'listed'
            or (the_app.status = 'hidden' and the_app.hidden_reason = 'invariant' and hide_reason = 'provider_change')) then
      the_app.status := 'hidden';
      the_app.hidden_reason := hide_reason;
      insert into public.arcade_app_events (app_id, kind, release_id, metadata)
      values (the_app.id, 'auto_hidden', live.id, jsonb_build_object('reason', hide_reason, 'check_id', the_check.id));
      perform private.arcade_notify(the_app.id, 'arcade_app_hidden');
    end if;
  end if;
  if the_check.kind in ('scheduled', 'report') then
    the_app.next_check_at := now() + interval '21 hours' + random() * interval '6 hours';
  end if;

  update public.arcade_apps a
     set status = the_app.status,
         hidden_reason = the_app.hidden_reason,
         first_failure_at = the_app.first_failure_at,
         rereview_requested_at = the_app.rereview_requested_at,
         next_check_at = the_app.next_check_at,
         -- The developer reads updated_at: a check moves it only with a
         -- status it changed, which the developer is told anyway. One rule
         -- for every kind, so its time never tells a check staff ran from a
         -- scheduled one; when a reviewer looked is not theirs to know.
         updated_at = case
           when a.status = the_app.status
                and a.hidden_reason is not distinct from the_app.hidden_reason
             then a.updated_at
           else now()
         end
   where a.id = the_app.id;
  if relisted then
    restored_told := private.arcade_notify_restored(the_app);
  end if;

  -- `hidden_reason` is the app's after the check, for the auto-hide email;
  -- `restored_notified` says whether the developer was told the game is back,
  -- so the email says it only when the notice did.
  return jsonb_build_object(
    'passed', the_check.passed, 'app_id', the_app.id, 'slug', the_app.slug,
    'status_before', status_before, 'status_after', the_app.status,
    'hidden_reason', the_app.hidden_reason,
    'restored_notified', restored_told,
    'origin_claimed', claimed
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. A developer's site ban.
-- ---------------------------------------------------------------------------

/**
 * When an account is banned (a row of profile_moderation_state written or
 * moved on, permanent or until a time still to come), each of its games
 * that is not removed gets a `banned` line on its timeline, and the exact
 * hosts it proved control of go on the denylist: the https origins its apps
 * claimed through the proof file, and those of every release of theirs
 * that was submitted, approved or live (which needed that claim). Hosts a
 * draft only named are left alone, since anybody can type a host into a
 * draft. Playability already follows the ban when it is read; the denylist
 * outlives it, so a host stays refused after the ban ends until an admin
 * lifts it (8.1, ban evasion). Nothing happens for an account without
 * Arcade apps.
 */
CREATE OR REPLACE FUNCTION private.arcade_developer_banned()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
declare
  hosts text[];
begin
  if new.banned_until is not null and new.banned_until <= now() then
    return null;
  end if;
  if tg_op = 'UPDATE'
     and old.banned_at is not distinct from new.banned_at
     and old.banned_until is not distinct from new.banned_until then
    return null;
  end if;
  if not exists (select 1 from public.arcade_apps a where a.profile_id = new.profile_id) then
    return null;
  end if;

  select coalesce(array_agg(distinct found.host order by found.host), '{}'::text[]) into hosts
    from (
      select private.arcade_origin_host(o.origin) as host
        from private.arcade_origins o
       where o.origin like 'https://%'
         and (o.profile_id = new.profile_id
              or o.app_id in (select a.id from public.arcade_apps a where a.profile_id = new.profile_id))
      union
      select private.arcade_origin_host(r.entry_origin)
        from public.arcade_releases r
        join public.arcade_apps a on a.id = r.app_id
       where a.profile_id = new.profile_id
         and r.entry_origin like 'https://%'
         and (r.status in ('submitted', 'in_review', 'approved', 'revoked') or r.went_live_at is not null)
    ) found
   where found.host is not null;

  insert into public.arcade_app_events (app_id, kind, actor_id, metadata)
  select a.id, 'banned', new.moderated_by,
         jsonb_build_object('banned_until', new.banned_until, 'hosts', to_jsonb(hosts))
    from public.arcade_apps a
   where a.profile_id = new.profile_id and a.status <> 'removed';

  insert into private.arcade_host_denylist (pattern, reason, added_by)
  select h.host, 'developer banned', new.moderated_by
    from unnest(hosts) as h(host)
  on conflict (pattern) do nothing;
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.arcade_developer_banned() FROM PUBLIC;

CREATE OR REPLACE TRIGGER profile_moderation_state_arcade
  AFTER INSERT OR UPDATE ON public.profile_moderation_state
  FOR EACH ROW EXECUTE FUNCTION private.arcade_developer_banned();

-- ---------------------------------------------------------------------------
-- 9. Privileges. The staff functions and the report are the caller's own,
-- each checking who they are; the helpers are closed to everyone.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  private.arcade_queue_item(text, uuid, uuid, timestamptz, uuid, timestamptz, uuid),
  private.arcade_published_item(public.arcade_apps)
FROM PUBLIC;

REVOKE ALL ON FUNCTION
  public.arcade_review_queue(text, text, integer), public.arcade_review_item(text, uuid),
  public.arcade_published(text, text, integer), public.arcade_access_overview(),
  public.arcade_app_moderation_state(uuid),
  public.claim_arcade_review(text, uuid), public.release_arcade_review(text, uuid),
  public.begin_arcade_staff_check(uuid, uuid, text),
  public.decide_arcade_release(uuid, text, text[], text, text, jsonb, uuid),
  public.decide_arcade_listing(uuid, text, text[], text, text),
  public.decide_arcade_rereview(uuid, text, text[], text, text, jsonb),
  public.moderate_arcade_app(uuid, text, text, text, uuid[]),
  public.set_arcade_flag(text, uuid, boolean, text),
  public.set_arcade_access(text, uuid, boolean, text),
  public.set_arcade_host_denylist(text, boolean, text),
  public.set_arcade_settings(jsonb),
  public.report_arcade_app(uuid, text, text, uuid)
FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

GRANT EXECUTE ON FUNCTION
  public.arcade_review_queue(text, text, integer), public.arcade_review_item(text, uuid),
  public.arcade_published(text, text, integer), public.arcade_access_overview(),
  public.arcade_app_moderation_state(uuid),
  public.claim_arcade_review(text, uuid), public.release_arcade_review(text, uuid),
  public.begin_arcade_staff_check(uuid, uuid, text),
  public.decide_arcade_release(uuid, text, text[], text, text, jsonb, uuid),
  public.decide_arcade_listing(uuid, text, text[], text, text),
  public.decide_arcade_rereview(uuid, text, text[], text, text, jsonb),
  public.moderate_arcade_app(uuid, text, text, text, uuid[]),
  public.set_arcade_flag(text, uuid, boolean, text),
  public.set_arcade_access(text, uuid, boolean, text),
  public.set_arcade_host_denylist(text, boolean, text),
  public.set_arcade_settings(jsonb),
  public.report_arcade_app(uuid, text, text, uuid)
TO uloggd_authenticated;
