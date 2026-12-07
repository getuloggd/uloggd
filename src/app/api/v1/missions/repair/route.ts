import { jsonBody } from "@/server/api/body";
import { apiRoute } from "@/server/api/route";
import { shopRefusal, spendOrBuy } from "@/features/shop/server/shop-read";
import { purchaseRequestKey } from "@/features/shop/server/purchase-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Repairing a mission streak that broke (`streak-repair`, migrations 0163
 * and 0165): a repair held (bought ahead in the shop or a gift) is spent
 * first, for free, and only with none held is one bought on the spot. Only
 * a streak of 3 days or more,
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
        spendOrBuy(client, {
          item: "streak-repair",
          requestKey,
          position: null,
        }),
      ),
    };
  },
});
