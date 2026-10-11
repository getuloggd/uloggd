import type { Game } from "@/integrations/igdb/igdb";

export type PublicGame = {
  id: number;
  slug: string;
  name: string;
  summary: string;
  cover_url: string;
  hero_url: string | null;
  release_year: number | null;
  /**
   * What the entry is, as IGDB's `game_type` id: 0 a main game, 1 a DLC, 2 an
   * expansion, 8 a remake, 10 an expanded edition, and so on; the same ids the
   * `types` filter takes. Null when the catalogue does not say.
   */
  type: number | null;
  /**
   * uloggd's community rating (0 to 100) and how many rated, when the
   * response carries community data; otherwise null and 0. Never IGDB's.
   */
  rating: number | null;
  rating_count: number;
  genres: string[];
  platforms: string[];
  developers: string[];
  publishers: string[];
};

export function publicGame(
  game: Game,
  community?: { rating: number; count: number },
): PublicGame {
  return {
    id: game.id,
    slug: game.slug,
    name: game.name,
    summary: game.summary,
    cover_url: game.coverUrl,
    hero_url: game.heroUrl,
    release_year: game.releaseYear,
    type: game.type ?? null,
    rating: community?.rating ?? null,
    rating_count: community?.count ?? 0,
    genres: game.genres,
    platforms: game.platforms,
    developers: game.developers,
    publishers: game.publishers,
  };
}

export type Page = {
  number: number;
  size: number;
  total_items: number;
  total_pages: number;
  has_more: boolean;
};
