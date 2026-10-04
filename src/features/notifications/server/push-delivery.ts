import "server-only";
import { apiPool } from "@/server/db/pool";
import { ownedDatabase } from "@/server/db/owned-database";
import { deliverPush, type PushDevice } from "@/integrations/web-push/delivery";
import { isPushKind, pushMessage } from "../push-copy";
import { resolvePushTarget } from "../push-target";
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
  const copy = pushMessage(
    notification.kind,
    data.actor?.display_name ||
      (data.actor?.username ? `@${data.actor.username}` : null),
    notification.target_title,
    lang,
  );
  const url = await ownedDatabase(
    { id: notification.recipient_id, mfaVerified: false },
    (database) =>
      resolvePushTarget(
        database,
        {
          ...notification,
          kind: notification.kind as Parameters<
            typeof resolvePushTarget
          >[1]["kind"],
        },
        lang,
      ),
  );
  const result = await deliverPush(
    data.subscriptions,
    JSON.stringify({
      ...copy,
      url,
      tag: notification.id,
      icon: data.actor?.avatar_url ? getMediaUrl(data.actor.avatar_url) : null,
    }),
  );
  if (result.expired.length)
    await apiPool().query(
      "select private.remove_expired_push_devices($1::uuid,$2::uuid,$3::uuid[])",
      [notificationId, token, result.expired],
    );
  return result.failed ? 503 : 204;
}
