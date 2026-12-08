import { countedLimit } from "@/server/api/paging";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  INBOX_QUERY,
  inboxCursor,
} from "@/features/notifications/server/inbox-page";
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
  actor_avatar_frame: string | null;
  /** On a shop_gift, the frame given; null for anything else. */
  gift_frame: string | null;
  /** On a shop_gift, the swap or repair given to hold (0165); null otherwise. */
  gift_held: string | null;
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
  /** On a list_invitation, whether it still waits on an answer. */
  invitation_pending: boolean;
  /** Where the next page starts after this row (`next_cursor`). */
  cursor: string;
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
    // The list while the invitee may read it (a public one), where its page
    // offers to accept as the inbox does; a private one, nowhere yet.
    case "list_invitation":
    case "list_invitation_accepted":
    case "list_collaborator_left":
      return row.list_public_id ? `lists/${row.list_public_id}` : null;
    case "award_like":
      return row.award_public_id ? `awards/${row.award_public_id}` : null;
    case "screenshot_like":
      return row.screenshot_public_id
        ? `${gallery}/${row.screenshot_public_id}`
        : null;
    case "journal_like":
      return row.entry_public_id ? `entry/${row.entry_public_id}` : null;
    case "mission_streak_risk":
    case "mission_reward":
      return "missions";
    case "badge_earned":
      return row.recipient_username
        ? `u/${row.recipient_username}/badges`
        : null;
    // A protection, a swap or a repair is used in Missões; a frame sits in
    // the inventory's cosmetics, where it is worn.
    case "shop_gift":
      return row.gift_frame ? "shop/inventory?category=cosmetics" : "missions";
    default:
      return null;
  }
}

/**
 * Where a notice goes once the games it names are known: a wishlisted
 * game's release opens the game's page, which only the catalogue can name.
 */
function gamePathOf(row: Row, slugs: Map<number, string>) {
  if (row.kind !== "wishlist_release") return pathOf(row);
  const slug = slugs.get(Number(row.target_igdb_id));
  return slug ? `game/${slug}` : null;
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

const PREFERENCES = `follows_enabled, review_likes_enabled,
  list_likes_enabled, comments_enabled, screenshots_enabled,
  journal_likes_enabled, releases_enabled, missions_enabled, badges_enabled`;

export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const limit = countedLimit(request, 40, 100);
    const before = inboxCursor(new URL(request.url).searchParams.get("before"));
    if (!before)
      throw new ApiFailure(
        "invalid_request",
        "before must be a next_cursor or a timestamp.",
      );

    return await db(async (client) => {
      const [{ rows }, preferences] = await series(
        () =>
          client.query<Row>(INBOX_QUERY, [
            identity.profileId,
            limit,
            before.at,
            before.id,
          ]),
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
      const games = gameIds.length
        ? await getGamesByIds(gameIds).catch(() => [])
        : [];
      const names = new Map(games.map((game) => [game.id, game.name]));
      const slugs = new Map(games.map((game) => [game.id, game.slug]));
      return {
        data: rows.map((row) => {
          const path = gamePathOf(row, slugs);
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
            // A notice from moderation is about the account's
            // own things, and its sentence stands alone: whoever decided it is
            // never named or pictured, even where the row still records them
            // (the moderation_* kinds always have).
            actor:
              row.actor_username && !isSystemPushKind(row.kind)
                ? {
                    username: row.actor_username,
                    display_name: row.actor_display_name,
                    avatar_url: row.actor_avatar_url,
                    avatar_frame: row.actor_avatar_frame,
                  }
                : null,
            // What a shop gift was: the frame, the swap or repair held, or
            // a streak protection.
            gift_item:
              row.kind === "shop_gift"
                ? (row.gift_frame ?? row.gift_held ?? "streak-protection")
                : null,
            // On a badge_earned, the badge's slug (also its target_title),
            // which the catalogue names and draws. Null on other kinds.
            badge: row.kind === "badge_earned" ? row.target_title : null,
            path,
            comment_path: commentPathOf(row, path),
            is_reply: Boolean(row.wall_is_reply || row.post_comment_is_reply),
            // An invitation to edit a list: the list it is for, by the id the
            // answer takes (POST or DELETE /lists/invitations/{list_id}),
            // and whether it still waits. Null on every other kind.
            invitation:
              row.kind === "list_invitation" && row.target_id
                ? {
                    list_id: row.target_id,
                    pending: row.invitation_pending === true,
                  }
                : null,
          };
        }),
        preferences: preferences.rows[0] ?? null,
        // A full page may have more after it; a short one is the end.
        next_cursor:
          rows.length === limit ? rows[rows.length - 1].cursor : null,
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
