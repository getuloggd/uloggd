-- Moderation that holds under concurrency, and the integrity gaps an audit of
-- the site found around it.
--
-- Twelve changes, each small, grouped by what they protect:
--
--  1. The audit trail outlives the moderator. Deleting a moderator's account
--     failed on `moderation_actions_moderator_id_fkey`, because the log and the
--     active suspensions referenced the moderator with ON DELETE RESTRICT. They
--     now keep the row and lose the name (SET NULL); the readers below say
--     `moderator_deleted` instead of inventing one.
--  2. A report decision names the state it was taken against. Two moderators
--     looking at the same stale queue could overwrite each other's decision,
--     and the second audit line sat on top of the first. `moderate_report`
--     now takes the status the console saw (`expected_status`) and refuses
--     with 55006, the current status in HINT, when the report has moved on.
--     Closed reports never close again; they reopen to REVIEWING only when the
--     caller names the closed status it is undoing. `decided_by` records who
--     resolved or dismissed a report, next to `reviewed_by` (who took it).
--  3. Spoilers are something to report and something staff can fix without
--     deleting the post: a SPOILER report reason for posts and comments, a
--     `contains_spoilers` flag on comments, and `moderate_spoiler`.
--  4. The console reads what it acts on: every report with a preview of its
--     target, filters, oldest-first with the critical reasons on top, an
--     account record, and an audit log that can be searched.
--  5. A suspended account's reviews, sessions, lists, screenshots, comments and
--     runs disappear for everyone but the account itself and staff, through
--     the read policies and the definer readers that bypass them.
--  6. Comments in somebody else's thread respect blocks between the reader and
--     the commenter, and replying to a blocked commenter is refused.
--  7. Notifications go with what they point at: removing or deleting a comment
--     removes the notifications quoting it, and deleting a review, session or
--     list removes its likes, comments and their notifications.
--  8. Writing or editing a review no longer erases or rolls back the game's
--     own rating; only the newest review, carrying a changed rating, sets it.
--  9. A run's status, dates, difficulty and progress can be cleared.
-- 10. Tier lists keep their games on the board: rows in `game_list_items` for
--     a tier list are refused, and the invisible ones already written removed.
-- 11. A list's `updated_at` moves when its games are added, removed,
--     reordered or annotated.
-- 12. The data export carries list items, tier lists, copies, awards, likes,
--     folders, ignored games, drafts and the profile layout; clearing the
--     library also clears its copies.
--
-- Every function keeps its existing positional parameters; new parameters are
-- appended with defaults, so the build running before this one keeps calling
-- them exactly as it did. Where a signature grew (moderate_report,
-- update_journey_details) the old one is dropped in the same transaction,
-- because an overload with defaults would make the existing named calls
-- ambiguous; get_content_comments is recreated the same way because its
-- result gained a column, which CREATE OR REPLACE cannot do.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The audit trail outlives the moderator.
-- ---------------------------------------------------------------------------

ALTER TABLE public.moderation_actions ALTER COLUMN moderator_id DROP NOT NULL;
ALTER TABLE public.moderation_actions
  DROP CONSTRAINT IF EXISTS moderation_actions_moderator_id_fkey;
ALTER TABLE public.moderation_actions
  ADD CONSTRAINT moderation_actions_moderator_id_fkey
  FOREIGN KEY (moderator_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- The suspension stays in force when the moderator who imposed it leaves.
ALTER TABLE public.profile_moderation_state ALTER COLUMN moderated_by DROP NOT NULL;
ALTER TABLE public.profile_moderation_state
  DROP CONSTRAINT IF EXISTS profile_moderation_state_moderated_by_fkey;
ALTER TABLE public.profile_moderation_state
  ADD CONSTRAINT profile_moderation_state_moderated_by_fkey
  FOREIGN KEY (moderated_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Filtering the log by moderator, and the SET NULL above, both look rows up by
-- moderator; without this every account deletion scanned the whole log.
CREATE INDEX IF NOT EXISTS moderation_actions_moderator_idx
  ON public.moderation_actions (moderator_id, created_at DESC);

-- The decisions this migration adds to the log.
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
    'SPOILER_MARKED', 'SPOILER_UNMARKED'
  ));

-- ---------------------------------------------------------------------------
-- 2. Reports: who decided, the spoiler reason, and decisions against a state.
-- ---------------------------------------------------------------------------

-- The new value cannot be used in this transaction, which is why the check
-- below compares text rather than the enum.
ALTER TYPE public."ReportReason" ADD VALUE IF NOT EXISTS 'SPOILER';

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS decided_by uuid
  REFERENCES public.profiles(id) ON DELETE SET NULL;

UPDATE public.reports
   SET decided_by = reviewed_by
 WHERE decided_by IS NULL
   AND reviewed_by IS NOT NULL
   AND status IN ('RESOLVED', 'DISMISSED');

-- A spoiler is something a post or a comment contains. An account is not a
-- spoiler, so a SPOILER report about a profile is refused.
ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_spoiler_target_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_spoiler_target_check CHECK (
  reason::text <> 'SPOILER'
  OR coalesce(content_type, 'PROFILE') IN (
    'REVIEW', 'DIARY', 'LIST', 'SCREENSHOT', 'CONTENT_COMMENT', 'PROFILE_COMMENT'
  )
);

-- Counting the other open reports about the same item, and how many reports an
-- account has filed, are reads the console makes for every page.
CREATE INDEX IF NOT EXISTS reports_open_content_idx
  ON public.reports (content_id)
  WHERE content_id IS NOT NULL AND status IN ('OPEN', 'REVIEWING');
CREATE INDEX IF NOT EXISTS reports_reporter_idx ON public.reports (reporter_id);

-- `decided_by` follows the status on every path that changes it, the removal
-- functions included, so no path can close a report without naming who did.
CREATE OR REPLACE FUNCTION private.report_decision_bookkeeping()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
begin
  if new.status is distinct from old.status then
    new.decided_by := case
      when new.status::text in ('RESOLVED', 'DISMISSED') then private.current_profile_id()
    end;
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.report_decision_bookkeeping() FROM PUBLIC;

DROP TRIGGER IF EXISTS reports_decision_bookkeeping ON public.reports;
CREATE TRIGGER reports_decision_bookkeeping
  BEFORE UPDATE OF status ON public.reports
  FOR EACH ROW EXECUTE FUNCTION private.report_decision_bookkeeping();

-- A decision is taken against the state the moderator saw. OPEN may be taken,
-- resolved or dismissed; REVIEWING may be resolved, dismissed or released back
-- to OPEN; a closed report stays closed unless the caller names the closed
-- status it is undoing, which reopens it to REVIEWING. Taking over a report
-- somebody else is reviewing also has to be said out loud the same way. Every
-- refusal is 55006 with the report's current status in HINT, which the
-- console answers by refreshing that card.
DROP FUNCTION IF EXISTS public.moderate_report(uuid, text, text);
CREATE OR REPLACE FUNCTION public.moderate_report(
  target_report uuid,
  next_status text,
  note text DEFAULT NULL,
  expected_status text DEFAULT NULL
)
RETURNS public.reports
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  current_row public.reports;
  result public.reports;
  clean_note text := nullif(trim(note), '');
  action_name text;
  allowed boolean;
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if next_status is null
     or next_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED') then
    raise exception 'invalid report status' using errcode = '22023';
  end if;
  if expected_status is not null
     and expected_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED') then
    raise exception 'invalid expected status' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_note, '')) > 1000 then
    raise exception 'moderator note too long' using errcode = '22023';
  end if;

  select * into current_row
  from public.reports
  where id = target_report
  for update;
  if current_row.id is null then
    raise exception 'report not found' using errcode = 'P0002';
  end if;

  if expected_status is not null and current_row.status::text <> expected_status then
    raise exception 'report changed'
      using errcode = '55006', hint = current_row.status::text;
  end if;

  allowed := case current_row.status::text
    when 'OPEN' then next_status in ('REVIEWING', 'RESOLVED', 'DISMISSED')
    when 'REVIEWING' then next_status in ('RESOLVED', 'DISMISSED', 'OPEN')
      or (next_status = 'REVIEWING' and expected_status is not null)
    else next_status = 'REVIEWING' and expected_status is not null
  end;
  if not allowed then
    raise exception 'report already %', lower(current_row.status::text)
      using errcode = '55006', hint = current_row.status::text;
  end if;

  update public.reports
  set
    status = next_status::public."ReportStatus",
    -- Who took it. Deciding a report somebody had taken keeps their name
    -- here; `decided_by` (set by the trigger) says who closed it.
    reviewed_by = case
      when next_status = 'OPEN' then null
      when next_status = 'REVIEWING' then private.current_profile_id()
      else coalesce(
        case when current_row.status::text = 'REVIEWING' then current_row.reviewed_by end,
        private.current_profile_id()
      )
    end,
    moderator_note = coalesce(clean_note, moderator_note),
    reviewed_at = case
      when next_status in ('RESOLVED', 'DISMISSED') then now()
      else null
    end,
    updated_at = now()
  where id = target_report
  returning * into result;

  action_name := case
    when next_status = 'OPEN' then 'REPORT_RELEASED'
    when next_status = 'REVIEWING'
      and current_row.status::text in ('RESOLVED', 'DISMISSED') then 'REPORT_REOPENED'
    when next_status = 'REVIEWING' then 'REPORT_REVIEWING'
    when next_status = 'RESOLVED' then 'REPORT_RESOLVED'
    else 'REPORT_DISMISSED'
  end;
  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), result.target_profile_id, result.id,
    action_name, clean_note,
    jsonb_build_object('from', current_row.status::text, 'to', next_status)
  );
  return result;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_report(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_report(uuid, text, text, text)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. Spoilers: a flag on comments and a staff action that sets it.
-- ---------------------------------------------------------------------------

ALTER TABLE public.content_comments
  ADD COLUMN IF NOT EXISTS contains_spoilers boolean NOT NULL DEFAULT false;
ALTER TABLE public.profile_comments
  ADD COLUMN IF NOT EXISTS contains_spoilers boolean NOT NULL DEFAULT false;

-- Marking a post as a spoiler instead of deleting it. Reviews, sessions and
-- screenshots already had the flag; comments have it from this migration. The
-- same hierarchy as every other action applies, the change is logged under the
-- moderator's name, and a report named here is resolved with it. Marking what
-- is already marked changes nothing and logs nothing.
CREATE OR REPLACE FUNCTION public.moderate_spoiler(
  post_kind text,
  target_post uuid,
  spoilers boolean DEFAULT true,
  reason text DEFAULT NULL,
  target_report uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  author uuid;
  was boolean;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if post_kind is null or post_kind not in (
    'REVIEW', 'DIARY', 'SCREENSHOT', 'CONTENT_COMMENT', 'PROFILE_COMMENT'
  ) then
    raise exception 'invalid content kind' using errcode = '22023';
  end if;
  if spoilers is null then
    raise exception 'spoilers must be true or false' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  if post_kind = 'REVIEW' then
    select profile_id, contains_spoilers into author, was
    from public.reviews where id = target_post for update;
  elsif post_kind = 'DIARY' then
    select profile_id, contains_spoilers into author, was
    from public.diary_entries where id = target_post for update;
  elsif post_kind = 'SCREENSHOT' then
    select profile_id, contains_spoilers into author, was
    from public.screenshots
    where id = target_post and deleted_at is null for update;
  elsif post_kind = 'CONTENT_COMMENT' then
    select author_id, contains_spoilers into author, was
    from public.content_comments
    where id = target_post and deleted_at is null for update;
  else
    select author_id, contains_spoilers into author, was
    from public.profile_comments
    where id = target_post and deleted_at is null for update;
  end if;

  if author is null then
    raise exception 'content not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(author);
  if was = spoilers then return false; end if;

  if post_kind = 'REVIEW' then
    update public.reviews set contains_spoilers = spoilers where id = target_post;
  elsif post_kind = 'DIARY' then
    update public.diary_entries set contains_spoilers = spoilers where id = target_post;
  elsif post_kind = 'SCREENSHOT' then
    update public.screenshots set contains_spoilers = spoilers where id = target_post;
  elsif post_kind = 'CONTENT_COMMENT' then
    update public.content_comments set contains_spoilers = spoilers where id = target_post;
  else
    update public.profile_comments set contains_spoilers = spoilers where id = target_post;
  end if;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = coalesce(reviewed_by, private.current_profile_id()),
      moderator_note = coalesce(clean_reason, moderator_note),
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_id = target_post
      and status in ('OPEN', 'REVIEWING');
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), author, target_report,
    case when spoilers then 'SPOILER_MARKED' else 'SPOILER_UNMARKED' end,
    clean_reason,
    jsonb_build_object('content_id', target_post, 'kind', post_kind)
  );
  return true;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_spoiler(text, uuid, boolean, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_spoiler(text, uuid, boolean, text, uuid)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. What a reader may not see: blocks, and suspended authors.
-- ---------------------------------------------------------------------------

-- One question every read asks about an author: is there a block between the
-- reader and them, or is the author suspended and the reader neither the
-- author nor staff? It replaces `viewer_blocked_with` in the read policies
-- rather than sitting next to it, so each row still costs one call. The
-- suspension rule used to live only on the profile page, the sitemap and the
-- aggregate statistics, and a suspended account's posts kept showing on game
-- pages, feeds and threads.
CREATE OR REPLACE FUNCTION public.author_hidden_from_viewer(author uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select case
    when author is null then false
    when author = private.current_profile_id() then false
    when private.current_profile_id() is not null and exists (
      select 1 from public.blocks
       where (blocker_id = private.current_profile_id() and blocked_id = author)
          or (blocker_id = author and blocked_id = private.current_profile_id())
    ) then true
    when exists (
      select 1 from public.profile_moderation_state state
       where state.profile_id = author
         and (state.banned_until is null or state.banned_until > now())
    ) then not private.is_moderator()
    else false
  end
$$;
REVOKE ALL ON FUNCTION public.author_hidden_from_viewer(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.author_hidden_from_viewer(uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;

ALTER POLICY reviews_visible_read ON public.reviews USING (
  NOT public.author_hidden_from_viewer(profile_id)
  AND (
    visibility = 'PUBLIC'
    OR private.current_profile_id() = profile_id
    OR (visibility = 'FOLLOWERS' AND EXISTS (
      SELECT 1 FROM public.follows
       WHERE follows.follower_id = private.current_profile_id()
         AND follows.following_id = reviews.profile_id
    ))
  )
);

ALTER POLICY diary_visible_read ON public.diary_entries USING (
  open_since IS NULL
  AND NOT public.author_hidden_from_viewer(profile_id)
  AND (
    visibility = 'PUBLIC'
    OR private.current_profile_id() = profile_id
    OR (visibility = 'FOLLOWERS' AND EXISTS (
      SELECT 1 FROM public.follows
       WHERE follows.follower_id = private.current_profile_id()
         AND follows.following_id = diary_entries.profile_id
    ))
  )
);

-- Items, tiers, collaborators and folder entries read the list through this
-- policy, so a suspended author's lists disappear with everything in them.
ALTER POLICY game_lists_visible_read ON public.game_lists USING (
  NOT public.author_hidden_from_viewer(profile_id)
  AND (
    visibility = 'PUBLIC'
    OR private.current_profile_id() = profile_id
    OR (visibility = 'FOLLOWERS' AND EXISTS (
      SELECT 1 FROM public.follows
       WHERE follows.follower_id = private.current_profile_id()
         AND follows.following_id = game_lists.profile_id
    ))
  )
);

ALTER POLICY screenshots_visible_read ON public.screenshots USING (
  (deleted_at IS NULL OR (SELECT private.is_moderator()))
  AND NOT public.author_hidden_from_viewer(profile_id)
  AND (
    visibility = 'PUBLIC'
    OR profile_id = private.current_profile_id()
    OR (visibility = 'FOLLOWERS' AND EXISTS (
      SELECT 1 FROM public.follows
       WHERE follows.follower_id = private.current_profile_id()
         AND follows.following_id = screenshots.profile_id
    ))
  )
);

ALTER POLICY journeys_read ON public.journeys USING (
  NOT public.author_hidden_from_viewer(profile_id)
  AND (
    profile_id = (SELECT private.current_profile_id())
    OR EXISTS (
      SELECT 1 FROM public.diary_entries entry
       WHERE entry.journey_id = journeys.id
         AND entry.open_since IS NULL
         AND (
           entry.visibility = 'PUBLIC'
           OR (entry.visibility = 'FOLLOWERS' AND EXISTS (
             SELECT 1 FROM public.follows
              WHERE follows.follower_id = (SELECT private.current_profile_id())
                AND follows.following_id = journeys.profile_id
           ))
         )
    )
  )
);

ALTER POLICY profile_comments_visible_read ON public.profile_comments USING (
  NOT public.author_hidden_from_viewer(author_id)
  AND NOT public.author_hidden_from_viewer(profile_id)
);

-- A comment is as visible as what it hangs from, and no more visible than its
-- own author: a blocked or suspended commenter's replies under a third
-- party's post are hidden too, the way they always were on profiles.
ALTER POLICY content_comments_visible_read ON public.content_comments USING (
  public.content_comments_visible(content_type, content_id)
  AND NOT public.author_hidden_from_viewer(author_id)
);

CREATE OR REPLACE FUNCTION public.content_comments_visible(target_type text, target_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select case target_type
    when 'list' then exists(select 1 from public.game_lists item where item.id = target_id
      and not public.author_hidden_from_viewer(item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    when 'review' then exists(select 1 from public.reviews item where item.id = target_id
      and not public.author_hidden_from_viewer(item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    when 'screenshot' then exists(select 1 from public.screenshots item where item.id = target_id
      and item.deleted_at is null
      and not public.author_hidden_from_viewer(item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    when 'diary' then exists(select 1 from public.diary_entries item where item.id = target_id
      and not public.author_hidden_from_viewer(item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = private.current_profile_id() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = private.current_profile_id() and following_id = item.profile_id))))
    -- A draft is the owner's alone, so nobody else can reach one to like or
    -- comment on it: `game_award_visible` answers false for them.
    when 'award' then exists(select 1 from public.game_awards item where item.id = target_id
      and not public.author_hidden_from_viewer(item.profile_id)
      and public.game_award_visible(item.id))
    else false end
$$;

CREATE OR REPLACE FUNCTION public.diary_entry_visible(target_entry uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select exists(
    select 1 from public.diary_entries entry
    where entry.id = target_entry
      and entry.open_since is null
      and not public.author_hidden_from_viewer(entry.profile_id)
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

CREATE OR REPLACE FUNCTION public.folder_has_visible_list(target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select exists (
    select 1
      from public.list_folder_items item
      join public.game_lists l on l.id = item.list_id
     where item.folder_id = target
       and not public.author_hidden_from_viewer(l.profile_id)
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

CREATE OR REPLACE FUNCTION public.journey_overview(
  owner uuid,
  game_id integer DEFAULT NULL,
  page_limit integer DEFAULT 24,
  page_offset integer DEFAULT 0,
  target uuid DEFAULT NULL
)
RETURNS TABLE(id uuid, public_id text, igdb_id integer, game_slug character varying, title character varying, status text, started_on date, finished_on date, replay boolean, mastered boolean, difficulty character varying, progress character varying, created_at timestamp with time zone, updated_at timestamp with time zone, minutes bigint, sessions bigint, last_played date, review_public_id text, review_rating integer, copy_id uuid, copy_platform_id integer, copy_platform_name character varying, copy_storefront text, copy_ownership text, copy_medium text, copy_edition character varying)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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
    and not public.author_hidden_from_viewer(j.profile_id)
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

CREATE OR REPLACE FUNCTION public.tierlist_live_ids(target_list uuid)
RETURNS SETOF integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select distinct ti.igdb_id
  from public.game_lists gl
  join public.tierlist_items ti on ti.list_id = gl.id
  where gl.id = target_list
    and exists (
      select 1 from public.user_games ug
      where ug.igdb_id = ti.igdb_id
        and (
          ug.profile_id = gl.profile_id
          or ug.profile_id in (
            select c.profile_id from public.list_collaborators c where c.list_id = gl.id
          )
        )
    )
    and not public.author_hidden_from_viewer(gl.profile_id)
    and (
      gl.visibility = 'PUBLIC'
      or gl.profile_id = private.current_profile_id()
      or private.is_list_collaborator(gl.id)
      or (
        gl.visibility = 'FOLLOWERS'
        and exists (
          select 1 from public.follows
          where follower_id = private.current_profile_id() and following_id = gl.profile_id
        )
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- 6. Threads: hidden authors, the spoiler flag, and replies across a block.
-- ---------------------------------------------------------------------------

-- Gains `contains_spoilers` at the end; callers name the columns they read.
DROP FUNCTION IF EXISTS public.get_content_comments(text, uuid);
CREATE OR REPLACE FUNCTION public.get_content_comments(target_type text, target_id uuid)
RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean, contains_spoilers boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select comment.id, comment.public_id, comment.parent_id, comment.author_id,
    comment.body::text, comment.deleted_at, comment.created_at, comment.updated_at,
    author.username::text, author.display_name::text, author.avatar_url::text,
    author.verified, count(likes.profile_id)::bigint,
    coalesce(bool_or(likes.profile_id = private.current_profile_id()), false),
    comment.contains_spoilers
  from public.content_comments comment
  join public.profiles author on author.id = comment.author_id
  left join public.content_likes likes
    on likes.content_type = 'content_comment' and likes.content_id = comment.id
  where comment.content_type = target_type and comment.content_id = target_id
    and public.content_comments_visible(target_type, target_id)
    and not public.author_hidden_from_viewer(comment.author_id)
  group by comment.id, author.username, author.display_name, author.avatar_url,
    author.verified
  order by comment.created_at
$$;
REVOKE ALL ON FUNCTION public.get_content_comments(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_content_comments(text, uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;

CREATE OR REPLACE FUNCTION public.get_content_comment_counts(target_type text, target_ids uuid[])
RETURNS TABLE(content_id uuid, comment_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select ids.id, count(comment.id)::bigint
  from unnest(target_ids) as ids(id)
  left join public.content_comments comment
    on comment.content_type = target_type
   and comment.content_id = ids.id
   and comment.deleted_at is null
   and public.content_comments_visible(target_type, ids.id)
   and not public.author_hidden_from_viewer(comment.author_id)
  group by ids.id
$$;

-- The post owner was the only person a block was checked against, so two
-- people who had blocked each other could still reply to each other under a
-- third party's review. A reply now checks the comment it answers, too.
CREATE OR REPLACE FUNCTION public.create_content_comment(
  target_type text,
  target_id uuid,
  comment_body text,
  parent_comment uuid DEFAULT NULL
)
RETURNS public.content_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
    if public.users_blocked(private.current_profile_id(), parent_row.author_id) then
      raise exception 'interaction unavailable' using errcode = '42501';
    end if;
    -- A suspended author's comment is not there for this reader to answer.
    if public.author_hidden_from_viewer(parent_row.author_id) then
      raise exception 'parent comment not found' using errcode = 'P0002';
    end if;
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

-- The same rule on profiles: the wall's owner was checked, the person being
-- answered was not.
CREATE OR REPLACE FUNCTION public.create_profile_comment(
  target_profile uuid,
  comment_body text,
  parent_comment uuid DEFAULT NULL
)
RETURNS public.profile_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
    if public.users_blocked(private.current_profile_id(), parent_row.author_id) then
      raise exception 'interaction unavailable' using errcode = '42501';
    end if;
    if public.author_hidden_from_viewer(parent_row.author_id) then
      raise exception 'parent comment not found' using errcode = 'P0002';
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

-- ---------------------------------------------------------------------------
-- 7. Notifications go with what they point at.
-- ---------------------------------------------------------------------------

-- Every cleanup below finds notifications by what they point at; without this
-- each one would read the whole table.
CREATE INDEX IF NOT EXISTS notifications_target_idx
  ON public.notifications (target_id)
  WHERE target_id IS NOT NULL;

-- A comment notification stores the first 80 characters of the comment, so
-- removing an abusive reply left its words in the recipient's inbox. Whether
-- the author deleted it or a moderator removed it, the notifications quoting
-- it and the likes on it go too. The moderator's notice to the author points
-- at the same id and is written after this runs; it is a different kind and
-- is never touched here.
CREATE OR REPLACE FUNCTION private.forget_comment_social()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  delete from public.notifications
   where target_id = old.id
     and kind in (
       'post_comment', 'post_comment_like',
       'screenshot_comment', 'screenshot_comment_like',
       'profile_comment', 'profile_comment_like'
     );
  delete from public.content_likes
   where content_type = case tg_table_name
       when 'profile_comments' then 'profile_comment'
       else 'content_comment'
     end
     and content_id = old.id;
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_comment_social() FROM PUBLIC;

DROP TRIGGER IF EXISTS content_comments_forget_on_remove ON public.content_comments;
CREATE TRIGGER content_comments_forget_on_remove
  AFTER UPDATE OF deleted_at ON public.content_comments
  FOR EACH ROW WHEN (old.deleted_at IS NULL AND new.deleted_at IS NOT NULL)
  EXECUTE FUNCTION private.forget_comment_social();
DROP TRIGGER IF EXISTS content_comments_forget_on_delete ON public.content_comments;
CREATE TRIGGER content_comments_forget_on_delete
  AFTER DELETE ON public.content_comments
  FOR EACH ROW EXECUTE FUNCTION private.forget_comment_social();
DROP TRIGGER IF EXISTS profile_comments_forget_on_remove ON public.profile_comments;
CREATE TRIGGER profile_comments_forget_on_remove
  AFTER UPDATE OF deleted_at ON public.profile_comments
  FOR EACH ROW WHEN (old.deleted_at IS NULL AND new.deleted_at IS NOT NULL)
  EXECUTE FUNCTION private.forget_comment_social();
DROP TRIGGER IF EXISTS profile_comments_forget_on_delete ON public.profile_comments;
CREATE TRIGGER profile_comments_forget_on_delete
  AFTER DELETE ON public.profile_comments
  FOR EACH ROW EXECUTE FUNCTION private.forget_comment_social();

-- What awards and screenshots already did for themselves: a deleted review,
-- session or list takes its likes, its comments and their notifications with
-- it. Comments are deleted rather than left unreachable, and their own
-- trigger above clears what pointed at them. The removal notice a moderator
-- sends points at the deleted post and is written after this runs, under a
-- kind this never matches.
CREATE OR REPLACE FUNCTION private.forget_post_social()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  post_type text := case tg_table_name
    when 'reviews' then 'review'
    when 'diary_entries' then 'diary'
    else 'list'
  end;
begin
  delete from public.notifications
   where target_id = old.id
     and kind = any(case tg_table_name
       when 'reviews' then array['review_like']
       when 'diary_entries' then array['journal_like']
       else array['list_like', 'list_collaborator']
     end);
  delete from public.content_likes
   where content_type = post_type and content_id = old.id;
  delete from public.content_comments
   where content_type = post_type and content_id = old.id;
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_post_social() FROM PUBLIC;

DROP TRIGGER IF EXISTS reviews_forget_social ON public.reviews;
CREATE TRIGGER reviews_forget_social
  AFTER DELETE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION private.forget_post_social();
DROP TRIGGER IF EXISTS diary_entries_forget_social ON public.diary_entries;
CREATE TRIGGER diary_entries_forget_social
  AFTER DELETE ON public.diary_entries
  FOR EACH ROW EXECUTE FUNCTION private.forget_post_social();
DROP TRIGGER IF EXISTS game_lists_forget_social ON public.game_lists;
CREATE TRIGGER game_lists_forget_social
  AFTER DELETE ON public.game_lists
  FOR EACH ROW EXECUTE FUNCTION private.forget_post_social();

-- What was already left behind before these triggers existed. Comments on
-- posts that no longer exist are removed by 0118, which keeps the ones an open
-- report is still about (this file deleted them all before it reached
-- production); their notifications and likes go with them there. A content
-- comment its author removed keeps its likes on the tombstone (0118), so only
-- the likes of comment rows that are gone go here; every removal of a profile
-- comment already deleted its likes, so a tombstone's likes there are debris.
DELETE FROM public.content_likes k
 WHERE (k.content_type = 'review'
        AND NOT EXISTS (SELECT 1 FROM public.reviews r WHERE r.id = k.content_id))
    OR (k.content_type = 'diary'
        AND NOT EXISTS (SELECT 1 FROM public.diary_entries d WHERE d.id = k.content_id))
    OR (k.content_type = 'list'
        AND NOT EXISTS (SELECT 1 FROM public.game_lists l WHERE l.id = k.content_id))
    OR (k.content_type = 'content_comment'
        AND NOT EXISTS (SELECT 1 FROM public.content_comments c
                         WHERE c.id = k.content_id))
    OR (k.content_type = 'profile_comment'
        AND NOT EXISTS (SELECT 1 FROM public.profile_comments c
                         WHERE c.id = k.content_id AND c.deleted_at IS NULL));
DELETE FROM public.notifications n
 WHERE (n.kind IN ('post_comment', 'post_comment_like', 'screenshot_comment', 'screenshot_comment_like')
        AND NOT EXISTS (SELECT 1 FROM public.content_comments c
                         WHERE c.id = n.target_id AND c.deleted_at IS NULL))
    OR (n.kind IN ('profile_comment', 'profile_comment_like')
        AND NOT EXISTS (SELECT 1 FROM public.profile_comments c
                         WHERE c.id = n.target_id AND c.deleted_at IS NULL))
    OR (n.kind = 'review_like'
        AND NOT EXISTS (SELECT 1 FROM public.reviews r WHERE r.id = n.target_id))
    OR (n.kind = 'journal_like'
        AND NOT EXISTS (SELECT 1 FROM public.diary_entries d WHERE d.id = n.target_id))
    OR (n.kind IN ('list_like', 'list_collaborator')
        AND NOT EXISTS (SELECT 1 FROM public.game_lists l WHERE l.id = n.target_id));

-- ---------------------------------------------------------------------------
-- 8. Reviews leave the game's own rating alone unless they mean to change it.
-- ---------------------------------------------------------------------------

-- `quick_rating` is the game's rating, set in steps of ten by the stars on the
-- card. Every review used to overwrite it: a text-only or "recommend" review
-- erased it, and editing an older review rolled it back to that review's
-- score. A review now writes it only when it carries a rating and is the
-- newest review of the game, and an edit only when that rating changed. The
-- score is rounded to the card's steps (10 to 100) so a score_100 review of 87
-- is drawn as 90, not as a value the stars cannot show.
CREATE OR REPLACE FUNCTION public.create_review(
  game_id integer,
  game_slug text,
  review_rating integer DEFAULT NULL,
  review_content text DEFAULT NULL,
  spoilers boolean DEFAULT false,
  review_visibility public."Visibility" DEFAULT 'PUBLIC',
  review_title text DEFAULT NULL,
  review_rating_mode text DEFAULT 'stars_5',
  review_recommended boolean DEFAULT NULL,
  review_mastered boolean DEFAULT false,
  review_replay boolean DEFAULT false,
  review_started_on date DEFAULT NULL,
  review_finished_on date DEFAULT NULL,
  review_platform text DEFAULT NULL,
  review_aspects jsonb DEFAULT '[]'::jsonb,
  review_journey uuid DEFAULT NULL
)
RETURNS public.reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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

  -- The game joins the library either way; only a rated review rates it.
  if review_rating is not null then
    insert into public.user_games(profile_id, igdb_id, game_slug, status, quick_rating)
    values(private.current_profile_id(), game_id, trim(game_slug), 'BACKLOG',
      least(100, greatest(10, round(review_rating / 10.0)::integer * 10)))
    on conflict(profile_id, igdb_id) do update set
      quick_rating = excluded.quick_rating, updated_at = now();
  else
    insert into public.user_games(profile_id, igdb_id, game_slug, status)
    values(private.current_profile_id(), game_id, trim(game_slug), 'BACKLOG')
    on conflict(profile_id, igdb_id) do update set updated_at = now();
  end if;
  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.update_review(
  review_id uuid,
  review_rating integer DEFAULT NULL,
  review_content text DEFAULT NULL,
  spoilers boolean DEFAULT false,
  review_visibility public."Visibility" DEFAULT 'PUBLIC',
  review_title text DEFAULT NULL,
  review_rating_mode text DEFAULT 'stars_5',
  review_recommended boolean DEFAULT NULL,
  review_mastered boolean DEFAULT false,
  review_replay boolean DEFAULT false,
  review_started_on date DEFAULT NULL,
  review_finished_on date DEFAULT NULL,
  review_platform text DEFAULT NULL,
  review_aspects jsonb DEFAULT '[]'::jsonb,
  review_journey uuid DEFAULT NULL
)
RETURNS public.reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.reviews;
declare aspect jsonb;
declare previous_rating integer;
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

  select rating into previous_rating
  from public.reviews
  where id = review_id and profile_id = private.current_profile_id();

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

  if review_rating is not null
     and review_rating is distinct from previous_rating
     and not exists (
       select 1 from public.reviews later
        where later.profile_id = result.profile_id
          and later.igdb_id = result.igdb_id
          and (later.created_at, later.id) > (result.created_at, result.id)
     )
  then
    update public.user_games
       set quick_rating = least(100, greatest(10, round(review_rating / 10.0)::integer * 10)),
           updated_at = now()
     where profile_id = private.current_profile_id() and igdb_id = result.igdb_id;
  end if;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. A run's details can be cleared.
-- ---------------------------------------------------------------------------

-- Every detail is coalesced so that saving one leaves the rest alone, which
-- meant null could never also mean "clear it", and an emptied box did nothing.
-- `clear_fields` names the details to empty, by the names the API uses:
-- status, started_on, finished_on, difficulty, progress, replay, mastered and
-- library_entry_id (the last the same as `clear_copy`). Setting and clearing
-- the same detail at once is refused rather than guessed at, and so is a run
-- that would finish before it started.
DROP FUNCTION IF EXISTS public.update_journey_details(uuid, text, date, date, uuid, boolean, boolean, text, text, boolean);
CREATE OR REPLACE FUNCTION public.update_journey_details(
  target_journey uuid,
  journey_status text DEFAULT NULL,
  started date DEFAULT NULL,
  finished date DEFAULT NULL,
  copy uuid DEFAULT NULL,
  is_replay boolean DEFAULT NULL,
  is_mastered boolean DEFAULT NULL,
  journey_difficulty text DEFAULT NULL,
  journey_progress text DEFAULT NULL,
  clear_copy boolean DEFAULT false,
  clear_fields text[] DEFAULT NULL
)
RETURNS public.journeys
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  result public.journeys;
  current_run public.journeys;
  clearing text[] := coalesce(clear_fields, '{}');
  unknown text;
  next_started date;
  next_finished date;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select field into unknown
  from unnest(clearing) as field
  where field is null or field not in (
    'status', 'started_on', 'finished_on', 'difficulty', 'progress',
    'replay', 'mastered', 'library_entry_id'
  )
  limit 1;
  if found then
    raise exception 'unknown detail to clear: %', coalesce(unknown, 'null')
      using errcode = '22023';
  end if;
  if ('status' = any(clearing) and journey_status is not null)
     or ('started_on' = any(clearing) and started is not null)
     or ('finished_on' = any(clearing) and finished is not null)
     or ('difficulty' = any(clearing) and nullif(trim(coalesce(journey_difficulty, '')), '') is not null)
     or ('progress' = any(clearing) and nullif(trim(coalesce(journey_progress, '')), '') is not null)
     or ('replay' = any(clearing) and is_replay is not null)
     or ('mastered' = any(clearing) and is_mastered is not null)
     or ('library_entry_id' = any(clearing) and copy is not null)
  then
    raise exception 'a detail cannot be set and cleared at once' using errcode = '22023';
  end if;

  select * into current_run from public.journeys
  where id = target_journey and profile_id = private.current_profile_id();
  if current_run.id is null then
    raise exception 'journey not found' using errcode = '42501';
  end if;

  -- The caller's copy, and a copy of the game this run is a run of.
  if copy is not null and not exists(
    select 1 from public.library_entries
    where id = copy and profile_id = private.current_profile_id() and igdb_id = current_run.igdb_id
  ) then
    raise exception 'copy not found' using errcode = '42501';
  end if;

  next_started := case when 'started_on' = any(clearing) then null
                       else coalesce(started, current_run.started_on) end;
  next_finished := case when 'finished_on' = any(clearing) then null
                        else coalesce(finished, current_run.finished_on) end;
  if next_started is not null and next_finished is not null and next_finished < next_started then
    raise exception 'finished before started' using errcode = '22023';
  end if;

  update public.journeys set
    status = case when 'status' = any(clearing) then null
                  else coalesce(journey_status, status) end,
    started_on = next_started,
    finished_on = next_finished,
    library_entry_id = case
      when clear_copy or 'library_entry_id' = any(clearing) then null
      else coalesce(copy, library_entry_id)
    end,
    replay = case when 'replay' = any(clearing) then null
                  else coalesce(is_replay, replay) end,
    mastered = case when 'mastered' = any(clearing) then null
                    else coalesce(is_mastered, mastered) end,
    difficulty = case when 'difficulty' = any(clearing) then null
      else coalesce(nullif(trim(coalesce(journey_difficulty, '')), ''), difficulty) end,
    progress = case when 'progress' = any(clearing) then null
      else coalesce(nullif(trim(coalesce(journey_progress, '')), ''), progress) end,
    updated_at = now()
  where id = target_journey and profile_id = private.current_profile_id()
  returning * into result;
  return result;
end;
$$;
REVOKE ALL ON FUNCTION public.update_journey_details(uuid, text, date, date, uuid, boolean, boolean, text, text, boolean, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_journey_details(uuid, text, date, date, uuid, boolean, boolean, text, text, boolean, text[])
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 10. Tier lists keep their games on the board.
-- ---------------------------------------------------------------------------

-- A tier list's board reads `tierlist_items`; a row in `game_list_items` for
-- one was drawn nowhere, yet marked the game "already in it" for good and
-- counted towards the game's community numbers. The add-to-list picker wrote
-- exactly that. Refused at the table, so no path (the picker's function or a
-- direct insert under the collaborator policies) can write one again.
CREATE OR REPLACE FUNCTION private.guard_list_item_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if exists (select 1 from public.game_lists where id = new.list_id and kind = 'TIERLIST') then
    raise exception 'a tier list takes games on its board' using errcode = '22023';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_list_item_kind() FROM PUBLIC;

DROP TRIGGER IF EXISTS game_list_items_kind_guard ON public.game_list_items;
CREATE TRIGGER game_list_items_kind_guard
  BEFORE INSERT OR UPDATE OF list_id ON public.game_list_items
  FOR EACH ROW EXECUTE FUNCTION private.guard_list_item_kind();

-- The invisible rows already written. On the local test fixture this removed
-- 7 rows; the count in production is whatever the picker wrote there, and the
-- NOTICE below reports it when the migration is applied. Runs before the
-- updated_at trigger exists, so cleaning up does not reorder anybody's lists.
DO $$
declare removed integer;
begin
  delete from public.game_list_items item
   using public.game_lists list
   where list.id = item.list_id and list.kind = 'TIERLIST';
  get diagnostics removed = row_count;
  raise notice 'removed % tier list rows from game_list_items', removed;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. A list's updated_at follows its games.
-- ---------------------------------------------------------------------------

-- Only marks and tier list saves touched `updated_at`, so adding, removing,
-- reordering or annotating games left a list "not updated" and the Recent sort
-- and its cursor wrong. One trigger per statement, so a reorder that moves
-- many rows writes the list once.
CREATE OR REPLACE FUNCTION private.touch_list_from_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if tg_op = 'DELETE' then
    update public.game_lists set updated_at = now()
     where id in (select distinct list_id from old_items);
  else
    update public.game_lists set updated_at = now()
     where id in (select distinct list_id from new_items);
  end if;
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.touch_list_from_items() FROM PUBLIC;

DROP TRIGGER IF EXISTS game_list_items_touch_insert ON public.game_list_items;
CREATE TRIGGER game_list_items_touch_insert
  AFTER INSERT ON public.game_list_items
  REFERENCING NEW TABLE AS new_items
  FOR EACH STATEMENT EXECUTE FUNCTION private.touch_list_from_items();
DROP TRIGGER IF EXISTS game_list_items_touch_update ON public.game_list_items;
CREATE TRIGGER game_list_items_touch_update
  AFTER UPDATE ON public.game_list_items
  REFERENCING NEW TABLE AS new_items
  FOR EACH STATEMENT EXECUTE FUNCTION private.touch_list_from_items();
DROP TRIGGER IF EXISTS game_list_items_touch_delete ON public.game_list_items;
CREATE TRIGGER game_list_items_touch_delete
  AFTER DELETE ON public.game_list_items
  REFERENCING OLD TABLE AS old_items
  FOR EACH STATEMENT EXECUTE FUNCTION private.touch_list_from_items();

-- ---------------------------------------------------------------------------
-- 12. The export carries everything a person made; clearing the library
--     clears its copies.
-- ---------------------------------------------------------------------------

-- Lists used to arrive without their games. Each list now carries its items in
-- order, and a tier list its tiers and placed games; copies, awards, likes,
-- folders, ignored games, drafts and the profile layout come along. Keys are
-- only added, so a reader of the earlier file keeps working.
CREATE OR REPLACE FUNCTION public.export_account_data()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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
    )
  )
  where private.current_profile_id() is not null
$$;

-- "Every saved game" includes the copies of it: clearing the library left them
-- behind, so the Copies shelf still listed games the library no longer had.
CREATE OR REPLACE FUNCTION public.erase_account_data(category text)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
    delete from public.library_entries where profile_id = caller;
    get diagnostics step = row_count; removed := removed + step;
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

-- ---------------------------------------------------------------------------
-- 4. What the console reads (last, because it reads every column added above).
-- ---------------------------------------------------------------------------

-- A person as the console draws them, or null when the account is gone.
CREATE OR REPLACE FUNCTION private.moderation_party(account uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'role', p.role,
    'suspended', exists (
      select 1 from public.profile_moderation_state state
       where state.profile_id = p.id
         and (state.banned_until is null or state.banned_until > now())
    )
  )
  from public.profiles p
  where p.id = account
$$;
REVOKE ALL ON FUNCTION private.moderation_party(uuid) FROM PUBLIC;

-- Where a comment was posted: enough to name it and link to it.
CREATE OR REPLACE FUNCTION private.moderation_post_ref(post_type text, post uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select coalesce(
    case post_type
      when 'review' then (
        select jsonb_build_object('kind', 'REVIEW', 'id', r.id, 'public_id', r.public_id,
          'exists', true, 'title', r.title, 'igdb_id', r.igdb_id, 'game_slug', r.game_slug,
          'owner', private.moderation_party(r.profile_id))
          from public.reviews r where r.id = post)
      when 'diary' then (
        select jsonb_build_object('kind', 'DIARY', 'id', d.id, 'public_id', d.public_id,
          'exists', true, 'title', null, 'played_on', d.played_on, 'igdb_id', d.igdb_id,
          'game_slug', d.game_slug, 'owner', private.moderation_party(d.profile_id))
          from public.diary_entries d where d.id = post)
      when 'list' then (
        select jsonb_build_object('kind', 'LIST', 'id', l.id, 'public_id', l.public_id,
          'exists', true, 'title', l.name, 'list_kind', l.kind,
          'owner', private.moderation_party(l.profile_id))
          from public.game_lists l where l.id = post)
      when 'screenshot' then (
        select jsonb_build_object('kind', 'SCREENSHOT', 'id', s.id, 'public_id', s.public_id,
          'exists', true, 'deleted', s.deleted_at is not null, 'title', s.description,
          'igdb_id', s.igdb_id, 'game_slug', s.game_slug,
          'owner', private.moderation_party(s.profile_id))
          from public.screenshots s where s.id = post)
      when 'award' then (
        select jsonb_build_object('kind', 'AWARD', 'id', a.id, 'public_id', a.public_id,
          'exists', true, 'title', a.name, 'year', a.year,
          'owner', private.moderation_party(a.profile_id))
          from public.game_awards a where a.id = post)
      when 'profile' then (
        select jsonb_build_object('kind', 'PROFILE', 'id', p.id, 'exists', true,
          'title', p.display_name, 'username', p.username,
          'owner', private.moderation_party(p.id))
          from public.profiles p where p.id = post)
    end,
    jsonb_build_object('kind', upper(post_type), 'id', post, 'exists', false)
  )
$$;
REVOKE ALL ON FUNCTION private.moderation_post_ref(text, uuid) FROM PUBLIC;

-- The thing a report is about, whatever kind it is. Lists, reviews and
-- sessions reached the queue as a raw kind and an id with nothing to act on;
-- this gives every kind a title or excerpt, its owner, its game where it has
-- one, the ids a link needs, and whether it still exists (`exists`) or was
-- removed and kept as a tombstone (`deleted`).
CREATE OR REPLACE FUNCTION private.moderation_report_target(report_kind text, report_content uuid, report_account uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref(c.content_type, c.content_id))
         from public.content_comments c where c.id = report_content),
      jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', report_content, 'exists', false))
    when 'PROFILE_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = report_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', report_content, 'exists', false))
    else jsonb_build_object('kind', report_kind, 'id', report_content, 'exists', false)
  end
$$;
REVOKE ALL ON FUNCTION private.moderation_report_target(text, uuid, uuid) FROM PUBLIC;

-- The report queue. Filters by status (or ALL), reason and target kind. The
-- active statuses (OPEN, REVIEWING) default to oldest first, because the
-- oldest report has waited longest, and put the reasons that cannot wait
-- (CHILD_SAFETY, SELF_HARM, VIOLENCE) above everything else; the closed ones
-- default to newest first. `sort` overrides the direction, never the
-- critical-first rule. Each row says how many other open reports name the
-- same item (or the same account, for a profile report) and the same account
-- at all, and carries `total_count` for the pager. Staff only: anybody else
-- gets no rows, like the other moderation readers.
CREATE OR REPLACE FUNCTION public.moderation_reports(
  report_status text DEFAULT 'OPEN',
  report_reason text DEFAULT NULL,
  target_kind text DEFAULT NULL,
  sort text DEFAULT NULL,
  page_limit integer DEFAULT 12,
  page_offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid,
  reporter_id uuid,
  target_profile_id uuid,
  content_type text,
  content_id uuid,
  reason text,
  details text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  moderator_note text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  decided_by uuid,
  critical boolean,
  same_target_open integer,
  same_account_open integer,
  total_count bigint,
  target jsonb,
  reporter jsonb,
  reviewer jsonb,
  decider jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
declare
  wanted_status text := coalesce(report_status, 'OPEN');
  active boolean;
  oldest boolean;
begin
  if not (select private.is_moderator()) then
    return;
  end if;
  if wanted_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED', 'ALL') then
    raise exception 'invalid report status' using errcode = '22023';
  end if;
  if report_reason is not null and report_reason not in (
    select unnest(enum_range(null::public."ReportReason"))::text
  ) then
    raise exception 'invalid report reason' using errcode = '22023';
  end if;
  if target_kind is not null and target_kind not in (
    'PROFILE', 'REVIEW', 'LIST', 'SCREENSHOT', 'DIARY', 'PROFILE_COMMENT', 'CONTENT_COMMENT'
  ) then
    raise exception 'invalid target kind' using errcode = '22023';
  end if;
  if sort is not null and sort not in ('oldest', 'newest') then
    raise exception 'invalid sort' using errcode = '22023';
  end if;
  active := wanted_status in ('OPEN', 'REVIEWING');
  oldest := coalesce(sort = 'oldest', active);

  return query
  with filtered as (
    select r.*,
      r.reason::text in ('CHILD_SAFETY', 'SELF_HARM', 'VIOLENCE') as is_critical
    from public.reports r
    where (wanted_status = 'ALL' or r.status::text = wanted_status)
      and (report_reason is null or r.reason::text = report_reason)
      and (target_kind is null or coalesce(r.content_type, 'PROFILE') = target_kind)
  ),
  page as (
    select f.*,
      count(*) over () as total,
      row_number() over (order by
        case when active and f.is_critical then 0 else 1 end,
        case when oldest then f.created_at end asc,
        case when not oldest then f.created_at end desc,
        f.id) as place
    from filtered f
    order by place
    limit greatest(1, least(coalesce(page_limit, 12), 100))
    offset greatest(0, coalesce(page_offset, 0))
  )
  select p.id, p.reporter_id, p.target_profile_id, p.content_type::text, p.content_id,
    p.reason::text, p.details::text, p.status::text, p.created_at, p.updated_at,
    p.moderator_note::text, p.reviewed_at, p.reviewed_by, p.decided_by,
    p.is_critical,
    (select count(*)::integer from public.reports other
      where other.id <> p.id
        and other.status in ('OPEN', 'REVIEWING')
        and case when p.content_id is not null
          then other.content_id = p.content_id
               and other.content_type is not distinct from p.content_type
          else coalesce(other.content_type, 'PROFILE') = 'PROFILE'
               and other.target_profile_id = p.target_profile_id
        end),
    (select count(*)::integer from public.reports other
      where other.id <> p.id
        and other.status in ('OPEN', 'REVIEWING')
        and other.target_profile_id = p.target_profile_id),
    p.total,
    private.moderation_report_target(p.content_type::text, p.content_id, p.target_profile_id),
    private.moderation_party(p.reporter_id),
    private.moderation_party(p.reviewed_by),
    private.moderation_party(p.decided_by)
  from page p
  order by p.place;
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_reports(text, text, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_reports(text, text, text, text, integer, integer)
  TO uloggd_authenticated, uloggd_backend;

-- The status tabs' counts under the same reason and kind filters.
CREATE OR REPLACE FUNCTION public.moderation_report_counts(
  report_reason text DEFAULT NULL,
  target_kind text DEFAULT NULL
)
RETURNS TABLE(status text, report_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select s.value::text, count(r.id)
  from unnest(enum_range(null::public."ReportStatus")) as s(value)
  left join public.reports r
    on r.status = s.value
   and (report_reason is null or r.reason::text = report_reason)
   and (target_kind is null or coalesce(r.content_type, 'PROFILE') = target_kind)
  where (select private.is_moderator())
  group by s.value
  order by s.value
$$;
REVOKE ALL ON FUNCTION public.moderation_report_counts(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_report_counts(text, text)
  TO uloggd_authenticated, uloggd_backend;

-- One kind of entry from an account's record, newest first.
CREATE OR REPLACE FUNCTION private.moderation_history(account uuid, actions text[], max_rows integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select coalesce(jsonb_agg(entry.value order by entry.at desc, entry.id desc), '[]'::jsonb)
  from (
    select a.id, a.created_at as at,
      jsonb_build_object(
        'id', a.id, 'action', a.action, 'reason', a.reason, 'created_at', a.created_at,
        'report_id', a.report_id, 'metadata', a.metadata,
        'moderator_id', a.moderator_id, 'moderator_username', m.username,
        'moderator_deleted', a.moderator_id is null
      ) as value
    from public.moderation_actions a
    left join public.profiles m on m.id = a.moderator_id
    where a.target_profile_id = account and a.action = any(actions)
    order by a.created_at desc, a.id desc
    limit max_rows
  ) entry
$$;
REVOKE ALL ON FUNCTION private.moderation_history(uuid, text[], integer) FROM PUBLIC;

-- What a moderator needs before deciding about a person: how old the account
-- is, whether it is suspended now, its warnings, bans and removals with their
-- dates and reasons (the 50 newest of each, with full counts), how often it
-- has been reported and how many of those are open, and how often it reports
-- others and how many of those were dismissed.
CREATE OR REPLACE FUNCTION public.moderation_account_record(target_profile uuid)
RETURNS TABLE(
  profile_id uuid,
  username text,
  display_name text,
  avatar_url text,
  role public."AccountRole",
  verified boolean,
  created_at timestamptz,
  account_age_days integer,
  suspended boolean,
  banned_at timestamptz,
  banned_until timestamptz,
  ban_reason text,
  banned_by uuid,
  warning_count integer,
  ban_count integer,
  removal_count integer,
  reports_received integer,
  open_reports_against integer,
  reports_filed integer,
  reports_filed_dismissed integer,
  warnings jsonb,
  bans jsonb,
  removals jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select p.id, p.username::text, p.display_name::text, p.avatar_url::text, p.role,
    p.verified, p.created_at,
    (current_date - p.created_at::date)::integer,
    state.profile_id is not null
      and (state.banned_until is null or state.banned_until > now()),
    state.banned_at, state.banned_until, state.reason::text, state.moderated_by,
    (select count(*)::integer from public.moderation_actions a
      where a.target_profile_id = p.id and a.action = 'USER_WARNED'),
    (select count(*)::integer from public.moderation_actions a
      where a.target_profile_id = p.id and a.action = 'USER_BANNED'),
    (select count(*)::integer from public.moderation_actions a
      where a.target_profile_id = p.id and a.action in (
        'COMMENT_REMOVED', 'SCREENSHOT_REMOVED', 'REVIEW_REMOVED', 'ENTRY_REMOVED', 'LIST_REMOVED')),
    (select count(*)::integer from public.reports r where r.target_profile_id = p.id),
    (select count(*)::integer from public.reports r
      where r.target_profile_id = p.id and r.status in ('OPEN', 'REVIEWING')),
    (select count(*)::integer from public.reports r where r.reporter_id = p.id),
    (select count(*)::integer from public.reports r
      where r.reporter_id = p.id and r.status = 'DISMISSED'),
    private.moderation_history(p.id, array['USER_WARNED'], 50),
    private.moderation_history(p.id, array['USER_BANNED', 'USER_UNBANNED'], 50),
    private.moderation_history(p.id, array[
      'COMMENT_REMOVED', 'SCREENSHOT_REMOVED', 'REVIEW_REMOVED', 'ENTRY_REMOVED',
      'LIST_REMOVED', 'SPOILER_MARKED', 'SPOILER_UNMARKED'], 50)
  from public.profiles p
  left join public.profile_moderation_state state on state.profile_id = p.id
  where p.id = target_profile
    and (select private.is_moderator())
$$;
REVOKE ALL ON FUNCTION public.moderation_account_record(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_account_record(uuid)
  TO uloggd_authenticated, uloggd_backend;

-- The audit log, filterable by moderator (id), action and the target's handle
-- (exact, case-insensitive, with or without the @). A moderator whose account
-- was deleted reads as `moderator_deleted` with no name: the entry stays, the
-- person does not.
CREATE OR REPLACE FUNCTION public.moderation_audit_log(
  by_moderator uuid DEFAULT NULL,
  with_action text DEFAULT NULL,
  target_handle text DEFAULT NULL,
  page_limit integer DEFAULT 12,
  page_offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid,
  moderator_id uuid,
  moderator_username text,
  moderator_display_name text,
  moderator_avatar_url text,
  moderator_deleted boolean,
  target_profile_id uuid,
  target_username text,
  target_display_name text,
  target_avatar_url text,
  report_id uuid,
  action text,
  reason text,
  metadata jsonb,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select a.id, a.moderator_id, m.username::text, m.display_name::text, m.avatar_url::text,
    a.moderator_id is null,
    a.target_profile_id, t.username::text, t.display_name::text, t.avatar_url::text,
    a.report_id, a.action::text, a.reason::text, a.metadata, a.created_at,
    count(*) over ()
  from public.moderation_actions a
  left join public.profiles m on m.id = a.moderator_id
  left join public.profiles t on t.id = a.target_profile_id
  where (select private.is_moderator())
    and (by_moderator is null or a.moderator_id = by_moderator)
    and (nullif(btrim(coalesce(with_action, '')), '') is null or a.action = btrim(with_action))
    and (
      nullif(ltrim(btrim(coalesce(target_handle, '')), '@'), '') is null
      or lower(t.username) = lower(ltrim(btrim(target_handle), '@'))
    )
  order by a.created_at desc, a.id desc
  limit greatest(1, least(coalesce(page_limit, 12), 100))
  offset greatest(0, coalesce(page_offset, 0))
$$;
REVOKE ALL ON FUNCTION public.moderation_audit_log(uuid, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_audit_log(uuid, text, text, integer, integer)
  TO uloggd_authenticated, uloggd_backend;

-- Who can appear in the moderator filter.
CREATE OR REPLACE FUNCTION public.moderation_staff()
RETURNS TABLE(id uuid, username text, display_name text, avatar_url text, role public."AccountRole")
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select p.id, p.username::text, p.display_name::text, p.avatar_url::text, p.role
  from public.profiles p
  where (select private.is_moderator())
    and p.role in ('MODERATOR', 'ADMIN')
  order by lower(p.username) nulls last, p.id
$$;
REVOKE ALL ON FUNCTION public.moderation_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_staff()
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- The home feed reads the newest reviews, sessions and screenshots of
-- everybody, in `created_at desc, id desc` order under the read policies.
-- The only indexes in that order were partial (PUBLIC only), which the
-- policy-filtered query cannot use, so every home page scanned each table and
-- ran the visibility check on every row before keeping thirty. These let it
-- walk the newest rows and stop once the page is full.
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS reviews_created_id_idx
  ON public.reviews (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS diary_entries_created_id_idx
  ON public.diary_entries (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS screenshots_created_id_idx
  ON public.screenshots (created_at DESC, id DESC);
