-- The moderation console reads cases, not reports.
--
-- Several reports about the same thing are one case: content reports by the
-- content (`<KIND>:<content id>`), profile reports by the account
-- (`PROFILE:<profile id>`). A report that names neither (an account report
-- whose account was deleted) is a case of its own (`REPORT:<report id>`). A
-- case is open while any of its reports is OPEN or REVIEWING. What this adds:
--
--  1. `moderation_cases`, the queue of cases with a priority, filters, search
--     and paging, and `moderation_case`, one case in full: its content, every
--     report with how reliable its reporter has been, the audit lines about
--     it, the author's record and the author's other open cases.
--  2. `moderation_overview`, the numbers above the queue.
--  3. `moderate_reports`, one decision over many reports (a whole case, or a
--     selection of cases) in one call: taking, releasing, resolving,
--     dismissing and undoing, each report under `moderate_report`'s own rules
--     and answered on its own.
--  4. A warning, a suspension, a removal or a spoiler mark taken from a case
--     can name the case's reports and resolves them in the same transaction.
--     It used to leave them open, and the audit line had no report to link to.
--  5. An index on `moderation_actions.report_id`, which the case history reads
--     by and which deleting a report (with its reporter's account) used to
--     scan the whole log for, to set the column null.
--  6. A release gives back only the caller's own claim. "Devolver a fila"
--     released a report another moderator had taken over since the console
--     last looked, because a decision checked the status and not who held it.
--     `moderate_report` now refuses that with 55006, so the single decision
--     and the bulk one both hold it.
--
-- The build running before this one keeps working. Nothing it calls is
-- dropped, and the one function it calls that is replaced, `moderate_report`,
-- keeps its signature and result and gains one refusal it already maps (55006,
-- answered by refreshing the card): it offers a release only on reports it
-- shows as the caller's own, and its undo reopens to REVIEWING, which the new
-- rule does not touch. Every other function here is new, and the sanctions and
-- removals that resolve a case's reports are new overloads with one more
-- parameter and no defaults, so every call the previous build makes (named or
-- positional, three to five arguments) still resolves to the function it
-- called before, and only a call that passes `target_reports` reaches the new
-- one. A default on the new parameter would have made those calls ambiguous,
-- and dropping the old signatures (as 0116 did for `moderate_report`) would
-- have replaced functions the previous build is still calling.
--
-- Safe to run twice: functions are replaced, the index is IF NOT EXISTS.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. What a case is, and how much each reason weighs.
-- ---------------------------------------------------------------------------

-- The case a report belongs to. Content reports group by the content, profile
-- reports by the account; a report with neither (its account was deleted, so
-- the target went null) stands alone under its own id. Built from the columns
-- alone, so every reader computes the same key for the same row.
CREATE OR REPLACE FUNCTION private.moderation_case_key(
  report_kind text,
  report_content uuid,
  report_account uuid,
  report_id uuid
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  select case
    when coalesce(report_kind, 'PROFILE') <> 'PROFILE' and report_content is not null
      then report_kind || ':' || report_content::text
    when coalesce(report_kind, 'PROFILE') = 'PROFILE' and report_account is not null
      then 'PROFILE:' || report_account::text
    else 'REPORT:' || report_id::text
  end
$$;
REVOKE ALL ON FUNCTION private.moderation_case_key(text, uuid, uuid, uuid) FROM PUBLIC;

-- How serious a reason is, for the priority below and for listing a case's
-- reasons worst first. The three critical reasons share the top weight; a
-- spoiler is the lightest thing anybody can report.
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

-- ---------------------------------------------------------------------------
-- 2. The cases.
-- ---------------------------------------------------------------------------

/**
 * Every case under the filters, without the JSON a page draws, so that the
 * queue can count and sort all of them and build the expensive parts only
 * for the page it returns. The overview and a case's "other cases" read it
 * too. Called only by the definer functions below (no grant).
 *
 * What a row says about its reports reads the case's OPEN and REVIEWING
 * reports while it is open, and all of them once it is closed: an old,
 * dismissed report about something reported again is history, not part of
 * what is waiting now. `open_count` and `report_count` count what they say,
 * and `reporter_count` counts the people behind `report_count`, every report
 * of the case, so that "N reports from M people" reads one set; the
 * priority's volume counts only the people behind the open reports.
 *
 * Status: OPEN while any report is OPEN, REVIEWING while every open report
 * has been taken, and once closed, the status of the decision taken last
 * (RESOLVED on a tie). `claimed_by` is whoever took an open report most
 * recently.
 *
 * Priority (higher first):
 *
 *   severity  the weight of the worst reason (private.moderation_reason_weight:
 *             CHILD_SAFETY, SELF_HARM, VIOLENCE 100; HATE_SPEECH,
 *             SEXUAL_CONTENT 50; HARASSMENT, PRIVACY 45; IMPERSONATION 35;
 *             SPAM 25; OTHER 20; SPOILER 5)
 *   volume    least(30, round(12 * ln(distinct reporters of the open
 *             reports, or of all reports once closed))): 0 for one person, 8
 *             for two, 13 for three, 19 for five, 28 for ten, so each new
 *             voice counts for less than the one before
 *   history   least(30, 10 * upheld actions against the author in the last
 *             90 days), where upheld means a warning, a suspension or a
 *             removal of their content
 *   waiting   least(30, hours since the oldest open report / 4): 6 after a
 *             day, 30 after five days; 0 once the case is closed
 *
 *   priority = 1000 if any reason is critical, else 0
 *              + severity + volume + history + waiting
 *
 * The 1000 keeps every critical case above every other whatever the rest
 * adds up to (at most 100 + 30 + 30 + 30). Level: `critical` when a reason is
 * critical, `low` when every reason is SPOILER, `high` when severity, volume
 * and history together reach 50, `normal` otherwise. Waiting moves a case up
 * the queue but never changes its level, so an old spam report is shown
 * first among its peers without being drawn as urgent.
 */
CREATE OR REPLACE FUNCTION private.moderation_case_index(
  case_status text,
  report_reason text,
  target_kind text,
  search_term text,
  case_keys text[],
  by_author uuid
)
RETURNS TABLE(
  case_key text,
  content_type text,
  content_id uuid,
  author_id uuid,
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
  decided_at timestamptz,
  claimed_by uuid,
  claimed_by_me boolean,
  report_ids uuid[],
  report_statuses text[],
  author_upheld_90d integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
begin
  -- EXECUTE plans the statement on every call with the filters' values in
  -- hand. Planned once with placeholders instead (a SQL function, or a cached
  -- plan after a few calls), every "filter is null or ..." test was estimated
  -- to keep almost nothing, and with 20,000 reports the planner rescanned one
  -- aggregate per case and took half a minute; planned with the values, the
  -- unused filters fold away and the same read takes a fraction of a second.
  -- A case's reasons are counted from its own short list rather than by
  -- joining a second aggregate, for the same reason.
  return query execute $q$
    with matched as (
      select p.id
        from public.profiles p
       where $4 is not null
         and (starts_with(lower(p.username), $4)
              or starts_with(lower(p.display_name), $4))
    ),
    keyed as (
      select r.id, r.reporter_id, r.target_profile_id, r.reason::text as reason,
        r.status::text as state, r.created_at, r.updated_at, r.reviewed_by,
        r.reviewed_at, coalesce(r.content_type::text, 'PROFILE') as kind,
        r.content_id,
        private.moderation_case_key(r.content_type::text, r.content_id,
          r.target_profile_id, r.id) as key,
        r.status in ('OPEN', 'REVIEWING') as is_open,
        r.reporter_id in (select mr.id from matched mr) as reporter_matches
      from public.reports r
      where ($3 is null or coalesce(r.content_type::text, 'PROFILE') = $3)
        and ($6 is null or r.target_profile_id = $6)
    ),
    members as (
      select k.*,
        bool_or(k.is_open) over (partition by k.key) as case_open
      from keyed k
      where $5 is null or k.key = any($5)
    ),
    grouped as (
      select m.key,
        min(m.kind) as kind,
        (array_agg(m.content_id) filter (
          where m.kind <> 'PROFILE' and m.content_id is not null))[1] as content_id,
        (array_agg(m.target_profile_id order by m.created_at desc, m.id desc) filter (
          where m.target_profile_id is not null))[1] as author_id,
        bool_or(m.case_open) as is_open,
        (count(*) filter (where m.is_open))::integer as open_count,
        count(*)::integer as report_count,
        count(distinct m.reporter_id)::integer as reporter_count,
        (count(distinct m.reporter_id) filter (where m.is_open = m.case_open))::integer as voices,
        array_agg(m.reason) filter (where m.is_open = m.case_open) as reason_list,
        max(private.moderation_reason_weight(m.reason)) filter (
          where m.is_open = m.case_open) as severity,
        coalesce(bool_or(m.reason in ('CHILD_SAFETY', 'SELF_HARM', 'VIOLENCE')) filter (
          where m.is_open = m.case_open), false) as critical,
        coalesce(bool_and(m.reason = 'SPOILER') filter (
          where m.is_open = m.case_open), false) as spoiler_only,
        coalesce(bool_or(m.reason = $2) filter (
          where m.is_open = m.case_open), false) as has_reason,
        min(m.created_at) filter (where m.is_open = m.case_open) as first_reported_at,
        max(m.created_at) filter (where m.is_open = m.case_open) as last_reported_at,
        max(m.reviewed_at) filter (where not m.is_open) as last_decided_at,
        (array_agg(m.state order by m.reviewed_at desc nulls last, m.state desc, m.id) filter (
          where not m.is_open))[1] as closed_state,
        coalesce(bool_or(m.state = 'OPEN'), false) as any_untaken,
        coalesce(bool_or(m.state = 'REVIEWING'), false) as any_taken,
        (array_agg(m.reviewed_by order by m.updated_at desc, m.id desc) filter (
          where m.state = 'REVIEWING' and m.reviewed_by is not null))[1] as claimed_by,
        coalesce(bool_or(m.state = 'REVIEWING'
          and m.reviewed_by = (select private.current_profile_id())), false) as claimed_by_me,
        array_agg(m.id order by m.created_at, m.id) filter (
          where m.is_open = m.case_open) as report_ids,
        array_agg(m.state order by m.created_at, m.id) filter (
          where m.is_open = m.case_open) as report_statuses,
        coalesce(bool_or(m.reporter_matches), false) as reporter_matches
      from members m
      group by m.key
    ),
    filtered as (
      select g.*
      from grouped g
      where case coalesce($1, 'ALL')
          when 'OPEN' then g.is_open
          when 'REVIEWING' then g.is_open and g.any_taken
          when 'MINE' then g.is_open and g.claimed_by_me
          when 'RESOLVED' then not g.is_open and g.closed_state = 'RESOLVED'
          when 'DISMISSED' then not g.is_open and g.closed_state = 'DISMISSED'
          else true
        end
        and ($2 is null or g.has_reason)
        and ($4 is null
          or g.author_id in (select mt.id from matched mt)
          or g.reporter_matches)
    ),
    upheld as (
      select a.target_profile_id as author_id, count(*)::integer as n
      from public.moderation_actions a
      where a.target_profile_id in (select f.author_id from filtered f)
        and a.created_at > now() - interval '90 days'
        and a.action in ('USER_WARNED', 'USER_BANNED', 'COMMENT_REMOVED',
          'SCREENSHOT_REMOVED', 'REVIEW_REMOVED', 'ENTRY_REMOVED', 'LIST_REMOVED')
      group by a.target_profile_id
    ),
    scored as (
      select f.*,
        coalesce(u.n, 0) as upheld,
        f.severity
          + least(30, round(12 * ln(greatest(f.voices, 1))))::integer
          + least(30, 10 * coalesce(u.n, 0)) as base,
        case when f.is_open then greatest(0, least(30,
          floor(extract(epoch from now() - f.first_reported_at) / 14400)))::integer
          else 0 end as waiting
      from filtered f
      left join upheld u on u.author_id = f.author_id
    )
    select s.key, s.kind, s.content_id, s.author_id,
      case
        when s.is_open and s.any_untaken then 'OPEN'
        when s.is_open then 'REVIEWING'
        else s.closed_state
      end,
      s.open_count, s.report_count, s.reporter_count,
      (select jsonb_agg(jsonb_build_object('reason', x.reason, 'count', x.n)
          order by private.moderation_reason_weight(x.reason) desc, x.n desc, x.reason)
         from (select listed.value as reason, count(*)::integer as n
                 from unnest(s.reason_list) listed(value)
                group by listed.value) x),
      s.critical,
      (case when s.critical then 1000 else 0 end) + s.base + s.waiting,
      case
        when s.critical then 'critical'
        when s.spoiler_only then 'low'
        when s.base >= 50 then 'high'
        else 'normal'
      end,
      s.first_reported_at, s.last_reported_at,
      case when s.is_open then null else s.last_decided_at end,
      s.claimed_by, s.claimed_by_me, s.report_ids, s.report_statuses, s.upheld
    from scored s
  $q$
  using case_status, report_reason, target_kind, search_term, case_keys, by_author;
end;
$fn$;
REVOKE ALL ON FUNCTION private.moderation_case_index(text, text, text, text, text[], uuid) FROM PUBLIC;

/**
 * The case queue. Staff only: anybody else gets no rows, like the other
 * moderation readers.
 *
 * `case_status`: OPEN (every open case), REVIEWING (open cases somebody has
 * taken a report of), MINE (open cases with a report the caller has taken),
 * RESOLVED, DISMISSED (closed cases by their last decision) or ALL.
 * `report_reason` keeps cases with a report of that reason, `target_kind`
 * cases of that kind (PROFILE or a content type). `sort`: priority (the
 * default; highest first, then the longest waiting), oldest (first report
 * first) or newest (last decision or last report first). `search` keeps
 * cases whose author or one of whose reporters has a handle or display name
 * starting with it (at least two characters, a leading @ ignored). `case_keys`
 * reads the named cases (at most 100), which is how the console refreshes
 * the rows it just acted on.
 *
 * Each row: the case and its numbers (see private.moderation_case_index),
 * `report_ids` with `report_statuses` in the same order (the open reports
 * while open, every report once closed; the statuses are what a decision
 * names as expected), `target` as `moderation_reports` previews it, `author`
 * and `claimed_by` as parties, how many other open cases the author has, and
 * `total_count` for the pager.
 */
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
    'PROFILE', 'REVIEW', 'LIST', 'SCREENSHOT', 'DIARY', 'PROFILE_COMMENT', 'CONTENT_COMMENT'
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

-- ---------------------------------------------------------------------------
-- 3. One case in full.
-- ---------------------------------------------------------------------------

-- The thing a case is about, in full: `moderation_report_target`'s preview
-- plus `body`, the whole text (a review, a session's note, a list's
-- description, a screenshot's caption, a comment, a profile's bio, where the
-- preview cuts at 500 characters), `parent` for a reply (what it answered, a
-- line of it and who wrote it) and `items` for a list (its first eight games).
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
    end, '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION private.moderation_case_target(text, uuid, uuid) FROM PUBLIC;

/**
 * One case, by its key (`<KIND>:<uuid>`), as one document:
 *
 *   case                the `moderation_cases` row, with `target` in full
 *                       (private.moderation_case_target)
 *   reports             every report in the case, open first, newest first:
 *                       reason, details, status, times, the note, who took it
 *                       (`reviewer`), who decided it (`decider`, `decided_at`),
 *                       the reporter, and `reporter_stats`: how many reports
 *                       that person has filed and how many were resolved,
 *                       dismissed or are still open
 *   history             the 100 newest audit lines about the case's reports
 *                       or its content, in `moderation_audit_log`'s shape plus
 *                       `count` and `report_ids`: the REPORT_* lines one
 *                       decision wrote in one instant (same action, moderator,
 *                       note) are one line, `count` of them, over `report_ids`
 *                       (`report_id` is the first); any other line has count
 *                       1. Newest first; within one instant the action before
 *                       the report moves it caused, then by action and id
 *   author_record       the author's record in `moderation_account_record`'s
 *                       names without its history lists, every count of one
 *                       kind of action only (`ban_count` counts suspensions,
 *                       `unban_count` reinstatements), plus `upheld_90d`; null
 *                       when the account is gone
 *   author_other_cases  up to ten other open cases about the same author,
 *                       highest priority first
 *
 * Staff only (null for anybody else). A key in another shape is refused with
 * 22023, a case with no reports with P0002.
 */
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
    '^(PROFILE|REVIEW|DIARY|LIST|SCREENSHOT|CONTENT_COMMENT|PROFILE_COMMENT|REPORT):'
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
    ) order by r.status in ('OPEN', 'REVIEWING') desc, r.created_at desc, r.id), '[]'::jsonb),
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

-- ---------------------------------------------------------------------------
-- 4. The numbers above the queue.
-- ---------------------------------------------------------------------------

/**
 * The console's overview, as one document. Staff only (null for anybody
 * else).
 *
 *   open_cases, open_reports     what is waiting, in cases and in reports
 *   critical_open                open cases with a critical reason
 *   open_by_level                open cases by priority level
 *                                ({critical, high, normal, low})
 *   oldest_open_at               when the oldest open report was filed
 *   mine_reviewing               open cases with a report the caller has taken
 *   resolved_today,              cases with a report resolved (dismissed) since
 *   dismissed_today              the start of today; a case decided both ways
 *                                today counts in both, and an undone decision
 *                                no longer counts
 *   median_decision_seconds_7d   the median time from a report being filed to
 *                                its decision, over the reports decided in the
 *                                last seven days (null when none)
 *   per_day                      the last 14 days, oldest first:
 *                                [{day, received, decided}]
 *   time_zone, today_starts_at   the zone "today" and the days are counted in
 *                                and when today started there
 *
 * Days are counted in `time_zone` (UTC by default; the console can pass the
 * moderator's own, any name PostgreSQL knows, and an unknown one is refused
 * with 22023). A decision is when the report was closed (`reviewed_at`).
 */
CREATE OR REPLACE FUNCTION public.moderation_overview(time_zone text DEFAULT 'UTC')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  day_zone text := coalesce(nullif(btrim(time_zone), ''), 'UTC');
  local_today timestamp;
  day_start timestamptz;
  window_start timestamptz;
  caller uuid := private.current_profile_id();
  result jsonb;
begin
  if not (select private.is_moderator()) then
    return null;
  end if;
  begin
    local_today := date_trunc('day', now() at time zone day_zone);
  exception when invalid_parameter_value then
    raise exception 'unknown time zone' using errcode = '22023';
  end;
  day_start := local_today at time zone day_zone;
  window_start := (local_today - interval '13 days') at time zone day_zone;

  with open_reports as (
    select r.reason::text as reason, r.status::text as state, r.reviewed_by,
      r.created_at,
      private.moderation_case_key(r.content_type::text, r.content_id,
        r.target_profile_id, r.id) as key
    from public.reports r
    where r.status in ('OPEN', 'REVIEWING')
  ),
  decided as (
    select r.status::text as state, r.reviewed_at, r.created_at,
      private.moderation_case_key(r.content_type::text, r.content_id,
        r.target_profile_id, r.id) as key
    from public.reports r
    where r.status in ('RESOLVED', 'DISMISSED')
      and r.reviewed_at >= least(window_start, now() - interval '7 days')
  ),
  levels as (
    select i.priority_level, count(*) as n
    from private.moderation_case_index('OPEN', null, null, null, null, null) i
    group by i.priority_level
  ),
  days as (
    select g::date as day
    from generate_series(local_today - interval '13 days', local_today, interval '1 day') g
  ),
  received as (
    select (r.created_at at time zone day_zone)::date as day, count(*) as n
    from public.reports r
    where r.created_at >= window_start
    group by 1
  ),
  closed as (
    select (d.reviewed_at at time zone day_zone)::date as day, count(*) as n
    from decided d
    where d.reviewed_at >= window_start
    group by 1
  )
  select jsonb_build_object(
    'open_cases', (select count(distinct o.key) from open_reports o),
    'open_reports', (select count(*) from open_reports o),
    'critical_open', (select count(distinct o.key) from open_reports o
      where o.reason in ('CHILD_SAFETY', 'SELF_HARM', 'VIOLENCE')),
    'open_by_level', jsonb_build_object(
      'critical', coalesce((select l.n from levels l where l.priority_level = 'critical'), 0),
      'high', coalesce((select l.n from levels l where l.priority_level = 'high'), 0),
      'normal', coalesce((select l.n from levels l where l.priority_level = 'normal'), 0),
      'low', coalesce((select l.n from levels l where l.priority_level = 'low'), 0)),
    'oldest_open_at', (select min(o.created_at) from open_reports o),
    'mine_reviewing', (select count(distinct o.key) from open_reports o
      where o.state = 'REVIEWING' and o.reviewed_by = caller),
    'resolved_today', (select count(distinct d.key) from decided d
      where d.state = 'RESOLVED' and d.reviewed_at >= day_start),
    'dismissed_today', (select count(distinct d.key) from decided d
      where d.state = 'DISMISSED' and d.reviewed_at >= day_start),
    'median_decision_seconds_7d', (
      select round(percentile_cont(0.5) within group (
          order by extract(epoch from d.reviewed_at - d.created_at)))::integer
        from decided d
       where d.reviewed_at >= now() - interval '7 days'),
    'per_day', (
      select jsonb_agg(jsonb_build_object(
          'day', to_char(days.day, 'YYYY-MM-DD'),
          'received', coalesce(received.n, 0),
          'decided', coalesce(closed.n, 0))
        order by days.day)
        from days
        left join received on received.day = days.day
        left join closed on closed.day = days.day),
    'time_zone', day_zone,
    'today_starts_at', day_start
  )
  into result;
  return result;
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_overview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_overview(text)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. One decision over many reports, and a release only of one's own claim.
-- ---------------------------------------------------------------------------

-- 0118's moderate_report with one more rule: a release (REVIEWING to OPEN)
-- gives back the caller's own claim. A report somebody else has taken, or
-- taken over, since the console last looked is theirs; releasing it put their
-- work back in the queue under them, with an audit line saying the case went
-- back. It is refused like any other stale decision, 55006 with the current
-- status in HINT, whatever `expected_status` says, since REVIEWING is what the
-- stale page expected too. Taking a report over stays possible (REVIEWING
-- with `expected_status`), and so does a release afterwards, by its new
-- holder. A report whose holder's account is gone (`reviewed_by` set null)
-- protects nobody and can be released by any moderator. An undo reopens to
-- REVIEWING and is not a release, so it is unchanged.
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
  other_status text;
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

  if current_row.target_profile_id is not null then
    if private.moderation_actor_role() = 'ADMIN' then
      if current_row.target_profile_id = private.current_profile_id() then
        raise exception 'cannot moderate yourself' using errcode = '22023';
      end if;
    else
      perform private.assert_moderation_target(current_row.target_profile_id);
    end if;
  end if;

  if expected_status is not null and current_row.status::text <> expected_status then
    raise exception 'report changed'
      using errcode = '55006', hint = current_row.status::text;
  end if;

  if next_status = 'OPEN'
     and current_row.status::text = 'REVIEWING'
     and current_row.reviewed_by is not null
     and current_row.reviewed_by <> private.current_profile_id() then
    raise exception 'report taken by another moderator'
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

  -- An undo puts a closed report back among the open ones, where a person has
  -- at most one per item. If the reporter filed again after this one closed,
  -- that newer report is the open one, and the undo is a conflict with it.
  if current_row.status::text in ('RESOLVED', 'DISMISSED') then
    other_status := private.reporter_open_status(current_row);
    if other_status is not null then
      raise exception 'the reporter has another open report about this'
        using errcode = '55006', hint = other_status;
    end if;
  end if;

  begin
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
  exception when unique_violation then
    -- The newer report was filed between the check above and this update.
    raise exception 'the reporter has another open report about this'
      using errcode = '55006',
            hint = coalesce(private.reporter_open_status(current_row), 'OPEN');
  end;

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

/**
 * Applies one move (REVIEWING to take or undo, OPEN to release, RESOLVED,
 * DISMISSED) with one note to up to 100 reports, each through
 * `moderate_report` with its own expected status, so every rule of a single
 * decision holds for each: the hierarchy, the allowed moves, the stale-page
 * check and the audit line. A whole case is its `report_ids` with its
 * `report_statuses` as `expected_statuses`.
 *
 * Each report is answered on its own, in a savepoint: `ok`, or the code it
 * was refused with, 55006 (somebody moved it first, or a release names a
 * report somebody else holds; `current_status` is its status now, from the
 * HINT), P0002 (gone, deleted with its reporter's
 * account), 22023 (about the caller) or 42501 (about staff, for a
 * moderator), and the rest still land; any other error fails the call. Rows
 * come back in report id order, which is also the order the reports are
 * locked in, so two bulk decisions over the same reports wait for each other
 * instead of deadlocking.
 *
 * Refused as a whole: a caller who is not staff (42501), no reports or more
 * than 100, `expected_statuses` of another length, or a bad status or note
 * (22023).
 */
CREATE OR REPLACE FUNCTION public.moderate_reports(
  target_reports uuid[],
  next_status text,
  note text DEFAULT NULL,
  expected_statuses text[] DEFAULT NULL
)
RETURNS TABLE(report_id uuid, ok boolean, code text, current_status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  one record;
  refusal_hint text;
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(target_reports), 0) = 0 then
    raise exception 'no reports named' using errcode = '22023';
  end if;
  if cardinality(target_reports) > 100 then
    raise exception 'at most 100 reports per decision' using errcode = '22023';
  end if;
  if expected_statuses is not null
     and cardinality(expected_statuses) <> cardinality(target_reports) then
    raise exception 'one expected status per report' using errcode = '22023';
  end if;
  if next_status is null
     or next_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED') then
    raise exception 'invalid report status' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(expected_statuses) e(value)
     where e.value is not null
       and e.value not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED')
  ) then
    raise exception 'invalid expected status' using errcode = '22023';
  end if;
  if char_length(coalesce(nullif(trim(note), ''), '')) > 1000 then
    raise exception 'moderator note too long' using errcode = '22023';
  end if;

  for one in
    select distinct on (t.id) t.id, t.expected
      from unnest(target_reports, expected_statuses) with ordinality as t(id, expected, place)
     where t.id is not null
     order by t.id, t.place
  loop
    begin
      perform public.moderate_report(one.id, next_status, note, one.expected);
      report_id := one.id;
      ok := true;
      code := null;
      current_status := next_status;
      return next;
    exception
      when sqlstate '55006' or sqlstate 'P0002'
        or sqlstate '22023' or sqlstate '42501' then
        get stacked diagnostics refusal_hint = pg_exception_hint;
        report_id := one.id;
        ok := false;
        code := sqlstate;
        current_status := case when sqlstate = '55006' then nullif(refusal_hint, '') end;
        return next;
    end;
  end loop;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_reports(uuid[], text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_reports(uuid[], text, text, text[])
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 6. A sanction or a removal taken from a case resolves the case's reports.
-- ---------------------------------------------------------------------------

/**
 * Resolves the open reports an action named, after the action itself, in the
 * same transaction. `account` is the person the action fell on. Every report
 * named must be about them: for a sanction (`scope_kind` null), any report
 * naming that account; for a removal or a spoiler mark, a report about that
 * content or a profile report about its author. One about anything else is
 * refused with 22023, and the whole action with it. A report somebody already
 * decided, or that is gone, is skipped: it is not reopened or decided twice.
 *
 * Reports are locked in id order after the action has taken its own locks
 * (the author's profile row, shared, and the content), the order a removal
 * naming a single report already took them in.
 *
 * An action answers a whole case, so the list can be longer than the 100 a
 * bulk decision takes over a selection: up to 1000 (22023 above), which keeps
 * the transaction bounded and is far past any case seen so far.
 *
 * Each report closed is RESOLVED under the caller (who took it is kept, as
 * `moderate_report` keeps it), the action's reason replaces its note when
 * there is one, and it gets a REPORT_RESOLVED line naming the action
 * (`by`, `action_id`; `content_unchanged` when the action found nothing left
 * to change). The action's own line, found as the line with that action about
 * that account the caller wrote in this transaction, gets the lead report (or
 * the first closed) as its `report_id` and every report closed in
 * `metadata.report_ids`, so the audit log links the decision to its reports.
 */
CREATE OR REPLACE FUNCTION private.resolve_case_reports(
  named uuid[],
  lead uuid,
  account uuid,
  scope_kind text,
  scope_content uuid,
  action_name text,
  decision_note text,
  unchanged boolean
)
RETURNS uuid[]
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  one public.reports;
  closed uuid[] := '{}';
  line uuid;
begin
  if coalesce(cardinality(named), 0) = 0 then
    return closed;
  end if;
  if cardinality(named) > 1000 then
    raise exception 'at most 1000 reports per action' using errcode = '22023';
  end if;

  if not coalesce(unchanged, false) then
    select a.id into line
      from public.moderation_actions a
     where a.moderator_id = caller
       and a.action = action_name
       and a.target_profile_id = account
       and a.created_at = now()
     order by a.id
     limit 1;
  end if;

  for one in
    select r.*
      from public.reports r
     where r.id = any(named)
     order by r.id
     for update
  loop
    if one.target_profile_id is distinct from account
       or (scope_kind is not null
           and coalesce(one.content_type, 'PROFILE') <> 'PROFILE'
           and not (one.content_type = scope_kind and one.content_id = scope_content))
    then
      raise exception 'report % is not about this', one.id using errcode = '22023';
    end if;
    if one.status not in ('OPEN', 'REVIEWING') then
      continue;
    end if;

    update public.reports
       set status = 'RESOLVED',
           reviewed_by = case
             when one.status = 'REVIEWING' then coalesce(one.reviewed_by, caller)
             else caller
           end,
           moderator_note = coalesce(decision_note, moderator_note),
           reviewed_at = now(),
           updated_at = now()
     where id = one.id;

    insert into public.moderation_actions(
      moderator_id, target_profile_id, report_id, action, reason, metadata
    ) values (
      caller, one.target_profile_id, one.id, 'REPORT_RESOLVED', decision_note,
      jsonb_build_object('from', one.status::text, 'to', 'RESOLVED',
        'by', action_name, 'action_id', line)
        || case when coalesce(unchanged, false)
             then jsonb_build_object('content_unchanged', true)
             else '{}'::jsonb end
    );
    closed := closed || one.id;
  end loop;

  if line is not null and cardinality(closed) > 0 then
    update public.moderation_actions
       set report_id = coalesce(report_id,
             case when lead = any(closed) then lead else closed[1] end),
           metadata = coalesce(metadata, '{}'::jsonb)
             || jsonb_build_object('report_ids', to_jsonb(closed))
     where id = line;
  end if;
  return closed;
end;
$$;
REVOKE ALL ON FUNCTION private.resolve_case_reports(uuid[], uuid, uuid, text, uuid, text, text, boolean) FROM PUBLIC;

-- A warning or a suspension that resolves the reports it names. The other
-- account actions (UNBAN, VERIFY, UNVERIFY) answer no report and refuse a
-- list with 22023. `reason` and `duration_days` are as for the four-argument
-- form, which does the sanction; pass null where that form takes its default.
CREATE OR REPLACE FUNCTION public.moderate_profile(
  target_profile uuid,
  moderation_action text,
  reason text,
  duration_days integer,
  target_reports uuid[]
)
RETURNS TABLE(verified boolean, banned boolean, banned_until timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
begin
  if coalesce(cardinality(target_reports), 0) > 0
     and moderation_action not in ('WARN', 'BAN') then
    raise exception 'only a warning or a suspension resolves reports'
      using errcode = '22023';
  end if;
  return query
    select s.verified, s.banned, s.banned_until
      from public.moderate_profile(target_profile, moderation_action, reason,
        duration_days) s;
  perform private.resolve_case_reports(
    target_reports, null, target_profile, null, null,
    case moderation_action when 'WARN' then 'USER_WARNED' else 'USER_BANNED' end,
    nullif(trim(reason), ''), false);
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_profile(uuid, text, text, integer, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_profile(uuid, text, text, integer, uuid[])
  TO uloggd_authenticated, uloggd_backend;

-- The removals and the spoiler mark, each resolving `target_report` and
-- `target_reports` together. The existing form does the removal, given no
-- report, and the reports are resolved after it by the rules above, so a
-- report somebody decided in the meantime is no longer turned into a
-- resolved one (the existing forms update the report they name whatever its
-- status). The author is read before the removal, which deletes a review, a
-- session or a list.
CREATE OR REPLACE FUNCTION public.moderate_post(
  post_kind text,
  target_post uuid,
  reason text,
  target_report uuid,
  target_reports uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  author uuid;
  changed boolean;
begin
  author := case post_kind
    when 'REVIEW' then (select r.profile_id from public.reviews r where r.id = target_post)
    when 'DIARY' then (select d.profile_id from public.diary_entries d where d.id = target_post)
    when 'LIST' then (select l.profile_id from public.game_lists l where l.id = target_post)
  end;
  changed := public.moderate_post(post_kind, target_post, reason, null::uuid);
  perform private.resolve_case_reports(
    array_remove(array[target_report] || coalesce(target_reports, '{}'), null),
    target_report, author, post_kind, target_post,
    case post_kind when 'REVIEW' then 'REVIEW_REMOVED'
      when 'DIARY' then 'ENTRY_REMOVED' else 'LIST_REMOVED' end,
    nullif(trim(reason), ''), not changed);
  return changed;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_post(text, uuid, text, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_post(text, uuid, text, uuid, uuid[])
  TO uloggd_authenticated, uloggd_backend;

CREATE OR REPLACE FUNCTION public.moderate_content_comment(
  target_comment uuid,
  reason text,
  target_report uuid,
  target_reports uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  author uuid;
  changed boolean;
begin
  changed := public.moderate_content_comment(target_comment, reason, null::uuid);
  select c.author_id into author from public.content_comments c where c.id = target_comment;
  perform private.resolve_case_reports(
    array_remove(array[target_report] || coalesce(target_reports, '{}'), null),
    target_report, author, 'CONTENT_COMMENT', target_comment, 'COMMENT_REMOVED',
    nullif(trim(reason), ''), not changed);
  return changed;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_content_comment(uuid, text, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_content_comment(uuid, text, uuid, uuid[])
  TO uloggd_authenticated, uloggd_backend;

CREATE OR REPLACE FUNCTION public.moderate_profile_comment(
  target_comment uuid,
  reason text,
  target_report uuid,
  target_reports uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  author uuid;
  changed boolean;
begin
  changed := public.moderate_profile_comment(target_comment, reason, null::uuid);
  select c.author_id into author from public.profile_comments c where c.id = target_comment;
  perform private.resolve_case_reports(
    array_remove(array[target_report] || coalesce(target_reports, '{}'), null),
    target_report, author, 'PROFILE_COMMENT', target_comment, 'COMMENT_REMOVED',
    nullif(trim(reason), ''), not changed);
  return changed;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_profile_comment(uuid, text, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_profile_comment(uuid, text, uuid, uuid[])
  TO uloggd_authenticated, uloggd_backend;

CREATE OR REPLACE FUNCTION public.moderate_screenshot(
  target_screenshot uuid,
  reason text,
  target_report uuid,
  target_reports uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  author uuid;
  changed boolean;
begin
  changed := public.moderate_screenshot(target_screenshot, reason, null::uuid);
  select s.profile_id into author from public.screenshots s where s.id = target_screenshot;
  perform private.resolve_case_reports(
    array_remove(array[target_report] || coalesce(target_reports, '{}'), null),
    target_report, author, 'SCREENSHOT', target_screenshot, 'SCREENSHOT_REMOVED',
    nullif(trim(reason), ''), not changed);
  return changed;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_screenshot(uuid, text, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_screenshot(uuid, text, uuid, uuid[])
  TO uloggd_authenticated, uloggd_backend;

CREATE OR REPLACE FUNCTION public.moderate_spoiler(
  post_kind text,
  target_post uuid,
  spoilers boolean,
  reason text,
  target_report uuid,
  target_reports uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  author uuid;
  changed boolean;
begin
  changed := public.moderate_spoiler(post_kind, target_post, spoilers, reason, null::uuid);
  author := case post_kind
    when 'REVIEW' then (select r.profile_id from public.reviews r where r.id = target_post)
    when 'DIARY' then (select d.profile_id from public.diary_entries d where d.id = target_post)
    when 'SCREENSHOT' then (select s.profile_id from public.screenshots s where s.id = target_post)
    when 'CONTENT_COMMENT' then (select c.author_id from public.content_comments c where c.id = target_post)
    when 'PROFILE_COMMENT' then (select c.author_id from public.profile_comments c where c.id = target_post)
  end;
  perform private.resolve_case_reports(
    array_remove(array[target_report] || coalesce(target_reports, '{}'), null),
    target_report, author, post_kind, target_post,
    case when spoilers then 'SPOILER_MARKED' else 'SPOILER_UNMARKED' end,
    nullif(trim(reason), ''), not changed);
  return changed;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_spoiler(text, uuid, boolean, text, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_spoiler(text, uuid, boolean, text, uuid, uuid[])
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 7. The audit lines of a report.
-- ---------------------------------------------------------------------------

-- A case's history reads the lines of its reports by `report_id`, and
-- deleting a report (its reporter's account going) sets that column null on
-- every line naming it; neither had an index to use, so each read and each
-- deleted report scanned the whole log. Partial: most lines (account actions
-- taken outside a report) have none.
CREATE INDEX IF NOT EXISTS moderation_actions_report_idx
  ON public.moderation_actions (report_id)
  WHERE report_id IS NOT NULL;
