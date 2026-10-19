import "server-only";
import { eq } from "drizzle-orm";
import type { DomainDatabase } from "@/server/db/domain-database";
import {
  profiles,
  reviews,
  gameLists,
  gameAwards,
  screenshots,
  diaryEntries,
  profileComments,
  contentComments,
} from "@/server/db/schema/domain";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import type { PushKind } from "./push-copy";

/**
 * Where a push notification should land.
 *
 * The notification centre already resolves this in the browser, but it does so
 * for a page of rows at once and with the reader's own permissions. Push has
 * one row and service credentials, so the logic is separate rather than shared:
 * trying to reuse the batched version would mean carrying its shape into a
 * place that has no use for it.
 *
 * `notifications` stores `target_id`, which is an internal id, while every
 * route is addressed by `public_id`. Resolving that is the whole job here.
 *
 * Every path falls back to the feed rather than throwing. A notification that
 * opens the wrong page is a nuisance; one that fails to open is a lost message.
 */
type Notification = {
  kind: PushKind;
  actor_id: string | null;
  target_id: string | null;
  /** Who the notification is for; some destinations are the recipient's own. */
  recipient_id: string | null;
};

/**
 * Which route serves comments on each kind of post. A screenshot is a shot
 * or a clip, each with its own page: `screenshot` is a shot's, and
 * `CLIP_ROUTE` a clip's.
 */
const POST_ROUTE: Record<string, string> = {
  review: "review",
  list: "lists",
  screenshot: "shot",
  diary: "entry",
  award: "awards",
};
const CLIP_ROUTE = { screenshot: "clip" } as const;

/**
 * A screenshot's address: a shot's page or a clip's. Each page sends an id of
 * the other kind on to its own, so a notification that names the wrong one
 * still opens.
 */
async function screenshotRoute(
  database: DomainDatabase,
  id: string,
): Promise<{ publicId: string; segment: string } | null> {
  const [data] = await database
    .select({
      publicId: screenshots.publicId,
      mediaKind: screenshots.mediaKind,
    })
    .from(screenshots)
    .where(eq(screenshots.id, id))
    .limit(1);
  if (!data?.publicId) return null;
  return {
    publicId: data.publicId,
    segment:
      data.mediaKind === "video"
        ? CLIP_ROUTE.screenshot
        : POST_ROUTE.screenshot,
  };
}

async function publicId(
  database: DomainDatabase,
  table:
    "reviews" | "game_lists" | "game_awards" | "screenshots" | "diary_entries",
  id: string,
): Promise<string | null> {
  const model = {
    reviews,
    game_lists: gameLists,
    game_awards: gameAwards,
    screenshots,
    diary_entries: diaryEntries,
  }[table];
  const [data] = await database
    .select({ publicId: model.publicId })
    .from(model)
    .where(eq(model.id, id))
    .limit(1);
  return data?.publicId ?? null;
}

/**
 * The game a like is about, for the kinds whose sentence names one: a
 * review, a screenshot or a session. Read as the recipient, like the link.
 */
export async function pushTargetGameId(
  database: DomainDatabase,
  notification: Pick<Notification, "kind" | "target_id">,
): Promise<number | null> {
  const model =
    notification.kind === "review_like"
      ? reviews
      : notification.kind === "screenshot_like"
        ? screenshots
        : notification.kind === "journal_like"
          ? diaryEntries
          : null;
  if (!model || !notification.target_id) return null;
  const [data] = await database
    .select({ igdbId: model.igdbId })
    .from(model)
    .where(eq(model.id, notification.target_id))
    .limit(1);
  return data?.igdbId ?? null;
}

/**
 * Which of the Galeria's two kinds a screenshot notice is about, so its
 * sentence names a clip or a shot (`pushMessage`'s `media`). A like and a
 * removal are about the item itself; a comment, and a like on one, about the
 * item the comment is under. Null for every other kind, and for an item the
 * database no longer shows this reader, whose notice then reads as before
 * clips (a shot's words, or the gallery's for a removal).
 */
export async function pushTargetMedia(
  database: DomainDatabase,
  notification: Pick<Notification, "kind" | "target_id">,
): Promise<ScreenshotKind | null> {
  const target = notification.target_id;
  if (!target) return null;
  let screenshotId = target;
  switch (notification.kind) {
    case "screenshot_like":
    case "moderation_screenshot_removed":
      break;
    case "screenshot_comment":
    case "screenshot_comment_like": {
      const [comment] = await database
        .select({
          contentType: contentComments.contentType,
          contentId: contentComments.contentId,
        })
        .from(contentComments)
        .where(eq(contentComments.id, target))
        .limit(1);
      if (comment?.contentType !== "screenshot") return null;
      screenshotId = comment.contentId;
      break;
    }
    default:
      return null;
  }
  const [data] = await database
    .select({ mediaKind: screenshots.mediaKind })
    .from(screenshots)
    .where(eq(screenshots.id, screenshotId))
    .limit(1);
  if (!data) return null;
  return data.mediaKind === "video" ? "clip" : "shot";
}

/**
 * The recipient's username, which every push names under its sentence
 * (`pushMessage`). Read as the recipient, its own row.
 */
export async function pushRecipientUsername(
  database: DomainDatabase,
  recipientId: string,
): Promise<string | null> {
  const [data] = await database
    .select({ username: profiles.username })
    .from(profiles)
    .where(eq(profiles.id, recipientId))
    .limit(1);
  return data?.username ?? null;
}

export async function resolvePushTarget(
  database: DomainDatabase,
  notification: Notification,
  lang: string,
): Promise<string> {
  const feed = `/${lang}`;
  const actorProfile = async () => {
    if (!notification.actor_id) return feed;
    const [data] = await database
      .select({ username: profiles.username })
      .from(profiles)
      .where(eq(profiles.id, notification.actor_id))
      .limit(1);
    return data?.username ? `/${lang}/u/${data.username}` : feed;
  };

  const target = notification.target_id;
  switch (notification.kind) {
    case "follow":
      return actorProfile();

    case "mineral_transfer": {
      // Straight to what changed: the recipient's own wallet, where the
      // transfer sits at the top of the ledger.
      if (!notification.recipient_id) return feed;
      const [recipient] = await database
        .select({ username: profiles.username })
        .from(profiles)
        .where(eq(profiles.id, notification.recipient_id))
        .limit(1);
      return recipient?.username
        ? `/${lang}/wallet/${recipient.username}`
        : feed;
    }

    case "review_like": {
      if (!target) return feed;
      const id = await publicId(database, "reviews", target);
      return id ? `/${lang}/review/${id}` : feed;
    }
    case "list_like": {
      if (!target) return feed;
      const id = await publicId(database, "game_lists", target);
      return id ? `/${lang}/lists/${id}` : feed;
    }
    case "list_collaborator": {
      if (!target) return feed;
      const id = await publicId(database, "game_lists", target);
      return id ? `/${lang}/lists/${id}?edit=1` : feed;
    }
    case "award_like": {
      if (!target) return feed;
      const id = await publicId(database, "game_awards", target);
      return id ? `/${lang}/awards/${id}` : feed;
    }
    case "screenshot_like": {
      if (!target) return feed;
      const shot = await screenshotRoute(database, target);
      if (!shot) return feed;
      return shot.segment === "clip"
        ? `/${lang}/clip/${shot.publicId}`
        : `/${lang}/shot/${shot.publicId}`;
    }
    case "journal_like": {
      if (!target) return feed;
      const id = await publicId(database, "diary_entries", target);
      return id ? `/${lang}/entry/${id}` : feed;
    }

    case "profile_comment":
    case "profile_comment_like": {
      if (!target) return feed;
      // The wall it was written on, which is not always the recipient's: a like
      // on your comment can arrive from someone else's profile.
      const [comment] = await database
        .select({
          publicId: profileComments.publicId,
          profileId: profileComments.profileId,
        })
        .from(profileComments)
        .where(eq(profileComments.id, target))
        .limit(1);
      if (!comment?.publicId) return feed;
      const [owner] = await database
        .select({ username: profiles.username })
        .from(profiles)
        .where(eq(profiles.id, comment.profileId))
        .limit(1);
      return owner?.username
        ? `/${lang}/u/${owner.username}#comment-${comment.publicId}`
        : feed;
    }

    case "screenshot_comment":
    case "screenshot_comment_like":
    case "post_comment":
    case "post_comment_like": {
      if (!target) return feed;
      const [comment] = await database
        .select({
          publicId: contentComments.publicId,
          contentType: contentComments.contentType,
          contentId: contentComments.contentId,
        })
        .from(contentComments)
        .where(eq(contentComments.id, target))
        .limit(1);
      if (!comment?.publicId) return feed;
      if (comment.contentType === "screenshot") {
        const shot = await screenshotRoute(database, comment.contentId);
        return shot
          ? `/${lang}/${shot.segment}/${shot.publicId}#comment-${comment.publicId}`
          : feed;
      }
      const segment = POST_ROUTE[comment.contentType];
      if (!segment) return feed;
      const table =
        comment.contentType === "review"
          ? "reviews"
          : comment.contentType === "list"
            ? "game_lists"
            : comment.contentType === "screenshot"
              ? "screenshots"
              : comment.contentType === "award"
                ? "game_awards"
                : "diary_entries";
      const postId = await publicId(database, table, comment.contentId);
      return postId
        ? `/${lang}/${segment}/${postId}#comment-${comment.publicId}`
        : feed;
    }

    case "moderation_comment_removed":
    case "moderation_screenshot_removed":
    case "moderation_review_removed":
    case "moderation_entry_removed":
    case "moderation_list_removed":
    case "moderation_warning":
    case "moderation_reinstated":
      // Deliberately the feed: what was removed has no page left to open, and
      // pointing at where it used to be would be worse than not pointing. A
      // warning and a reinstatement are about the account rather than about
      // any one page, and both are already spelled out in the inbox.
      return feed;

    case "moderation_suspended":
      // The one moderation notice with somewhere to go, and the only page a
      // suspended account is allowed to open anyway.
      return `/${lang}/suspended`;

    case "arcade_release_decided":
    case "arcade_listing_decided":
    case "arcade_app_suspended":
    case "arcade_app_restored":
    case "arcade_app_hidden":
      // The game's Arcade page in the portal, where the decision, its reasons
      // and the timeline are. The target is the Arcade app, whose id is the
      // developer app's it was enabled on; anything else opens the list.
      return target && UUID.test(target)
        ? `/${lang}/developers/applications/${target}/arcade`
        : `/${lang}/developers/applications`;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
