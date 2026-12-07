import { jsonBody, optionalText, requireOneOf } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { buyShopItem, shopRefusal } from "@/features/shop/server/shop-read";
import { purchaseRequestKey } from "@/features/shop/server/purchase-request";
import { FRAME_ITEMS } from "@/features/shop/shop-types";

/** What this route sells: a protection and the avatar frames. */
const SOLD_HERE = ["streak-protection", ...FRAME_ITEMS] as const;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Buying a streak protection or an avatar frame, for the caller or as a
 * gift (`public.buy_shop_item`, migrations 0163 and 0164). The swap and the
 * repair are bought where they are used, `POST /missions/reroll` and
 * `POST /missions/repair`. `quantity` is 1, the only amount the shop sells.
 *
 * The database decides everything: only accounts the mineral rules trust,
 * the price in its own mineral, one bought protection held at a time, a
 * frame owned once and not after a seasonal one's end, and for a gift
 * somebody who follows the caller back, under the sending rules (blocks
 * either way, suspension, a private profile), three a day. Each
 * refusal comes back with its rule as `error.reason`. `request_key` (or
 * an `Idempotency-Key` header) makes it safe to retry: the same key
 * answers with the purchase already made, `replayed: true`, and pays
 * nothing again.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  status: 201,
  refusal: shopRefusal,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const item = requireOneOf(body, "item", SOLD_HERE);
    if (
      body.quantity !== undefined &&
      body.quantity !== null &&
      body.quantity !== 1
    )
      throw new ApiFailure("invalid_request", "quantity is 1.");
    const giftTo = optionalText(body, "gift_to", 40);
    const requestKey = purchaseRequestKey(body, request.headers);
    return {
      data: await db((client) =>
        buyShopItem(client, { item, giftTo, requestKey, position: null }),
      ),
    };
  },
});
