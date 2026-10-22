import { primaryGameCompany } from "@/features/games/game-company";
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
  /**
   * The company a card credits under the game's name, with the slug of its
   * page (`/company/{slug}`): the first developer, else the first publisher.
   * Null when the catalogue names nobody, or has no slug for the one it
   * credits. Added on 2026-10-22; an older replica answers without it.
   */
  primary_company: { name: string; slug: string } | null;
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
    primary_company: primaryCompany(game),
  };
}

/**
 * The credit `primaryGameCompany` names, paired with that same company's
 * slug. `Game.primaryCompany` is close but not the same rule: it skips a
 * developer without a slug and falls back to any credited company, so it can
 * name a studio the card does not print. Pairing by name means the answer
 * never credits one company and links to another; when the credited one has
 * no slug, there is no link to give, and the field is null.
 */
function primaryCompany(game: Game): PublicGame["primary_company"] {
  const name = primaryGameCompany(game);
  if (!name) return null;
  const slug = game.companies.find(
    (company) => company.name === name && company.slug,
  )?.slug;
  return slug ? { name, slug } : null;
}

export type Page = {
  number: number;
  size: number;
  total_items: number;
  total_pages: number;
  has_more: boolean;
};
