import type { SocialEntry } from "@/features/activity/types";
import { reviewExcerpt } from "@/features/reviews/review-excerpt";

/**
 * How many of the newest reviews the home's feed shows ("Avaliações
 * recentes", `CommunityFeed`), which the featured ones leave to it.
 */
export const HOME_RECENT_REVIEWS = 4;

/**
 * How many reviews the home asks for to feature, how many of the newest it
 * leaves to the feed and how many it shows: one row of the highlights'
 * three cards, chosen from the eight before the newest four.
 */
export const FEATURED_REVIEWS = {
  ask: 12,
  skip: HOME_RECENT_REVIEWS,
  show: 3,
} as const;

/** The read the home's featured reviews come from, newest first. */
export const FEATURED_REVIEWS_PATH = `/activity?kinds=review&spoilers=hide&limit=${FEATURED_REVIEWS.ask}`;

/**
 * The reviews the home's highlights feature, out of the newest ones (an
 * `/activity` answer, newest first).
 *
 * The newest four are left out: they are the feed's "Avaliações recentes"
 * further down, which shows the four newest reviews (`CommunityFeed`), so no
 * review is on the page twice. A review that is a spoiler is never asked
 * for (`spoilers=hide`) and never kept, so a card never covers its whole
 * body. Of the rest,
 * the ones with words first (a card's note is the point of the row, and a
 * rating alone says little there), then the most liked and replied to, then
 * the newest; one per author while there are authors enough, so the row is
 * the community's and not one person's evening.
 */
export function pickFeaturedReviews(
  entries: readonly SocialEntry[],
  { skip = FEATURED_REVIEWS.skip, show = FEATURED_REVIEWS.show } = {},
): SocialEntry[] {
  const candidates = entries
    // Asked for without them (`spoilers=hide`), and left out here too, as
    // the gallery leaves its own out, whatever an answer holds.
    .filter((entry) => entry.kind === "review" && !entry.spoilers)
    .slice(skip)
    .map((entry, order) => ({
      entry,
      order,
      written:
        Boolean(entry.title?.trim()) || reviewExcerpt(entry.content).length > 0,
      received: (entry.likes ?? 0) + (entry.comments ?? 0),
    }))
    .sort(
      (a, b) =>
        Number(b.written) - Number(a.written) ||
        b.received - a.received ||
        a.order - b.order,
    );
  const picked: typeof candidates = [];
  const authors = new Set<string>();
  for (const candidate of candidates) {
    if (picked.length === show) break;
    if (authors.has(candidate.entry.profileId)) continue;
    authors.add(candidate.entry.profileId);
    picked.push(candidate);
  }
  for (const candidate of candidates) {
    if (picked.length === show) break;
    if (!picked.includes(candidate)) picked.push(candidate);
  }
  // In the order they were ranked: the second pass only fills what the
  // first could not.
  return picked
    .sort((a, b) => candidates.indexOf(a) - candidates.indexOf(b))
    .map((candidate) => candidate.entry);
}
