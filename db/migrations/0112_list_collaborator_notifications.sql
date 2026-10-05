-- Being added to a shared list is news to the person added: a notification
-- (and so a push) for them, from the owner who added them, pointing at the
-- list. Raised by triggers on list_collaborators so every path that adds or
-- removes someone stays consistent; removal takes the notification back.

ALTER TABLE public.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text]));

-- An invitation is always delivered: it is about access, not engagement, and
-- the person cannot otherwise learn they can edit the list.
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
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

CREATE OR REPLACE FUNCTION private.notify_list_collaborator()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if tg_op = 'INSERT' then
    if new.added_by is not null and new.added_by <> new.profile_id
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
  delete from public.notifications
   where recipient_id = old.profile_id
     and kind = 'list_collaborator'
     and target_id = old.list_id;
  return old;
end;
$$;
REVOKE ALL ON FUNCTION private.notify_list_collaborator() FROM PUBLIC;

CREATE TRIGGER notify_list_collaborator
AFTER INSERT OR DELETE ON public.list_collaborators
FOR EACH ROW EXECUTE FUNCTION private.notify_list_collaborator();
