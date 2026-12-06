-- Roles on a shared list, and leaving one: phase 3 of the collaborative
-- lists plan, with the part of phase 4 kept. The owner approved the plan on
-- 2026-12-06 ("aprovo tudo").
--
--  1. Notifications: list_collaborator_left tells a list's owner that a
--     collaborator left it. Always delivered, as list_invitation is: it is
--     about who has access to the list, not engagement. It is the only kind
--     this file adds; 0160 starts from these two definitions.
--  2. Roles. list_collaborators.role and list_invitations.role, CONTRIBUTOR
--     (the default, and exactly what a collaborator could do under 0113: add
--     games and look after their own picks) or EDITOR, who also reorders a
--     list, moves a card's cells, and removes, marks and annotates any game.
--     The name, description, visibility, draft, folders, cover, comment
--     scope, collaborators, roles and the list itself stay the owner's. A
--     tier list or pyramid board is still arranged by every collaborator
--     (0113, plan R3).
--     private.can_arrange_list(list) is the owner or an EDITOR. It replaces
--     private.owns_list in move_list_item, place_list_item,
--     remove_game_from_list, place_bingo_cell and the cell guard on
--     game_list_items, and private.can_edit_list_item grants every game to
--     whoever can arrange the list.
--     public.set_list_collaborator_role(list, profile, role) is the owner's.
--     public.invite_list_collaborator_as(list, username, role) invites with
--     a role (a new name: 0142 records that a named-argument overload is
--     ambiguous for the previous build), and accepting gives the role the
--     invitation carried. invite_list_collaborator(list, username) invites
--     as a CONTRIBUTOR, or keeps the role of the invitation that stands.
--  3. Leaving. public.remove_list_collaborator, when the collaborator
--     removes themselves, tells the owner (list_collaborator_left). Joining
--     again takes that back, and so does deleting the list.
--
-- Rolling compatibility: every rule lives in the functions, so both builds
-- get them. The previous build keeps calling every function it calls with
-- the same names, arguments and results (a row type gains a column it does
-- not read); it shows an EDITOR only a contributor's tools, and a
-- list_collaborator_left notification as a generic update, as 0152 noted
-- for unknown kinds. Every collaboration and invitation that exists reads
-- CONTRIBUTOR, what it allows today. The role CHECKs are added NOT VALID
-- (database.md, rule 2); the next migration validates them.
--
-- Forward only.

-- 1. Notifications. The tables this file changes are taken with the
-- 100 ms lock retry of 0132, so a long read waits for nothing: every list
-- read asks list_collaborators through its policies.

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.notifications, public.list_collaborators, public.list_invitations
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

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'wishlist_release'::text, 'list_invitation'::text, 'list_invitation_accepted'::text, 'list_collaborator_left'::text])) NOT VALID;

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
    when 'list_invitation' then true
    when 'list_invitation_accepted' then true
    when 'list_collaborator_left' then true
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
    when 'wishlist_release' then coalesce(p.releases_enabled, true)
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

-- 2. Roles.

ALTER TABLE public.list_collaborators
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'CONTRIBUTOR';
ALTER TABLE public.list_invitations
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'CONTRIBUTOR';

DO $roles$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'list_collaborators_role'
       AND conrelid = 'public.list_collaborators'::regclass
  ) THEN
    ALTER TABLE public.list_collaborators ADD CONSTRAINT list_collaborators_role
      CHECK (role IN ('CONTRIBUTOR', 'EDITOR')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'list_invitations_role'
       AND conrelid = 'public.list_invitations'::regclass
  ) THEN
    ALTER TABLE public.list_invitations ADD CONSTRAINT list_invitations_role
      CHECK (role IN ('CONTRIBUTOR', 'EDITOR')) NOT VALID;
  END IF;
END
$roles$;

/* Who sets a list's order: its owner, or a collaborator who is an EDITOR. */
CREATE OR REPLACE FUNCTION private.can_arrange_list(target_list uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT private.owns_list(target_list) OR (
    private.current_profile_id() IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.list_collaborators c
      WHERE c.list_id = target_list
        AND c.profile_id = private.current_profile_id()
        AND c.role = 'EDITOR'
    )
  );
$$;

/* 0113's, with any game for whoever arranges the list. */
CREATE OR REPLACE FUNCTION private.can_edit_list_item(target_list uuid, target_item uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT private.can_arrange_list(target_list) OR (
    private.is_list_collaborator(target_list) AND EXISTS (
      SELECT 1 FROM public.game_list_items item
      WHERE item.id = target_item AND item.list_id = target_list
        AND item.added_by = private.current_profile_id()
    )
  );
$$;

REVOKE ALL ON FUNCTION private.can_arrange_list(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_arrange_list(uuid)
  TO uloggd_authenticated, uloggd_anon, uloggd_backend;

-- The order and cell functions and the cell guard: their 0113 and 0142
-- definitions with private.can_arrange_list for private.owns_list. Their
-- grants carry over.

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
  if not private.can_arrange_list(target_list) then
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
  if not private.can_arrange_list(target_list) then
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

CREATE OR REPLACE FUNCTION public.remove_game_from_list(target_list uuid, game_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not (
    private.can_arrange_list(target_list)
    or exists (
      select 1 from public.game_list_items item
      where item.list_id = target_list and item.igdb_id = game_id
        and private.can_edit_list_item(target_list, item.id)
    )
  ) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  delete from public.game_list_items where list_id = target_list and igdb_id = game_id;
  removed := found;
  with ordered as (select id, row_number() over(order by position, created_at) - 1 as new_position from public.game_list_items where list_id = target_list)
  update public.game_list_items item set position = ordered.new_position from ordered where item.id = ordered.id;
  return removed;
end; $function$;

CREATE OR REPLACE FUNCTION private.guard_list_item_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  target_kind text;
begin
  select kind into target_kind from public.game_lists where id = new.list_id;
  if target_kind = 'TIERLIST' then
    raise exception 'a tier list takes games on its board' using errcode = '22023';
  end if;
  if target_kind = 'BINGO' and new.cell is null then
    raise exception 'a bingo card puts every game in a cell' using errcode = '22023';
  end if;
  if target_kind is distinct from 'BINGO' and new.cell is not null then
    raise exception 'only a bingo card has cells' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.cell is distinct from old.cell
     and private.current_profile_id() is not null
     and not private.can_arrange_list(new.list_id) then
    raise exception 'not the owner' using errcode = '42501';
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.place_bingo_cell(target_list uuid, item_id uuid, target_cell integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  card_kind text;
  current_cell integer;
  occupant uuid;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not private.can_arrange_list(target_list) then raise exception 'list not found' using errcode = '42501'; end if;
  select kind into card_kind from public.game_lists where id = target_list for no key update;
  if card_kind is distinct from 'BINGO' then raise exception 'not a bingo card' using errcode = '22023'; end if;
  if target_cell is null or target_cell not between 0 and 24 or target_cell = 12 then
    raise exception 'invalid cell' using errcode = '22023';
  end if;
  select item.cell into current_cell from public.game_list_items item
  where item.id = place_bingo_cell.item_id and item.list_id = target_list;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  if current_cell = target_cell then return false; end if;

  select item.id into occupant from public.game_list_items item
  where item.list_id = target_list and item.cell = target_cell;
  update public.game_list_items item
     set cell = case when item.id = place_bingo_cell.item_id then target_cell else current_cell end
   where item.id = place_bingo_cell.item_id or item.id = occupant;
  return true;
end;
$function$;

/*
 * The owner gives a collaborator a role. Only somebody already collaborating
 * has one; an invitation's role is changed by inviting again.
 */
CREATE OR REPLACE FUNCTION public.set_list_collaborator_role(target_list uuid, collaborator uuid, collaborator_role text)
RETURNS public.list_collaborators
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  result public.list_collaborators;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not private.owns_list(target_list) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  if collaborator_role is null or collaborator_role not in ('CONTRIBUTOR', 'EDITOR') then
    raise exception 'invalid role' using errcode = '22023';
  end if;
  update public.list_collaborators c set role = collaborator_role
  where c.list_id = target_list and c.profile_id = collaborator
  returning * into result;
  if result.list_id is null then
    raise exception 'collaborator not found' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

/*
 * 0155's invite_list_collaborator with a role: null keeps the role of an
 * invitation that stands, or makes a new one a CONTRIBUTOR. Inviting again
 * with another role changes the role of the invitation that stands, without
 * a second notification or a second claim on the day's allowance.
 */
CREATE OR REPLACE FUNCTION public.invite_list_collaborator_as(target_list uuid, collaborator_username text, invited_role text)
RETURNS public.list_invitations
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  list_owner uuid;
  invitee uuid;
  result public.list_invitations;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if invited_role is not null and invited_role not in ('CONTRIBUTOR', 'EDITOR') then
    raise exception 'invalid role' using errcode = '22023';
  end if;
  select l.profile_id into list_owner from public.game_lists l where l.id = target_list;
  if list_owner is null or list_owner <> caller then
    raise exception 'list not found' using errcode = '42501';
  end if;
  select p.id into invitee from public.profiles p
  where lower(p.username) = lower(trim(collaborator_username));
  if invitee is null then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  if invitee = list_owner then
    raise exception 'owner already edits' using errcode = '22023';
  end if;
  if public.users_blocked(list_owner, invitee) then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.list_collaborators c
    where c.list_id = target_list and c.profile_id = invitee
  ) then
    raise exception 'already collaborates' using errcode = '55006';
  end if;
  delete from public.list_invitations i
  where i.list_id = target_list and i.expires_at <= now();
  select * into result from public.list_invitations i
  where i.list_id = target_list and i.profile_id = invitee;
  if found then
    if invited_role is not null and result.role <> invited_role then
      update public.list_invitations i set role = invited_role
      where i.list_id = target_list and i.profile_id = invitee
      returning * into result;
    end if;
    return result;
  end if;
  if (select count(*) from public.list_collaborators c where c.list_id = target_list)
     + (select count(*) from public.list_invitations i where i.list_id = target_list) >= 20 then
    raise exception 'too many collaborators' using errcode = '22023';
  end if;
  perform private.claim_rate_limit('list_invitation', 30, interval '1 day');
  insert into public.list_invitations(list_id, profile_id, invited_by, role)
  values (target_list, invitee, list_owner, coalesce(invited_role, 'CONTRIBUTOR'))
  returning * into result;
  return result;
end;
$$;

/* The previous build's way in, and an invitation without a role. */
CREATE OR REPLACE FUNCTION public.invite_list_collaborator(target_list uuid, collaborator_username text)
RETURNS public.list_invitations
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  return public.invite_list_collaborator_as(target_list, collaborator_username, null);
end;
$$;

/* 0155's, with the role the invitation carried. */
CREATE OR REPLACE FUNCTION public.accept_list_invitation(target_list uuid)
RETURNS public.list_collaborators
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  invitation public.list_invitations;
  list_owner uuid;
  result public.list_collaborators;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select * into invitation from public.list_invitations i
  where i.list_id = target_list and i.profile_id = caller and i.expires_at > now()
  for update;
  if not found then
    raise exception 'invitation not found' using errcode = 'P0002';
  end if;
  select l.profile_id into list_owner from public.game_lists l where l.id = target_list;
  -- The block trigger removes the invitation; this only covers a block
  -- written in the same instant.
  if public.users_blocked(list_owner, caller) then
    raise exception 'invitation not found' using errcode = 'P0002';
  end if;
  select * into result from public.list_collaborators c
  where c.list_id = target_list and c.profile_id = caller;
  if found then
    delete from public.list_invitations i
    where i.list_id = target_list and i.profile_id = caller;
    return result;
  end if;
  if (select count(*) from public.list_collaborators c where c.list_id = target_list) >= 20 then
    raise exception 'too many collaborators' using errcode = '22023';
  end if;
  insert into public.list_collaborators(list_id, profile_id, added_by, accepted_at, role)
  values (target_list, caller, invitation.invited_by, now(), invitation.role)
  returning * into result;
  return result;
end;
$$;

REVOKE ALL ON FUNCTION
  public.set_list_collaborator_role(uuid, uuid, text),
  public.invite_list_collaborator_as(uuid, text, text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.set_list_collaborator_role(uuid, uuid, text),
  public.invite_list_collaborator_as(uuid, text, text)
TO uloggd_authenticated, uloggd_backend;

-- 3. Leaving.

/*
 * 0111's, telling the owner when a collaborator leaves: removing oneself is
 * leaving, the owner removing somebody is not. Nobody is told of a removal.
 */
CREATE OR REPLACE FUNCTION public.remove_list_collaborator(target_list uuid, collaborator uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  list_owner uuid;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select l.profile_id into list_owner from public.game_lists l where l.id = target_list;
  if collaborator <> caller and list_owner is distinct from caller then
    raise exception 'list not found' using errcode = '42501';
  end if;
  delete from public.list_collaborators c
  where c.list_id = target_list and c.profile_id = collaborator;
  if found and collaborator = caller and list_owner <> caller
     and public.notification_preference_enabled(list_owner, 'list_collaborator_left') then
    insert into public.notifications(recipient_id, actor_id, kind, target_id, target_title)
    select list_owner, caller, 'list_collaborator_left', l.id, l.name
      from public.game_lists l where l.id = target_list
    on conflict on constraint notifications_event_key
    do update set created_at = excluded.created_at, read_at = null,
                  target_title = excluded.target_title;
  end if;
end;
$$;

-- 0155's, where joining again takes back the notice of having left.
CREATE OR REPLACE FUNCTION private.notify_list_collaborator()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if tg_op = 'INSERT' then
    delete from public.list_invitations i
     where i.list_id = new.list_id and i.profile_id = new.profile_id;
    delete from public.notifications n
     where n.target_id = new.list_id
       and n.actor_id = new.profile_id
       and n.kind = 'list_collaborator_left';
    if new.accepted_at is not null then
      insert into public.notifications(recipient_id, actor_id, kind, target_id, target_title)
      select l.profile_id, new.profile_id, 'list_invitation_accepted', l.id, l.name
        from public.game_lists l
       where l.id = new.list_id
         and l.profile_id <> new.profile_id
         and public.notification_preference_enabled(l.profile_id, 'list_invitation_accepted')
      on conflict on constraint notifications_event_key
      do update set created_at = excluded.created_at, read_at = null,
                    target_title = excluded.target_title;
    elsif new.added_by is not null and new.added_by <> new.profile_id
       and public.notification_preference_enabled(new.profile_id, 'list_collaborator') then
      insert into public.notifications(recipient_id, actor_id, kind, target_id, target_title)
      select new.profile_id, new.added_by, 'list_collaborator', l.id, l.name
        from public.game_lists l where l.id = new.list_id
      on conflict (recipient_id, actor_id, kind, target_id)
      do update set created_at = excluded.created_at, read_at = null,
                    target_title = excluded.target_title;
    end if;
    return new;
  end if;
  delete from public.notifications n
   where n.target_id = old.list_id
     and ((n.recipient_id = old.profile_id and n.kind = 'list_collaborator')
          or (n.actor_id = old.profile_id and n.kind = 'list_invitation_accepted'));
  return old;
end;
$$;

-- 0118's, where a deleted list also takes its notices of collaborators
-- leaving.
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
  perform private.forget_post_comments(post_type, old.id);
  delete from public.content_likes
   where content_type = post_type and content_id = old.id;
  delete from public.notifications
   where target_id = old.id
     and kind = any(case tg_table_name
       when 'reviews' then array['review_like']
       when 'diary_entries' then array['journal_like']
       else array['list_like', 'list_collaborator', 'list_collaborator_left']
     end);
  return null;
end;
$$;
