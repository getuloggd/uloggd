import type { NextRequest } from "next/server";
import { resolveGameCover } from "@/features/games/game-cover";
import { getGamesByIds, searchGames } from "@/integrations/igdb/igdb";
import { getAuthUser } from "@/server/auth/session";
import {
  searchCatalogPeople,
  readSavedCatalogCovers,
} from "@/features/catalog/server/catalog-personalization";
import { getSpawndGame } from "@/integrations/spawnd/spawnd";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const ids = (request.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, 6);
  if (query.length < 2 && ids.length === 0)
    return Response.json({ results: [], people: [] });

  try {
    // The header answers "take me to a game or a person" and nothing else.
    // Lists used to be a third section here; finding one is what the search
    // page is for, and querying for them cost a database round trip on every
    // keystroke to fill a section people were not using to navigate.
    //
    const sanitized = query
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}\s._-]/gu, "")
      .trim()
      .slice(0, 64);
    const wantsEntities =
      request.nextUrl.searchParams.get("scope") !== "games" &&
      ids.length === 0 &&
      sanitized.length >= 2;

    // Catalog, session and public people searches are independent.
    const [results, user, people] = await Promise.all([
      ids.length
        ? getGamesByIds(ids).then((games) =>
            games.map((game) => ({ ...game, kind: "game" as const })),
          )
        : searchGames(query),
      getAuthUser(),
      wantsEntities ? searchCatalogPeople(sanitized) : Promise.resolve([]),
    ]);

    const savedGames =
      user && results.length
        ? await readSavedCatalogCovers(
            user,
            user.id,
            results.map((game) => game.id),
          )
        : [];
    const covers = new Map(
      (savedGames ?? []).map((game) => [game.igdb_id, game.custom_cover_url]),
    );
    const personalizedResults = results.map((game) => ({
      ...game,
      coverUrl: resolveGameCover(game.coverUrl, covers.get(game.id)),
      fallbackCoverUrl: game.coverUrl,
      spawndAvailable: getSpawndGame({
        igdbId: game.id,
        // The second key. A third of spawnd's catalogue has no IGDB id, so
        // without this a search said "no demo" about games that have one.
        steamAppId: game.steamAppId,
        lang: "en",
      }).available,
    }));
    return Response.json(
      {
        results: personalizedResults,
        people: (people ?? []).map((person) => ({
          id: person.id,
          username: String(person.username),
          displayName: person.display_name,
          avatarUrl: person.avatar_url,
          verified: Boolean(person.verified),
        })),
      },
      {
        headers: {
          "Cache-Control": user
            ? "private, no-store"
            : "public, max-age=60, s-maxage=300",
        },
      },
    );
  } catch (error) {
    console.error("IGDB search failed", error);
    return Response.json({ error: "search_unavailable" }, { status: 502 });
  }
}
