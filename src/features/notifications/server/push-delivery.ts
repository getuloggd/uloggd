import "server-only";
import { createHash } from "node:crypto";
import { apiPool } from "@/server/db/pool";
import { ownedDatabase } from "@/server/db/owned-database";
import { deliverPush, type PushDevice } from "@/integrations/web-push/delivery";
import { pushTopic } from "@/integrations/web-push/topic";
import {
  ARCADE_PUSH_KINDS,
  isPushKind,
  isSystemPushKind,
  pushMessage,
} from "../push-copy";
import {
  pushRecipientUsername,
  pushTargetGameId,
  resolvePushTarget,
} from "../push-target";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import { getMediaUrl } from "@/features/media/media-url";
import type { UiLang } from "@/shared/i18n/ui-text";

type Delivery = {
  notification: {
    id: string;
    recipient_id: string;
    actor_id: string | null;
    kind: string;
    target_id: string | null;
    target_title: string | null;
  };
  recipient: { locale: string | null };
  actor: {
    username: string | null;
    display_name: string | null;
    avatar_url: string | null;
  } | null;
  subscriptions: PushDevice[];
};

/**
 * The site's own icon, the one the service worker falls back to. System
 * notices (moderation, Arcade's review and safety decisions; see
 * `isSystemPushKind`) are delivered with it and with no actor at all: the
 * moderator or reviewer who acted is never shown to the person acted on
 * (docs/architecture/arcade.md 8.1 and 9.4), whatever the row still carries.
 */
const SITE_ICON = "/icons/icon-192.png";

const ARCADE_KINDS = new Set<string>(ARCADE_PUSH_KINDS);

/**
 * What a push replaces on the device (its tag) and at the push service (its
 * topic). Usually the notification itself, so a retry replaces its own copy.
 * An Arcade notice replaces the older one of the same kind about the same
 * game in the inbox (private.arcade_notify inserts it anew), so its tag and
 * topic come from that pair and the phone keeps one as well. The topic is a
 * hash of it: the header takes 32 URL-safe characters.
 */
function replaces(notification: Delivery["notification"]) {
  if (!ARCADE_KINDS.has(notification.kind) || !notification.target_id)
    return { tag: notification.id, topic: pushTopic(notification.id) };
  const tag = `arcade:${notification.kind}:${notification.target_id}`;
  return {
    tag,
    topic: pushTopic(
      createHash("sha256").update(tag).digest("base64url").slice(0, 32),
    ),
  };
}

export async function dispatchClaimedPush(
  notificationId: string,
  token: string,
): Promise<number> {
  const {
    rows: [row],
  } = await apiPool().query<{ delivery: Delivery | null }>(
    "select private.push_delivery_payload($1::uuid,$2::uuid) as delivery",
    [notificationId, token],
  );
  const data = row?.delivery;
  if (!data) return 409;
  const notification = data.notification;
  if (!isPushKind(notification.kind)) return 503;
  if (!data.subscriptions.length) return 204;
  const lang: UiLang =
    data.recipient.locale === "en" || data.recipient.locale === "es"
      ? data.recipient.locale
      : "pt-BR";
  const kind = notification.kind as Parameters<
    typeof resolvePushTarget
  >[1]["kind"];
  const [url, gameId, recipient] = await ownedDatabase(
    { id: notification.recipient_id, mfaVerified: false },
    async (database) =>
      [
        await resolvePushTarget(database, { ...notification, kind }, lang),
        await pushTargetGameId(database, { ...notification, kind }),
        await pushRecipientUsername(database, notification.recipient_id),
      ] as const,
  );
  // A like on a review, screenshot or session is titled with the game's name;
  // the stored title is the review's own title or the game's slug.
  const gameName = gameId
    ? ((await getGamesByIds([gameId]).catch(() => []))[0]?.name ?? null)
    : null;
  const system = isSystemPushKind(notification.kind);
  const actor = system ? null : data.actor;
  const copy = pushMessage(
    notification.kind,
    actor?.display_name || (actor?.username ? `@${actor.username}` : null),
    gameName ?? notification.target_title,
    lang,
    // A browser can hold several accounts and keeps pushing for the one that
    // turned notifications on there, so each push says whose it is.
    recipient,
  );
  const { tag, topic } = replaces(notification);
  const result = await deliverPush(
    data.subscriptions,
    JSON.stringify({
      ...copy,
      url,
      tag,
      icon: system
        ? SITE_ICON
        : actor?.avatar_url
          ? getMediaUrl(actor.avatar_url)
          : null,
    }),
    // A retry after a lost acknowledgement, or a newer Arcade notice,
    // replaces the copy the push service still holds.
    topic,
  );
  if (result.expired.length)
    await apiPool().query(
      "select private.remove_expired_push_devices($1::uuid,$2::uuid,$3::uuid[])",
      [notificationId, token, result.expired],
    );
  return result.failed ? 503 : 204;
}
