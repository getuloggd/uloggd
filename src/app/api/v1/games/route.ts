import { searchCatalogGames } from "@/integrations/igdb/igdb";
import { readCatalogFilters } from "@/features/catalog/catalog-filters";
import { spawndAvailability } from "@/integrations/spawnd/spawnd";
import { publicGame, type Page } from "@/server/api/shapes";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  CATALOG_MAX_PAGE,
  CATALOG_PAGE_SIZE,
  CATALOG_SORTS,
} from "@/features/catalog/catalog-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The catalogue, searched and filtered.
 *
 * Public, because the catalogue is: every game here is on a public page of the
 * site already, and the site's own search asks this from the browser, signed in
 * or not. It used to answer only a query, a sort and a page, which is why the
 * search page could not use it and searched on the server instead, holding the
 * whole page until IGDB answered. It reads every filter the page offers now,
 * through the same reader the page uses, so the two cannot disagree about what
 * a link means.
 *
 * `page` and `sort` still refuse a bad value outright rather than falling back:
 * they are the two an integration is most likely to get wrong, and a silent
 * default would look like a result.
 */
export const GET = apiRoute({
  public: true,
  scope: "catalog.read",
  bucket: "catalog",
  handle: async ({ request, db }) => {
    const params = new URL(request.url).searchParams;

    const page = Number(params.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > CATALOG_MAX_PAGE)
      throw new ApiFailure(
        "invalid_request",
        `page must be a whole number between 1 and ${CATALOG_MAX_PAGE}.`,
      );

    const sort = params.get("sort") ?? "popular";
    if (!CATALOG_SORTS.includes(sort as (typeof CATALOG_SORTS)[number]))
      throw new ApiFailure(
        "invalid_request",
        `sort must be one of ${CATALOG_SORTS.join(", ")}.`,
      );

    const result = await searchCatalogGames(readCatalogFilters(params));

    const meta: Page = {
      number: result.page,
      size: CATALOG_PAGE_SIZE,
      total_items: result.total,
      total_pages: result.totalPages,
      has_more: result.hasMore,
    };

    const ids = result.games.map((game) => game.id);
    // uloggd's own rating beside each game, in one query, and whether it can
    // be played on spawnd, from the embed registry in one read.
    const playableLoad = spawndAvailability(result.games);
    const ratings = await (ids.length
      ? db((client) =>
          client.query<{
            igdb_id: number;
            rating: number;
            rating_count: string;
          }>(
            "select igdb_id, rating, rating_count from public.get_community_game_ratings(game_ids => $1::integer[])",
            [ids],
          ),
        ).then(
          (answer) =>
            new Map(
              answer.rows.map((row) => [
                Number(row.igdb_id),
                {
                  rating: Number(row.rating),
                  count: Number(row.rating_count),
                },
              ]),
            ),
        )
      : Promise.resolve(new Map<number, { rating: number; count: number }>()));
    const playable = await playableLoad;
    return {
      data: result.games.map((game) => ({
        ...publicGame(game, ratings.get(game.id)),
        spawnd_available: playable.has(game.id),
      })),
      page: meta,
    };
  },
});
