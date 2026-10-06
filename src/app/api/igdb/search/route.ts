import type { NextRequest } from "next/server";
import { resolveGameCover } from "@/features/games/game-cover";
import { getGamesByIds, searchGames } from "@/integrations/igdb/igdb";
import { getAuthUser } from "@/server/auth/session";
import {
  searchCatalogPeople,
  readSavedCatalogCovers,
} from "@/features/catalog/server/catalog-personalization";
import { spawndAvailability } from "@/integrations/spawnd/spawnd";
import { platformAbbreviations } from "@/features/catalog/server/local-catalog-readers";
import { shortPlatform } from "@/features/games/game-company";

/**
 * The platform a result line names: the one from the oldest console
 * generation, usually where the game first came out (NES for Mega Man, not
 * the 3DS re-release IGDB happens to list first), as IGDB abbreviates it, or
 * its name without the parenthetical.
 */
function firstPlatform(
  names: string[],
  known: Map<string, { short: string | null; generation: number | null }>,
) {
  if (!names.length) return null;
  const oldest = names
    .map((name, index) => ({ name, index, info: known.get(name) }))
    .toSorted(
      (a, b) =>
        (a.info?.generation ?? 99) - (b.info?.generation ?? 99) ||
        a.index - b.index,
    )[0];
  return oldest.info?.short ?? shortPlatform(oldest.name) ?? null;
}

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
    // One registry read for the whole list. steamAppId is the second key: a
    // third of spawnd's catalogue has no IGDB id.
    const [playable, abbreviations] = await Promise.all([
      spawndAvailability(results),
      platformAbbreviations(),
    ]);
    const personalizedResults = results.map((game) => ({
      ...game,
      coverUrl: resolveGameCover(game.coverUrl, covers.get(game.id)),
      fallbackCoverUrl: game.coverUrl,
      spawndAvailable: playable.has(game.id),
      platformLabel: firstPlatform(game.platforms, abbreviations),
      platformMore: Math.max(0, game.platforms.length - 1),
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
