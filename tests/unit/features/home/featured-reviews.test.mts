import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  FEATURED_REVIEWS,
  FEATURED_REVIEWS_PATH,
  HOME_RECENT_REVIEWS,
  pickFeaturedReviews,
} from "@/features/home/featured-reviews.ts";
import type { SocialEntry } from "@/features/activity/types.ts";

/**
 * The home's featured reviews, picked from the newest ones. What has to hold
 * is that none of them is one of the four the feed's "Avaliações recentes"
 * shows further down the same page, that a card with words beats a bare
 * rating, and that the row is not one person's.
 */

let made = 0;
function review(extra: Partial<SocialEntry> = {}): SocialEntry {
  made += 1;
  return {
    id: `r${made}`,
    publicId: `R${made}`,
    kind: "review",
    profileId: `p${made}`,
    profile: {
      username: `pessoa${made}`,
      display_name: null,
      avatar_url: null,
      verified: false,
    },
    igdbId: 900_000 + made,
    gameSlug: `e2e-game-${made}`,
    game: null,
    rating: 80,
    ratingMode: "score_100",
    content: "Um texto sobre o jogo.",
    spoilers: false,
    visibility: "PUBLIC",
    createdAt: new Date(Date.UTC(2026, 9, 20) - made * 60_000).toISOString(),
    likes: 0,
    comments: 0,
    ...extra,
  } as SocialEntry;
}

const ids = (entries: SocialEntry[]) => entries.map((entry) => entry.id);

test("it asks for the newest reviews that are not spoilers, a row's worth past the feed's four", async () => {
  assert.equal(
    FEATURED_REVIEWS_PATH,
    "/activity?kinds=review&spoilers=hide&limit=12",
  );
  assert.deepEqual(FEATURED_REVIEWS, { ask: 12, skip: 4, show: 3 });
  // The four left out are the feed's own count, read from one place.
  assert.equal(HOME_RECENT_REVIEWS, FEATURED_REVIEWS.skip);
  const feed = await readFile(
    "src/features/home/components/community-feed.tsx",
    "utf8",
  );
  assert.match(
    feed,
    /\.filter\(\(entry\) => entry\.kind === "review"\)\s*\.slice\(0, HOME_RECENT_REVIEWS\)/,
  );
});

test("the four newest are the feed's and are never featured", () => {
  const newest = Array.from({ length: 4 }, () => review({ likes: 50 }));
  const rest = Array.from({ length: 5 }, () => review());
  const picked = pickFeaturedReviews([...newest, ...rest]);
  assert.deepEqual(ids(picked), ids(rest.slice(0, 3)));
  // Four or fewer: nothing to feature, so the section is not drawn.
  assert.deepEqual(pickFeaturedReviews(newest), []);
  // Five: one card.
  assert.equal(pickFeaturedReviews([...newest, rest[0]]).length, 1);
});

test("words first, then how it was received, then the newest", () => {
  const skipped = Array.from({ length: 4 }, () => review());
  const bare = review({ content: "", likes: 9 });
  const picture = review({
    content: "![](https://media.test/a.png)",
    likes: 8,
  });
  const quiet = review();
  const liked = review({ likes: 2 });
  const replied = review({ comments: 1, likes: 2 });
  const titled = review({ content: "", title: "Uma obra-prima" });
  const picked = pickFeaturedReviews([
    ...skipped,
    bare,
    picture,
    quiet,
    liked,
    replied,
    titled,
  ]);
  assert.deepEqual(ids(picked), ids([replied, liked, quiet]));
  // A bare rating still fills a row that has nothing better.
  assert.deepEqual(
    ids(pickFeaturedReviews([...skipped, bare, quiet])),
    ids([quiet, bare]),
  );
  // Another kind is not a review, and is not one of the four left out.
  const shot = { ...review(), kind: "screenshot" } as SocialEntry;
  assert.deepEqual(
    ids(pickFeaturedReviews([...skipped, shot, quiet])),
    ids([quiet]),
  );
  // A review marked as a spoiler is never featured, even when an answer
  // brings one (the read asks for none), however it was received.
  const spoiler = review({ spoilers: true, likes: 99 });
  assert.deepEqual(
    ids(pickFeaturedReviews([...skipped, spoiler, quiet])),
    ids([quiet]),
  );
});

test("one card per author while there are authors enough", () => {
  const skipped = Array.from({ length: 4 }, () => review());
  const prolific = Array.from({ length: 3 }, (_, index) =>
    review({ profileId: "busy", likes: 10 - index }),
  );
  const other = review({ likes: 1 });
  const third = review();
  const picked = pickFeaturedReviews([...skipped, ...prolific, other, third]);
  assert.deepEqual(ids(picked), ids([prolific[0], other, third]));
  // With nobody else, the same person fills the row.
  assert.deepEqual(
    ids(pickFeaturedReviews([...skipped, ...prolific, other])),
    ids([prolific[0], prolific[1], other]),
  );
});
