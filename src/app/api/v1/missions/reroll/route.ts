import { jsonBody, optionalInt } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { shopRefusal, spendOrBuy } from "@/features/shop/server/shop-read";
import { purchaseRequestKey } from "@/features/shop/server/purchase-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Swapping one of today's daily missions for another (`mission-reroll`,
 * migrations 0163 and 0165): a swap held (bought ahead in the shop or a
 * gift) is spent first, for free, and only with none held is one bought on
 * the spot. Once a day, only a mission not done yet, for the caller alone. The new mission is fixed for the person and
 * the day, and counts only what is done after the swap. Refusals come back
 * with `error.reason`; `request_key` makes it safe to retry.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  status: 201,
  refusal: shopRefusal,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const position = optionalInt(body, "position", 1, 10);
    if (position === null)
      throw new ApiFailure("invalid_request", "position is required.");
    const requestKey = purchaseRequestKey(body, request.headers);
    return {
      data: await db((client) =>
        spendOrBuy(client, {
          item: "mission-reroll",
          requestKey,
          position,
        }),
      ),
    };
  },
});
