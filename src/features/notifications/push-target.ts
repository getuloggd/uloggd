import "server-only";
import { eq, sql } from "drizzle-orm";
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
  notifications,
} from "@/server/db/schema/domain";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { commentHref, postPath } from "@/features/comments/comment-paths";
import {
  isFrame,
  isShopItem,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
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
  /** The notice's own id, which a release notice reads its game from. */
  id?: string;
  kind: PushKind;
  actor_id: string | null;
  target_id: string | null;
  /** Who the notification is for; some destinations are the recipient's own. */
  recipient_id: string | null;
};

/**
 * A screenshot's address under `/{lang}/`: a shot's page or a clip's. Each
 * page sends an id of the other kind on to its own, so a notification that
 * names the wrong one still opens.
 */
async function screenshotPath(
  database: DomainDatabase,
  id: string,
): Promise<string | null> {
  const [data] = await database
    .select({
      publicId: screenshots.publicId,
      mediaKind: screenshots.mediaKind,
    })
    .from(screenshots)
    .where(eq(screenshots.id, id))
    .limit(1);
  if (!data?.publicId) return null;
  return postPath(
    "screenshot",
    data.publicId,
    data.mediaKind === "video" ? "clip" : null,
  );
}

/**
 * A comment's public id, read as the recipient, as the comment's page reads
 * it: row level security shows a post's comment only while its item is
 * visible to them, and a wall comment only while neither its author nor the
 * wall's owner is hidden from them.
 */
async function commentPublicId(
  database: DomainDatabase,
  table: "content_comments" | "profile_comments",
  id: string,
): Promise<string | null> {
  const model =
    table === "profile_comments" ? profileComments : contentComments;
  const [data] = await database
    .select({ publicId: model.publicId })
    .from(model)
    .where(eq(model.id, id))
    .limit(1);
  return data?.publicId ?? null;
}

async function publicId(
  database: DomainDatabase,
  table: "reviews" | "game_lists" | "game_awards" | "diary_entries",
  id: string,
): Promise<string | null> {
  const model = {
    reviews,
    game_lists: gameLists,
    game_awards: gameAwards,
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
  notification: Pick<Notification, "id" | "kind" | "target_id">,
): Promise<number | null> {
  // A release notice names its game itself (0152).
  if (notification.kind === "wishlist_release") {
    if (!notification.id) return null;
    const [row] = await database
      .select({ igdbId: notifications.targetIgdbId })
      .from(notifications)
      .where(eq(notifications.id, notification.id))
      .limit(1);
    return row?.igdbId ?? null;
  }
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
 * What a shop gift was, read from the recipient's own row of it (the
 * purchase is the giver's, which the recipient may not read): a frame, or
 * a swap or a repair held (0165). Null for a protection, any other kind,
 * and an item this build does not know.
 */
export async function pushGiftItem(
  database: DomainDatabase,
  notification: Pick<Notification, "kind" | "target_id">,
): Promise<ShopItemSlug | null> {
  if (notification.kind !== "shop_gift" || !notification.target_id) return null;
  const { rows } = await database.execute<{ item: string }>(
    sql`select item from public.shop_cosmetics
         where purchase_id = ${notification.target_id}
         union all
         select item from public.shop_held_items
         where purchase_id = ${notification.target_id}
         limit 1`,
  );
  const item = rows[0]?.item;
  return item && isShopItem(item) ? item : null;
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
    // The list, where its page offers to accept: only while the invitee may
    // read it (a public list). A private one stays closed until they accept
    // from the inbox, so the push opens the feed and its bell.
    case "list_invitation":
    case "list_invitation_accepted":
    case "list_collaborator_left": {
      if (!target) return feed;
      const id = await publicId(database, "game_lists", target);
      return id ? `/${lang}/lists/${id}` : feed;
    }
    case "award_like": {
      if (!target) return feed;
      const id = await publicId(database, "game_awards", target);
      return id ? `/${lang}/awards/${id}` : feed;
    }
    case "screenshot_like": {
      if (!target) return feed;
      const path = await screenshotPath(database, target);
      return path ? `/${lang}/${path}` : feed;
    }
    case "journal_like": {
      if (!target) return feed;
      const id = await publicId(database, "diary_entries", target);
      return id ? `/${lang}/entry/${id}` : feed;
    }

    case "profile_comment":
    case "profile_comment_like":
    case "screenshot_comment":
    case "screenshot_comment_like":
    case "post_comment":
    case "post_comment_like": {
      // The comment's own page, which shows it with what it answers and what
      // answers it however deep in its thread it sits, and links to its item
      // or wall. The target is the comment, so its item is not read here.
      if (!target) return feed;
      const id = await commentPublicId(
        database,
        notification.kind.startsWith("profile_")
          ? "profile_comments"
          : "content_comments",
        target,
      );
      return id ? commentHref(lang, id) : feed;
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

    case "wishlist_release": {
      // The game's page, where it can be bought, logged or taken off the
      // wishlist.
      const gameId = await pushTargetGameId(database, notification);
      const [game] = gameId
        ? await getGamesByIds([gameId]).catch(() => [])
        : [];
      return game?.slug ? `/${lang}/game/${game.slug}` : feed;
    }

    // The recipient's badges, where the new one is first.
    case "badge_earned": {
      if (!notification.recipient_id) return feed;
      const username = await pushRecipientUsername(
        database,
        notification.recipient_id,
      );
      return username ? `/${lang}/u/${username}/badges` : feed;
    }

    // Missões, where the day's missions are done and rewards claimed.
    case "mission_streak_risk":
    case "mission_reward":
      return `/${lang}/missions`;
    // A gift from the shop: a frame in the inventory's cosmetics, where it
    // is worn; a protection, a swap or a repair in Missões, where it is used.
    case "shop_gift":
      return isFrame(await pushGiftItem(database, notification))
        ? `/${lang}/shop/inventory?category=cosmetics`
        : `/${lang}/missions`;
  }
}
