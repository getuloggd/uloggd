-- Awards can be liked and commented on, the same way lists and reviews are.
--
-- Comments and likes are one generic pair of tables keyed by
-- (content_type, content_id), so this is the "check-constraint value plus a
-- branch" the original comments migration promised: a new value in each
-- constraint, a branch in each function that switches on the kind, and a
-- notification kind for a like on an award. Every function below is the
-- current definition read from the database, with one branch added.
--
-- An award is readable exactly when `game_award_visible` says so, which
-- already covers drafts (owner only), the profile's own visibility,
-- suspensions and followers-only editions. Blocks are added on top, as every
-- other kind does.

alter table public.content_likes drop constraint content_likes_type_check;
alter table public.content_likes add constraint content_likes_type_check
  check (content_type in (
    'review', 'diary', 'list', 'profile_comment', 'content_comment',
    'screenshot', 'award'
  ));

alter table public.content_comments drop constraint content_comments_type_check;
alter table public.content_comments add constraint content_comments_type_check
  check (content_type in ('list', 'review', 'screenshot', 'diary', 'award'));

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'follow', 'review_like', 'list_like', 'journal_like', 'profile_comment',
    'profile_comment_like', 'post_comment', 'post_comment_like',
    'screenshot_like', 'screenshot_comment', 'screenshot_comment_like',
    'mineral_transfer', 'moderation_comment_removed',
    'moderation_screenshot_removed', 'moderation_review_removed',
    'moderation_entry_removed', 'moderation_list_removed',
    'moderation_warning', 'moderation_suspended', 'moderation_reinstated',
    'award_like'
  ));

create or replace function public.content_comments_visible(target_type text, target_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case target_type
    when 'list' then exists(select 1 from public.game_lists item where item.id = target_id
      and not public.users_blocked(auth.uid(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = auth.uid() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = auth.uid() and following_id = item.profile_id))))
    when 'review' then exists(select 1 from public.reviews item where item.id = target_id
      and not public.users_blocked(auth.uid(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = auth.uid() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = auth.uid() and following_id = item.profile_id))))
    when 'screenshot' then exists(select 1 from public.screenshots item where item.id = target_id
      and item.deleted_at is null
      and not public.users_blocked(auth.uid(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = auth.uid() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = auth.uid() and following_id = item.profile_id))))
    when 'diary' then exists(select 1 from public.diary_entries item where item.id = target_id
      and not public.users_blocked(auth.uid(), item.profile_id) and (item.visibility = 'PUBLIC' or item.profile_id = auth.uid() or
        (item.visibility = 'FOLLOWERS' and exists(select 1 from public.follows where follower_id = auth.uid() and following_id = item.profile_id))))
    -- A draft is the owner's alone, so nobody else can reach one to like or
    -- comment on it: `game_award_visible` answers false for them.
    when 'award' then exists(select 1 from public.game_awards item where item.id = target_id
      and not public.users_blocked(auth.uid(), item.profile_id)
      and public.game_award_visible(item.id))
    else false end
$$;

create or replace function public.content_comments_owner(target_type text, target_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select case target_type
    when 'list' then (select profile_id from public.game_lists where id = target_id)
    when 'review' then (select profile_id from public.reviews where id = target_id)
    when 'screenshot' then (select profile_id from public.screenshots where id = target_id)
    when 'diary' then (select profile_id from public.diary_entries where id = target_id)
    when 'award' then (select profile_id from public.game_awards where id = target_id)
  end
$$;

-- Who may reply to an award is the owner's profile-wide preference, as it is
-- for reviews. There is no per-edition switch to add a column for.
create or replace function public.content_comments_scope(target_type text, target_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case target_type
    when 'list' then (select comments_scope from public.game_lists where id = target_id)
    when 'review' then 'EVERYONE'::text
    when 'screenshot' then (select comments_scope from public.screenshots where id = target_id)
    when 'diary' then (select comments_scope from public.diary_entries where id = target_id)
    when 'award' then 'EVERYONE'::text
  end
$$;

create or replace function public.create_content_comment(target_type text, target_id uuid, comment_body text, parent_comment uuid default null)
returns public.content_comments
language plpgsql security definer set search_path = ''
as $$
declare result public.content_comments;
declare clean_body text;
declare parent_row public.content_comments;
declare thread_depth integer;
declare owner_id uuid;
declare owner_scope text;
declare post_scope text;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if target_type not in ('list', 'review', 'screenshot', 'diary', 'award') then raise exception 'invalid target' using errcode = '22023'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  if not public.content_comments_visible(target_type, target_id) then raise exception 'content unavailable' using errcode = '42501'; end if;
  owner_id := public.content_comments_owner(target_type, target_id);
  if owner_id is null then raise exception 'content not found' using errcode = 'P0002'; end if;
  select content_comment_scope into owner_scope from public.profiles where id = owner_id;
  post_scope := public.content_comments_scope(target_type, target_id);
  if auth.uid() <> owner_id and (owner_scope = 'NOBODY' or post_scope = 'NOBODY' or
    ((owner_scope = 'FOLLOWERS' or post_scope = 'FOLLOWERS') and not exists(
      select 1 from public.follows where follower_id = auth.uid() and following_id = owner_id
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
  values(target_type, target_id, auth.uid(), parent_comment, clean_body) returning * into result;
  return result;
end;
$$;

create or replace function public.toggle_content_like(target_type text, target_id uuid)
returns table(liked boolean, like_count bigint)
language plpgsql security definer set search_path = ''
as $$
declare visible boolean;
declare now_liked boolean;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;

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
      and not public.users_blocked(auth.uid(), item.profile_id)
      and (item.profile_id = auth.uid()
        or item.visibility = 'PUBLIC'
        or (item.visibility = 'FOLLOWERS' and exists(
          select 1 from public.follows where follower_id = auth.uid()
            and following_id = item.profile_id)))) into visible;
  elsif target_type = 'profile_comment' then
    select exists(select 1 from public.profile_comments item where item.id = target_id
      and item.deleted_at is null
      and not public.users_blocked(auth.uid(), item.author_id)
      and not public.users_blocked(auth.uid(), item.profile_id)) into visible;
  elsif target_type = 'content_comment' then
    select exists(select 1 from public.content_comments item where item.id = target_id
      and item.deleted_at is null
      and public.content_comments_visible(item.content_type, item.content_id)) into visible;
  else
    raise exception 'invalid content type' using errcode = '22023';
  end if;
  if not visible then raise exception 'content not found' using errcode = 'P0002'; end if;

  delete from public.content_likes where profile_id = auth.uid()
    and content_type = target_type and content_id = target_id;
  if found then now_liked := false;
  else
    insert into public.content_likes(profile_id, content_type, content_id)
    values(auth.uid(), target_type, target_id);
    now_liked := true;
  end if;
  return query select now_liked, count(*)::bigint from public.content_likes
    where content_type = target_type and content_id = target_id;
end;
$$;

-- A like on an award is a like on something somebody made, so it shares the
-- preference that covers likes on lists rather than adding a switch nobody
-- asked for.
create or replace function public.notification_preference_enabled(owner_id uuid, preference_kind text)
returns boolean
language sql stable security definer set search_path = ''
as $$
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

create or replace function public.notify_content_comment_activity()
returns trigger
language plpgsql security definer set search_path = ''
as $$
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

create or replace function public.notify_content_like_activity()
returns trigger
language plpgsql security definer set search_path = ''
as $$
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

-- Lists and reviews leave their likes and comments behind when deleted, where
-- the visibility check hides them. An award takes them with it, and its like
-- notifications too, so nothing keeps pointing at an edition that is gone.
create function private.forget_award_social() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.content_likes where content_type = 'award' and content_id = old.id;
  delete from public.content_comments where content_type = 'award' and content_id = old.id;
  delete from public.notifications where kind = 'award_like' and target_id = old.id;
  return old;
end;
$$;
revoke all on function private.forget_award_social() from public, anon, authenticated;
create trigger game_awards_forget_social after delete on public.game_awards
  for each row execute function private.forget_award_social();

-- Turning a published edition back into a draft hides it from everybody but
-- its owner; the likes and comments wait for it rather than being thrown
-- away, the same as a list set to private.
