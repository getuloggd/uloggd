import { countedLimit } from "@/server/api/paging";
import { apiRoute } from "@/server/api/route";
import { series } from "@/features/series/server/api/series";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { isSystemPushKind } from "@/features/notifications/push-copy";
import { notificationTitle } from "@/features/notifications/notification-title";
import { commentPath, postPath } from "@/features/comments/comment-paths";
import type { CommentOn } from "@/features/comments/comment-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = {
  id: string;
  kind: string;
  target_id: string | null;
  target_title: string | null;
  created_at: string;
  read_at: string | null;
  actor_username: string | null;
  recipient_username: string | null;
  actor_display_name: string | null;
  actor_avatar_url: string | null;
  review_public_id: string | null;
  list_public_id: string | null;
  award_public_id: string | null;
  screenshot_public_id: string | null;
  /** 'video' when the screenshot liked, or commented on, is a clip. */
  screenshot_media_kind: string | null;
  entry_public_id: string | null;
  wall_public_id: string | null;
  wall_owner: string | null;
  wall_is_reply: boolean | null;
  post_comment_public_id: string | null;
  post_comment_is_reply: boolean | null;
  /** On the six kinds about a comment, whether that comment has a GIF. */
  comment_gif: boolean;
  post_parent_kind: string | null;
  target_igdb_id: number | null;
  post_parent_public_id: string | null;
};

/**
 * Where a notification points, as one path.
 *
 * The browser used to work this out from eleven separate reads: the
 * notifications, then the rows they name, then the rows *those* name, because
 * a reply's address is its parent's address plus an anchor. All of it is a
 * join, and doing it here means the answer arrives resolved instead of the
 * page filling in over four round trips.
 *
 * The language prefix is left off. It belongs to whoever is reading, not to
 * the notification, and this API does not know which one they are in.
 */
function pathOf(row: Row) {
  const anchor = (route: string, publicId: string | null) =>
    publicId ? `${route}#comment-${publicId}` : route;
  // A shot's page or a clip's. Each page sends an id of the other kind on to
  // its own, so a link that names the wrong one still opens.
  const gallery = row.screenshot_media_kind === "video" ? "clip" : "shot";

  switch (row.kind) {
    case "mineral_transfer":
      return row.recipient_username ? `wallet/${row.recipient_username}` : null;
    case "profile_comment":
    case "profile_comment_like":
      return row.wall_owner
        ? anchor(postPath("profile", row.wall_owner), row.wall_public_id)
        : null;
    case "screenshot_comment":
    case "screenshot_comment_like":
      return row.post_parent_public_id
        ? anchor(
            postPath("screenshot", row.post_parent_public_id, gallery),
            row.post_comment_public_id,
          )
        : null;
    case "post_comment":
    case "post_comment_like":
      // A post's own kinds only: a screenshot's comments have kinds of their
      // own, above.
      return POST_KINDS.has(row.post_parent_kind ?? "") &&
        row.post_parent_public_id
        ? anchor(
            postPath(
              row.post_parent_kind as CommentOn,
              row.post_parent_public_id,
            ),
            row.post_comment_public_id,
          )
        : null;
    case "review_like":
      return row.review_public_id ? `review/${row.review_public_id}` : null;
    case "list_like":
      return row.list_public_id ? `lists/${row.list_public_id}` : null;
    // Straight into editing: being added is an invitation to add a game.
    case "list_collaborator":
      return row.list_public_id ? `lists/${row.list_public_id}?edit=1` : null;
    case "award_like":
      return row.award_public_id ? `awards/${row.award_public_id}` : null;
    case "screenshot_like":
      return row.screenshot_public_id
        ? `${gallery}/${row.screenshot_public_id}`
        : null;
    case "journal_like":
      return row.entry_public_id ? `entry/${row.entry_public_id}` : null;
    // An Arcade app's id is its developer app's id, so the notice opens the
    // portal's Arcade section for that app.
    case "arcade_release_decided":
    case "arcade_listing_decided":
    case "arcade_app_suspended":
    case "arcade_app_restored":
    case "arcade_app_hidden":
      return row.target_id
        ? `developers/applications/${row.target_id}/arcade`
        : null;
    default:
      return null;
  }
}

const POST_KINDS = new Set(["review", "list", "diary", "award"]);

/**
 * The comment's own page, for the six kinds about a comment: where the
 * comment is shown with what it answers and what answers it, however deep in
 * its thread it sits. `path` stays the item's page with its anchor, as it
 * always was. Null whenever `path` is: a comment's page needs its item
 * readable, as the item's own page does, and null too when the reader can
 * no longer see the comment.
 */
function commentPathOf(row: Row, path: string | null) {
  if (!path) return null;
  switch (row.kind) {
    case "profile_comment":
    case "profile_comment_like":
      return row.wall_public_id ? commentPath(row.wall_public_id) : null;
    case "screenshot_comment":
    case "screenshot_comment_like":
    case "post_comment":
    case "post_comment_like":
      return row.post_comment_public_id
        ? commentPath(row.post_comment_public_id)
        : null;
    default:
      return null;
  }
}

// Row level security applies to every join here, so a target the reader may no
// longer see comes back as nulls and the notification keeps its words without
// a link, rather than pointing at a page that would refuse them.
//
// The two comment joins are on the target alone, and a moderation notice's
// target can be a comment too, so only the six kinds about a comment read its
// GIF. A removed comment keeps none (forget_removed_gif), and one the reader
// cannot see joins as nulls: false either way.
const QUERY = `
  select notification.id, notification.kind, notification.target_id,
         notification.target_title, notification.created_at,
         notification.read_at,
         actor.username as actor_username,
         recipient.username as recipient_username,
         actor.display_name as actor_display_name,
         actor.avatar_url as actor_avatar_url,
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
         coalesce(liked_review.igdb_id, liked_shot.igdb_id, liked_entry.igdb_id)
           as target_igdb_id,
         coalesce(parent_review.public_id, parent_list.public_id,
                  parent_entry.public_id, parent_shot.public_id,
                  parent_award.public_id)
           as post_parent_public_id
    from public.notifications notification
    left join public.profiles actor on actor.id = notification.actor_id
    left join public.profiles recipient on recipient.id = notification.recipient_id
    left join public.reviews liked_review
      on liked_review.id = notification.target_id
     and notification.kind = 'review_like'
    left join public.game_lists liked_list
      on liked_list.id = notification.target_id
     and notification.kind in ('list_like', 'list_collaborator')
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
   order by notification.created_at desc
   limit $2`;

const PREFERENCES = `follows_enabled, review_likes_enabled,
  list_likes_enabled, comments_enabled, screenshots_enabled,
  journal_likes_enabled`;

export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const limit = countedLimit(request, 40, 100);

    return await db(async (client) => {
      const [{ rows }, preferences] = await series(
        () => client.query<Row>(QUERY, [identity.profileId, limit]),
        () =>
          client.query(
            `select ${PREFERENCES} from public.notification_preferences
            where profile_id = $1`,
            [identity.profileId],
          ),
      );

      // A like on a review, screenshot or session is about a game, and the
      // sentence names the game ("curtiu sua avaliação de Streets of Rage 4").
      // The stored title is the review's own title or the game's slug, so
      // the name comes from the catalogue; the stored text stays as the
      // fallback for a game it no longer has.
      const gameIds = [
        ...new Set(
          rows
            .map((row) => Number(row.target_igdb_id))
            .filter((id) => Number.isInteger(id) && id > 0),
        ),
      ];
      const names = new Map(
        (gameIds.length
          ? await getGamesByIds(gameIds).catch(() => [])
          : []
        ).map((game) => [game.id, game.name]),
      );
      return {
        data: rows.map((row) => {
          const path = pathOf(row);
          return {
            id: row.id,
            kind: row.kind,
            created_at: row.created_at,
            read_at: row.read_at,
            // A comment's start is stored as written, in Markdown: its words.
            // A like keeps the comment's first 80 characters, which for a
            // comment that is a GIF alone are none: no title, then, as for
            // any comment with nothing readable left.
            target_title:
              names.get(Number(row.target_igdb_id)) ??
              (notificationTitle(row.kind, row.target_title) || null),
            // Whether the comment the notice is about carries a GIF, so a
            // sentence left without a title by a comment that is a GIF alone
            // can say so rather than end on nothing. False on other kinds.
            comment_gif: row.comment_gif === true,
            // A notice from moderation or from Arcade is about the account's
            // own things, and its sentence stands alone: whoever decided it is
            // never named or pictured, even where the row still records them
            // (the moderation_* kinds always have).
            actor:
              row.actor_username && !isSystemPushKind(row.kind)
                ? {
                    username: row.actor_username,
                    display_name: row.actor_display_name,
                    avatar_url: row.actor_avatar_url,
                  }
                : null,
            path,
            comment_path: commentPathOf(row, path),
            is_reply: Boolean(row.wall_is_reply || row.post_comment_is_reply),
          };
        }),
        preferences: preferences.rows[0] ?? null,
      };
    });
  },
});

export const PATCH = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ db }) => {
    await db((client) =>
      client.query("select public.mark_all_notifications_read()"),
    );
    return { data: { read_all: true } };
  },
});
