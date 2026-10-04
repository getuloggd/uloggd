import "server-only";
import webpush from "web-push";
import { getSiteConfig } from "@/shared/constants/site-config";

export type PushDevice = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** Bounded device concurrency; retryable failures remain in the durable outbox. */
export async function deliverPush(devices: PushDevice[], payload: string) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || `mailto:${getSiteConfig().contactEmail}`,
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  const expired: string[] = [];
  let failed = false;
  for (let offset = 0; offset < devices.length; offset += 4) {
    await Promise.all(
      devices.slice(offset, offset + 4).map(async (device) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: device.endpoint,
              keys: { p256dh: device.p256dh, auth: device.auth },
            },
            payload,
            { timeout: 8_000 },
          );
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) expired.push(device.id);
          else failed = true;
        }
      }),
    );
  }
  return { expired, failed };
}
