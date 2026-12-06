import { apiRoute } from "@/server/api/route";
import { readShop } from "@/features/shop/server/shop-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The shop's catalogue: each item, the mineral it costs and how many, how
 * many the reader holds and may hold, and why the reader cannot buy it now
 * (`reason`, null when they can). Open to visitors, who get the catalogue
 * with `authentication_required` on every item and no balance.
 */
export const GET = apiRoute({
  public: true,
  scope: "profile.read",
  bucket: "read",
  handle: ({ identity, db }) =>
    db(async (client) => ({
      data: await readShop(client, identity !== null),
    })),
});
