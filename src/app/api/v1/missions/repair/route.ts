import { jsonBody } from "@/server/api/body";
import { apiRoute } from "@/server/api/route";
import { buyShopItem, shopRefusal } from "@/features/shop/server/shop-read";
import { purchaseRequestKey } from "@/features/shop/server/purchase-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Repairing a mission streak that broke, bought on the spot
 * (`streak-repair`, migration 0163). Only a streak of 3 days or more,
 * within 48 hours of the break, once every 30 days, and not in a week that
 * already had a bought cover; the missed day is covered and the streak goes
 * on without growing. Refusals come back with `error.reason`;
 * `request_key` makes it safe to retry.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  status: 201,
  refusal: shopRefusal,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const requestKey = purchaseRequestKey(body, request.headers);
    return {
      data: await db((client) =>
        buyShopItem(client, {
          item: "streak-repair",
          giftTo: null,
          requestKey,
          position: null,
        }),
      ),
    };
  },
});
