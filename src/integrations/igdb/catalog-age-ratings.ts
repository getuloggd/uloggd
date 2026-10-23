import { resolveAgeRating } from "@/features/age/age-ratings";

/**
 * A game's age ratings as its page shows them, from a stored catalogue
 * document of any field policy or a fresh IGDB answer.
 *
 * Pure: no IGDB transport, no database, no environment. Field policy 5 added
 * what each board says about the game beyond the rating itself: its content
 * descriptors (`rating_content_descriptions.description`) and its synopsis, a
 * free text explaining the rating that only some boards write. Both are
 * IGDB's text as the board wrote it, in the board's language, never
 * translated. A document stored under an older policy has neither and reads
 * as no descriptors and no synopsis, not as an error: stored payloads gain
 * them only when IGDB's answer for that game is fetched again
 * (`docs/architecture/catalog-and-community.md`, "Field policy").
 */
export type GameAgeRating = {
  /** The board's full name, such as "Pan European Game Information". */
  organization: string;
  /** Where the board rates, such as "EU", "BR" or "US/CA". */
  region: string;
  /** The rating as IGDB names it, such as "L", "E10" or "MA 15+". */
  rating: string;
  minimumAge: number | null;
  /** The local badge, or null when the rating is not on the board's scale. */
  imageUrl: string | null;
  /** Deduplicated, in IGDB's order; empty when IGDB has none or the document predates policy 5. */
  descriptors: string[];
  /** Null when IGDB has none or the document predates policy 5. */
  synopsis: string | null;
};

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

function descriptorsOf(value: unknown) {
  const seen = new Set<string>();
  const descriptors: string[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const description = text(record(item)?.description);
    // IGDB has a few descriptors twice in different case, from when the
    // older content descriptions were carried over.
    const key = description?.toLocaleLowerCase();
    if (!description || !key || seen.has(key)) continue;
    seen.add(key);
    descriptors.push(description);
  }
  return descriptors;
}

/** A document's `age_ratings`, the boards uloggd knows only, in IGDB's order. */
export function ageRatingsOf(value: unknown): GameAgeRating[] {
  const ratings: GameAgeRating[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const entry = record(item);
    const organization = text(record(entry?.organization)?.name);
    const rating = text(record(entry?.rating_category)?.rating);
    if (!entry || !organization || !rating) continue;
    const resolved = resolveAgeRating(organization, rating);
    if (!resolved) continue;
    ratings.push({
      ...resolved,
      descriptors: descriptorsOf(entry.rating_content_descriptions),
      synopsis: text(entry.synopsis),
    });
  }
  return ratings;
}
