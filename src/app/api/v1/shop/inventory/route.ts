import { apiRoute } from "@/server/api/route";
import { countedLimit } from "@/server/api/paging";
import { readInventoryQuery } from "@/features/shop/inventory-query";
import {
  decodeInventoryCursor,
  readShopInventory,
} from "@/features/shop/server/shop-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller's inventory, one page at a time: protections (bought or
 * received, held or spent, and the day each spent one covered), gifts sent,
 * repairs and swaps, filtered by category, state and a search, newest first
 * or by name, with the protections held against their ceilings and the
 * counts for each filter. Names are read in `lang`. Yours alone.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const params = new URL(request.url).searchParams;
    const query = readInventoryQuery((name) => params.get(name));
    const asked = params.get("lang");
    const lang = asked === "pt-BR" || asked === "es" ? asked : "en";
    const cursor = decodeInventoryCursor(params.get("cursor"));
    const limit = countedLimit(request, 20, 50);
    return db(async (client) => {
      const { answer, next_cursor } = await readShopInventory(client, {
        query,
        lang,
        cursor,
        limit,
      });
      return { data: answer, next_cursor };
    });
  },
});
