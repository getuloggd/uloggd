const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where a page starts: the `next_cursor` of the one before it, the time of
 * the last notification shown and its id, or a bare timestamp.
 *
 * The time travels as the database wrote it, to the microsecond: the
 * milliseconds `created_at` is sent with would skip a notification written
 * in the same millisecond as the last one shown, and the id orders two that
 * share the very same time. A cursor, rather than `page`, because a
 * notification arriving while the inbox is read would push the same rows
 * into the next page. Null for anything else.
 */
export function inboxCursor(
  raw: string | null,
): { at: string | null; id: string | null } | null {
  if (!raw) return { at: null, id: null };
  const [at, id = null, ...rest] = raw.split("~");
  if (rest.length || Number.isNaN(Date.parse(at))) return null;
  if (id !== null && !UUID.test(id)) return null;
  return { at, id };
}

/**
 * The inbox, newest first, a page at a time: `$1` the reader, `$2` how many,
 * `$3` and `$4` where the page starts (`inboxCursor`), both null for the
 * first page.
 *
 * Row level security applies to every join here, so a target the reader may no
 * longer see comes back as nulls and the notification keeps its words without
 * a link, rather than pointing at a page that would refuse them.
 *
 * The two comment joins are on the target alone, and a moderation notice's
 * target can be a comment too, so only the six kinds about a comment read its
 * GIF. A removed comment keeps none (forget_removed_gif), and one the reader
 * cannot see joins as nulls: false either way.
 *
 * An invitation to a list is still waiting while the reader can read its
 * row (0155 shows each invitee their own until it expires), which is when
 * the inbox offers to accept it.
 */
export const INBOX_QUERY = `
  select notification.id, notification.kind, notification.target_id,
         notification.target_title, notification.created_at,
         notification.read_at,
         actor.username as actor_username,
         recipient.username as recipient_username,
         actor.display_name as actor_display_name,
         actor.avatar_url as actor_avatar_url,
         actor.avatar_frame as actor_avatar_frame,
         gift_frame.item as gift_frame,
         gift_held.item as gift_held,
         liked_review.public_id as review_public_id,
         liked_list.public_id as list_public_id,
         liked_award.public_id as award_public_id,
         liked_shot.public_id as screenshot_public_id,
         coalesce(liked_shot.media_kind, parent_shot.media_kind)
           as screenshot_media_kind,
         liked_entry.public_id as entry_public_id,
         wall.public_id as wall_public_id,
         wall_owner.username as wall_owner,
         (wall.parent_id is not null) as wall_is_reply,
         post_comment.public_id as post_comment_public_id,
         (post_comment.parent_id is not null) as post_comment_is_reply,
         case
           when notification.kind in ('profile_comment', 'profile_comment_like')
             then wall.gif is not null
           when notification.kind in ('screenshot_comment',
                                      'screenshot_comment_like',
                                      'post_comment', 'post_comment_like')
             then post_comment.gif is not null
           else false
         end as comment_gif,
         post_comment.content_type as post_parent_kind,
         coalesce(notification.target_igdb_id, liked_review.igdb_id,
                  liked_shot.igdb_id, liked_entry.igdb_id)
           as target_igdb_id,
         coalesce(parent_review.public_id, parent_list.public_id,
                  parent_entry.public_id, parent_shot.public_id,
                  parent_award.public_id)
           as post_parent_public_id,
         (invitation.list_id is not null) as invitation_pending,
         (to_json(notification.created_at) #>> '{}') || '~' || notification.id
           as cursor
    from public.notifications notification
    left join public.profiles actor on actor.id = notification.actor_id
    left join public.profiles recipient on recipient.id = notification.recipient_id
    left join public.shop_cosmetics gift_frame
      on gift_frame.purchase_id = notification.target_id
     and gift_frame.profile_id = notification.recipient_id
     and notification.kind = 'shop_gift'
    left join public.shop_held_items gift_held
      on gift_held.purchase_id = notification.target_id
     and gift_held.profile_id = notification.recipient_id
     and notification.kind = 'shop_gift'
    left join public.reviews liked_review
      on liked_review.id = notification.target_id
     and notification.kind = 'review_like'
    left join public.game_lists liked_list
      on liked_list.id = notification.target_id
     and notification.kind in ('list_like', 'list_collaborator',
                               'list_invitation', 'list_invitation_accepted',
                               'list_collaborator_left')
    left join public.list_invitations invitation
      on invitation.list_id = notification.target_id
     and invitation.profile_id = notification.recipient_id
     and notification.kind = 'list_invitation'
    left join public.game_awards liked_award
      on liked_award.id = notification.target_id
     and notification.kind = 'award_like'
    left join public.screenshots liked_shot
      on liked_shot.id = notification.target_id
     and notification.kind = 'screenshot_like'
    left join public.diary_entries liked_entry
      on liked_entry.id = notification.target_id
     and notification.kind = 'journal_like'
    left join public.profile_comments wall
      on wall.id = notification.target_id
    left join public.profiles wall_owner on wall_owner.id = wall.profile_id
    left join public.content_comments post_comment
      on post_comment.id = notification.target_id
    left join public.reviews parent_review
      on parent_review.id = post_comment.content_id
     and post_comment.content_type = 'review'
    left join public.game_lists parent_list
      on parent_list.id = post_comment.content_id
     and post_comment.content_type = 'list'
    left join public.diary_entries parent_entry
      on parent_entry.id = post_comment.content_id
     and post_comment.content_type = 'diary'
    left join public.screenshots parent_shot
      on parent_shot.id = post_comment.content_id
     and post_comment.content_type = 'screenshot'
    left join public.game_awards parent_award
      on parent_award.id = post_comment.content_id
     and post_comment.content_type = 'award'
   where notification.recipient_id = $1
     and ($3::timestamptz is null
          or notification.created_at < $3::timestamptz
          or ($4::uuid is not null
              and notification.created_at = $3::timestamptz
              and notification.id < $4::uuid))
   order by notification.created_at desc, notification.id desc
   limit $2`;
