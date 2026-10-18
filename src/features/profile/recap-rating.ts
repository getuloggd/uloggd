import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * "Nota média" on the two recaps, the stats page (all time) and a year's,
 * which said 4/5 and 3,9/5 for the same person, in two precisions, each
 * counting its games its own way.
 *
 * The stats page averages the library's ratings, `user_games.quick_rating`
 * (0 to 100, one per game), over all time. A year averages one score per
 * game too (`yearRatingAverage`). The API sends the stats average rounded
 * to a whole point (`rating_average`, an integer, kept so for the apps that
 * read it), and the year's average is rounded the same way before it is
 * written, so the same scores always read the same.
 *
 * One precision: out of five, as the library's stars are given, with one
 * decimal always (3,9/5 and 4,0/5), in the reader's locale. Counted in
 * tenths of a star rather than formatted from the division, whose binary
 * value (3.85 is 3.8499...) would round some halves down.
 */
export function averageRatingLabel(average: number, lang: UiLang) {
  const tenths = Math.round(Math.round(average) / 2);
  return `${(tenths / 10).toLocaleString(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}/5`;
}

/**
 * A year's average rating: one score per game (`igdb_id`), the year's own
 * where it has one. A game reviewed with a score in the year counts that
 * review's score, its latest if it was reviewed more than once; any other
 * game the year moved counts its library rating. Adding both, as the recap
 * first did, counted a reviewed game twice (a rated review writes the
 * game's rating too, `create_review`); counting the library alone dropped a
 * game reviewed in the year whose row was last touched in another, and
 * gave the year today's rating rather than its own. Null when no game has
 * a score.
 */
export function yearRatingAverage(
  reviews: readonly {
    igdb_id: number;
    rating: number | null;
    created_at: string;
  }[],
  library: readonly { igdb_id: number; quick_rating: number | null }[],
): number | null {
  const scores = new Map<number, number>();
  const reviewedAt = new Map<number, number>();
  for (const review of reviews) {
    if (typeof review.rating !== "number") continue;
    const at = Date.parse(review.created_at);
    const latest = reviewedAt.get(review.igdb_id);
    if (latest !== undefined && latest > at) continue;
    reviewedAt.set(review.igdb_id, at);
    scores.set(review.igdb_id, review.rating);
  }
  for (const row of library)
    if (typeof row.quick_rating === "number" && !scores.has(row.igdb_id))
      scores.set(row.igdb_id, row.quick_rating);
  if (scores.size === 0) return null;
  let sum = 0;
  for (const score of scores.values()) sum += score;
  return sum / scores.size;
}
