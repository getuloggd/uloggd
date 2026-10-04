import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { dispatchClaimedPush } from "@/features/notifications/server/push-delivery";

export const runtime = "nodejs";
const bodySchema = z
  .object({
    notification_id: z.string().uuid(),
    lease_token: z.string().uuid(),
  })
  .strict();

/** Only the outbox worker can deliver an active, token-bound claim. */
export async function POST(request: Request) {
  const configured = process.env.PUSH_DISPATCH_SECRET;
  if (
    !configured ||
    !process.env.VAPID_PUBLIC_KEY ||
    !process.env.VAPID_PRIVATE_KEY
  )
    return new Response(null, { status: 503 });
  const secret = request.headers.get("x-push-secret");
  if (
    !secret ||
    Buffer.byteLength(secret) !== Buffer.byteLength(configured) ||
    !timingSafeEqual(Buffer.from(secret), Buffer.from(configured))
  )
    return new Response(null, { status: 401 });
  if (Number(request.headers.get("content-length") ?? 0) > 512)
    return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    return new Response(null, {
      status: await dispatchClaimedPush(
        parsed.data.notification_id,
        parsed.data.lease_token,
      ),
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
