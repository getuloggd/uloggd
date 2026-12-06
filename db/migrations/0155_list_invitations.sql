-- Invitations to a shared list, and blocks that end a collaboration: phase 1
-- (safety) of the collaborative lists plan the owner approved on 2026-12-06
-- ("aprovo tudo").
--
-- Until now public.add_list_collaborator (0111) put somebody on a list the
-- moment its owner typed their username: no consent, and the list showed on
-- their profile's shared tab at once. And public.block_profile (0102) clears
-- follows and notifications but not list_collaborators, so somebody blocked
-- kept reading and editing the blocker's list (tests/db/list-invitations
-- proved it before this file existed).
--
--  1. public.list_invitations: a pending invitation, owner to invitee, valid
--     for 30 days. Read by the invitee and the list's owner; nobody writes it
--     directly. An expired row reads as gone (the policy filters it) and is
--     cleared on the list's next invitation; no job is needed.
--  2. list_collaborators.accepted_at: when the invitation was accepted. Null
--     on collaborations made before this file, which stay valid as they are
--     (the owner kept them: plan, P2) and on any the previous build adds.
--  3. public.invite_list_collaborator(list, username): the owner invites. The
--     same rules as before (an existing account, not the owner, not blocked
--     either way), with pending invitations counted in the 20 per list, 30
--     invitations a day per account (53400 with the wait), and 55006 for
--     somebody already collaborating.
--     public.accept_list_invitation(list) makes the invitee a collaborator;
--     public.decline_list_invitation(list) drops it, telling nobody (plan,
--     P4); public.cancel_list_invitation(list, profile) is the owner's.
--  4. Notifications: list_invitation for the invitee (always delivered, as
--     list_collaborator is: it is about access) and list_invitation_accepted
--     for the owner. Each goes when its reason goes: the invitation's when
--     the invitation is accepted, declined, cancelled, expired or blocked;
--     the acceptance's when the collaborator leaves or is removed.
--  5. A trigger on public.blocks, so every path that writes a block removes
--     the other account from the blocker's lists and the blocker from theirs,
--     with their invitations. Collaborations already standing between blocked
--     accounts are removed here, and their number reported.
--
-- Rolling compatibility, in two steps as 0146 did with send_minerals. The
-- build still serving calls add_list_collaborator from POST
-- /api/v1/lists/{id}/collaborators, so it keeps adding directly (with the
-- notification it always had), and it reads list_collaborators as before;
-- the new column is nullable and named by none of its queries. The new
-- build only invites. The next release turns add_list_collaborator into an
-- invitation (or drops it), once no build calls it for a direct add. A
-- notification of a new kind reaching the previous build reads as "sent an
-- update" in its inbox, as 0152 noted.
--
-- Locks: a new table; a nullable column on list_collaborators (catalogue
-- only); the notification CHECK replaced NOT VALID, as 0152 left it, so no
-- row is scanned; a trigger on public.blocks.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS
-- before each policy, trigger and constraint, grants restated.
--
-- Forward only.

-- 1. The invitations.

CREATE TABLE IF NOT EXISTS public.list_invitations (
  list_id uuid NOT NULL REFERENCES public.game_lists(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  PRIMARY KEY (list_id, profile_id)
);
-- The invitee's own invitations, newest first.
CREATE INDEX IF NOT EXISTS list_invitations_profile
  ON public.list_invitations(profile_id, created_at DESC);
ALTER TABLE public.list_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS list_invitations_read ON public.list_invitations;
CREATE POLICY list_invitations_read ON public.list_invitations
  FOR SELECT TO uloggd_authenticated
  USING (
    expires_at > now()
    AND (
      profile_id = private.current_profile_id()
      OR EXISTS (
        SELECT 1 FROM public.game_lists l
        WHERE l.id = list_id AND l.profile_id = private.current_profile_id()
      )
    )
  );
REVOKE ALL ON public.list_invitations FROM PUBLIC, uloggd_anon;
GRANT SELECT ON public.list_invitations TO uloggd_authenticated, uloggd_backend;

-- A suspended account, or one owing its second factor, changes no
-- invitation, as with every other table people write.
DROP TRIGGER IF EXISTS require_mfa_for_mutation ON public.list_invitations;
CREATE TRIGGER require_mfa_for_mutation
BEFORE INSERT OR DELETE OR UPDATE ON public.list_invitations
FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();

-- 2. Consent on the collaboration.

ALTER TABLE public.list_collaborators
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz;

-- 3. The functions.

/*
 * The owner invites by username. Inviting somebody already invited answers
 * the invitation that stands (without a second notification or a second
 * claim on the day's allowance); an expired one is replaced.
 */
CREATE OR REPLACE FUNCTION public.invite_list_collaborator(target_list uuid, collaborator_username text)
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
    return result;
  end if;
  if (select count(*) from public.list_collaborators c where c.list_id = target_list)
     + (select count(*) from public.list_invitations i where i.list_id = target_list) >= 20 then
    raise exception 'too many collaborators' using errcode = '22023';
  end if;
  perform private.claim_rate_limit('list_invitation', 30, interval '1 day');
  insert into public.list_invitations(list_id, profile_id, invited_by)
  values (target_list, invitee, list_owner)
  returning * into result;
  return result;
end;
$$;

/*
 * The invitee accepts: they become a collaborator, credited to whoever
 * invited them, and the invitation goes (the trigger on list_collaborators
 * removes it, with its notification). An invitation that expired, was
 * cancelled or never existed is not found. Accepting a list already shared
 * with them (the previous build adds directly) answers the collaboration.
 */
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
  insert into public.list_collaborators(list_id, profile_id, added_by, accepted_at)
  values (target_list, caller, invitation.invited_by, now())
  returning * into result;
  return result;
end;
$$;

/* The invitee says no. Nobody is told; the owner's pending list just loses it. */
CREATE OR REPLACE FUNCTION public.decline_list_invitation(target_list uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  delete from public.list_invitations i
  where i.list_id = target_list and i.profile_id = private.current_profile_id();
end;
$$;

/* The owner takes an invitation back. */
CREATE OR REPLACE FUNCTION public.cancel_list_invitation(target_list uuid, invitee uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.game_lists l
    where l.id = target_list and l.profile_id = private.current_profile_id()
  ) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  delete from public.list_invitations i
  where i.list_id = target_list and i.profile_id = invitee;
end;
$$;

/*
 * The invitations waiting on the caller, with what the invitee may know of
 * a list they cannot read yet: its name and kind and who invited them, as
 * the notification already says. Expired ones are left out.
 */
CREATE OR REPLACE FUNCTION public.received_list_invitations()
RETURNS TABLE (
  list_id uuid,
  list_public_id text,
  list_name text,
  list_kind text,
  invited_by uuid,
  inviter_username text,
  inviter_display_name text,
  inviter_avatar_url text,
  inviter_verified boolean,
  created_at timestamptz,
  expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select i.list_id, l.public_id, l.name, l.kind::text, i.invited_by,
         p.username, p.display_name, p.avatar_url, p.verified,
         i.created_at, i.expires_at
    from public.list_invitations i
    join public.game_lists l on l.id = i.list_id
    join public.profiles p on p.id = i.invited_by
   where i.profile_id = private.current_profile_id()
     and i.expires_at > now()
   order by i.created_at desc
$$;

REVOKE ALL ON FUNCTION
  public.invite_list_collaborator(uuid, text),
  public.accept_list_invitation(uuid),
  public.decline_list_invitation(uuid),
  public.cancel_list_invitation(uuid, uuid),
  public.received_list_invitations()
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.invite_list_collaborator(uuid, text),
  public.accept_list_invitation(uuid),
  public.decline_list_invitation(uuid),
  public.cancel_list_invitation(uuid, uuid),
  public.received_list_invitations()
TO uloggd_authenticated, uloggd_backend;

-- 4. Notifications.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'wishlist_release'::text, 'list_invitation'::text, 'list_invitation_accepted'::text])) NOT VALID;

-- 0152's, with the two invitation kinds always delivered: both are about who
-- has access to a list, not engagement.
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

-- The invitee hears of the invitation from its owner; it leaves their inbox
-- with the invitation, however it goes.
CREATE OR REPLACE FUNCTION private.notify_list_invitation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if tg_op = 'INSERT' then
    if public.notification_preference_enabled(new.profile_id, 'list_invitation') then
      insert into public.notifications(recipient_id, actor_id, kind, target_id, target_title)
      select new.profile_id, new.invited_by, 'list_invitation', l.id, l.name
        from public.game_lists l where l.id = new.list_id
      on conflict on constraint notifications_event_key
      do update set created_at = excluded.created_at, read_at = null,
                    target_title = excluded.target_title;
    end if;
    return new;
  end if;
  delete from public.notifications n
   where n.recipient_id = old.profile_id
     and n.kind = 'list_invitation'
     and n.target_id = old.list_id;
  return old;
end;
$$;
REVOKE ALL ON FUNCTION private.notify_list_invitation() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_list_invitation ON public.list_invitations;
CREATE TRIGGER notify_list_invitation
AFTER INSERT OR DELETE ON public.list_invitations
FOR EACH ROW EXECUTE FUNCTION private.notify_list_invitation();

-- 0112's, for both ways in. Whoever joins has no invitation left to answer.
-- A collaboration that came from an accepted invitation tells the owner
-- (list_invitation_accepted), not the person who accepted it; one the
-- previous build adds directly still tells the person added
-- (list_collaborator). Leaving or being removed takes either back.
CREATE OR REPLACE FUNCTION private.notify_list_collaborator()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if tg_op = 'INSERT' then
    delete from public.list_invitations i
     where i.list_id = new.list_id and i.profile_id = new.profile_id;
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
REVOKE ALL ON FUNCTION private.notify_list_collaborator() FROM PUBLIC;

-- 5. Blocks.

/*
 * A block, either way, ends what the two accounts shared through lists: the
 * blocked account leaves the blocker's lists and the blocker leaves theirs,
 * and invitations between them go. Each removal takes its notification with
 * it (the triggers above). Unblocking restores nothing.
 */
CREATE OR REPLACE FUNCTION private.forget_list_sharing_on_block()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  delete from public.list_collaborators c
   using public.game_lists l
   where l.id = c.list_id
     and ((l.profile_id = new.blocker_id and c.profile_id = new.blocked_id)
          or (l.profile_id = new.blocked_id and c.profile_id = new.blocker_id));
  delete from public.list_invitations i
   using public.game_lists l
   where l.id = i.list_id
     and ((l.profile_id = new.blocker_id and i.profile_id = new.blocked_id)
          or (l.profile_id = new.blocked_id and i.profile_id = new.blocker_id));
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_list_sharing_on_block() FROM PUBLIC;

DROP TRIGGER IF EXISTS forget_list_sharing ON public.blocks;
CREATE TRIGGER forget_list_sharing
AFTER INSERT ON public.blocks
FOR EACH ROW EXECUTE FUNCTION private.forget_list_sharing_on_block();

-- The collaborations a block should already have ended.
DO $$
declare
  removed integer;
begin
  with gone as (
    delete from public.list_collaborators c
     using public.game_lists l
     where l.id = c.list_id and public.users_blocked(l.profile_id, c.profile_id)
    returning 1
  )
  select count(*) into removed from gone;
  raise notice 'list collaborations removed between blocked accounts: %', removed;
end
$$;
