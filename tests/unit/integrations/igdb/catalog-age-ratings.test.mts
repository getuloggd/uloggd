import assert from "node:assert/strict";
import test from "node:test";
import { resolveAgeRating } from "@/features/age/age-ratings";
import { policyDocument } from "@/integrations/catalog-postgres/catalog-repository";
import { ageRatingsOf } from "@/integrations/igdb/catalog-age-ratings";

/**
 * What the game page makes of a stored document's `age_ratings`. Field
 * policy 5 added each board's content descriptors and synopsis for the
 * ratings dialog; documents stored before it carry neither and are the
 * catalogue's majority until IGDB's answer for each game is fetched again.
 */

test("a policy 5 rating carries its descriptors and synopsis", () => {
  const [rating] = ageRatingsOf([
    {
      organization: { name: "ESRB" },
      rating_category: { rating: "T" },
      rating_content_descriptions: [
        { description: " Blood " },
        { description: "Violence" },
        { description: "blood" },
        { description: "" },
        { description: 7 },
        null,
        3,
      ],
      synopsis: "  Players fight soldiers with swords.\n",
    },
  ]);
  assert.deepEqual(rating, {
    ...resolveAgeRating("ESRB", "T"),
    // Trimmed, empty and repeated ones dropped, the first spelling kept,
    // in IGDB's order.
    descriptors: ["Blood", "Violence"],
    synopsis: "Players fight soldiers with swords.",
  });
});

test("a document from before policy 5 reads as no descriptors and no synopsis", () => {
  const ratings = ageRatingsOf([
    { organization: { name: "CLASS_IND" }, rating_category: { rating: "14" } },
    {
      organization: { name: "PEGI" },
      rating_category: { rating: "12" },
      synopsis: "   ",
      rating_content_descriptions: "not a list",
    },
  ]);
  assert.deepEqual(ratings, [
    { ...resolveAgeRating("CLASS_IND", "14"), descriptors: [], synopsis: null },
    { ...resolveAgeRating("PEGI", "12"), descriptors: [], synopsis: null },
  ]);
  assert.equal(ratings[0].minimumAge, 14);
  assert.equal(ratings[0].region, "BR");
});

test("the repository stores a rating's descriptors and synopsis as IGDB sent them", () => {
  const ageRatings = [
    {
      organization: { name: "PEGI" },
      rating_category: { rating: "16" },
      rating_content_descriptions: [{ description: "Violence" }],
      synopsis: "Realistic violence against human characters.",
    },
  ];
  const stored = policyDocument({
    id: 1,
    name: "Game",
    slug: "game",
    age_ratings: ageRatings,
  });
  assert.deepEqual(stored.age_ratings, ageRatings);
  assert.deepEqual(
    ageRatingsOf(stored.age_ratings).map(({ descriptors, synopsis }) => ({
      descriptors,
      synopsis,
    })),
    [
      {
        descriptors: ["Violence"],
        synopsis: "Realistic violence against human characters.",
      },
    ],
  );
});

test("unknown boards and broken entries are left out, the rest keep IGDB's order", () => {
  const ratings = ageRatingsOf([
    { organization: { name: "Nobody" }, rating_category: { rating: "18" } },
    { organization: { name: "PEGI" } },
    { rating_category: { rating: "M" } },
    { organization: 1, rating_category: { rating: "M" } },
    null,
    "PEGI 18",
    { organization: { name: "PEGI" }, rating_category: { rating: "18" } },
    // A rating off the board's scale is still shown, without a badge.
    { organization: { name: "ESRB" }, rating_category: { rating: "RP" } },
  ]);
  assert.deepEqual(
    ratings.map((rating) => [rating.region, rating.rating, rating.imageUrl]),
    [
      ["EU", "18", "/age-ratings/pegi/pegi_18.png"],
      ["US/CA", "RP", "/age-ratings/esrb/esrb_rp.png"],
    ],
  );
  assert.deepEqual(ageRatingsOf(undefined), []);
  assert.deepEqual(ageRatingsOf({ organization: "PEGI" }), []);
});
