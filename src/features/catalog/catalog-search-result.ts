import type { TierlistGame } from "@/features/tierlists/tierlists";
import {
  readGameResultDetails,
  type GameResultDetails,
} from "./game-result-details";

/** Retain catalogue metadata when a result becomes an editable list item. */
export function catalogSearchResults(payload: unknown): TierlistGame[] {
  if (
    !payload ||
    typeof payload !== "object" ||
    !("results" in payload) ||
    !Array.isArray(payload.results)
  ) {
    throw new Error("Invalid catalogue search response");
  }
  return payload.results.flatMap((row: unknown) => {
    if (!row || typeof row !== "object") return [];
    const game = row as Record<string, unknown>;
    if (
      typeof game.id !== "number" ||
      !Number.isSafeInteger(game.id) ||
      game.id <= 0 ||
      typeof game.name !== "string" ||
      !game.name.trim() ||
      typeof game.slug !== "string" ||
      !game.slug.trim() ||
      typeof game.coverUrl !== "string" ||
      !game.coverUrl
    )
      return [];
    return [
      {
        igdbId: game.id,
        name: game.name,
        slug: game.slug,
        coverUrl: game.coverUrl,
        fallbackUrl:
          typeof game.fallbackCoverUrl === "string" && game.fallbackCoverUrl
            ? game.fallbackCoverUrl
            : game.coverUrl,
        releaseTimestamp:
          typeof game.releaseTimestamp === "number" &&
          Number.isFinite(game.releaseTimestamp)
            ? game.releaseTimestamp
            : null,
      },
    ];
  });
}

/**
 * What tells each result apart (year, platforms, type, the game it is a
 * version of, developer), by igdb id, beside the items above rather than in
 * them, so a game added to a list or a tier carries nothing the save does not
 * send.
 */
export function catalogSearchDetails(
  payload: unknown,
): Map<number, GameResultDetails> {
  const rows =
    payload && typeof payload === "object" && "results" in payload
      ? payload.results
      : null;
  if (!Array.isArray(rows)) return new Map();
  return new Map(
    rows.flatMap((row: unknown) =>
      row &&
      typeof row === "object" &&
      typeof (row as { id?: unknown }).id === "number"
        ? [
            [
              (row as { id: number }).id,
              readGameResultDetails(row as Record<string, unknown>),
            ] as const,
          ]
        : [],
    ),
  );
}
