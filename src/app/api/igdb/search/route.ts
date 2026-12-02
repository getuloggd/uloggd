import type { NextRequest } from "next/server";
import { resolveGameCover } from "@/features/games/game-cover";
import {
  getGamesByIds,
  searchGames,
  type GameSearchResult,
} from "@/integrations/igdb/igdb";
import { getAuthUser } from "@/server/auth/session";
import {
  searchCatalogPeople,
  readSavedCatalogCovers,
} from "@/features/catalog/server/catalog-personalization";
import { spawndAvailability } from "@/integrations/spawnd/spawnd";
import { platformAbbreviations } from "@/features/catalog/server/local-catalog-readers";
import { namesOf } from "@/features/catalog/server/catalog-readers";
import { platformsByAge } from "@/features/catalog/game-result-details";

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
            games.map((game): GameSearchResult => ({
              id: game.id,
              name: game.name,
              slug: game.slug,
              coverUrl: game.coverUrl,
              releaseYear: game.releaseYear,
              releaseTimestamp: game.releaseTimestamp,
              platforms: game.platforms,
              kind: "game",
              steamAppId: game.steamAppId,
              type: game.type,
              baseGameId: null,
              developer: game.developers[0] ?? null,
            })),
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
    // One registry read for the whole list. steamAppId is the second key: a
    // third of spawnd's catalogue has no IGDB id. The name of the game an
    // edition, port or DLC belongs to is one small read for the whole list,
    // and a search without it still answers.
    const baseIds = [
      ...new Set(
        results
          .map((game) => game.baseGameId)
          .filter((id): id is number => typeof id === "number"),
      ),
    ];
    const [playable, abbreviations, baseNames] = await Promise.all([
      spawndAvailability(results),
      platformAbbreviations(),
      baseIds.length
        ? namesOf(baseIds).catch(() => new Map<number, string>())
        : new Map<number, string>(),
    ]);
    const personalizedResults = results.map((game) => {
      const platformShort = platformsByAge(game.platforms, abbreviations);
      return {
        ...game,
        coverUrl: resolveGameCover(game.coverUrl, covers.get(game.id)),
        fallbackCoverUrl: game.coverUrl,
        spawndAvailable: playable.has(game.id),
        platformLabel: platformShort[0] ?? null,
        platformMore: Math.max(0, game.platforms.length - 1),
        platformShort,
        parent:
          game.baseGameId != null
            ? (baseNames.get(game.baseGameId) ?? null)
            : null,
      };
    });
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
