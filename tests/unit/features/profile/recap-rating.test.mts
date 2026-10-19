import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  averageRatingLabel,
  reviewRatingStep,
  yearRatingAverage,
} from "@/features/profile/recap-rating";

/**
 * "Nota média" on the stats page and on a year's recap: one precision, and
 * one score per game. They said 4/5 and 3,9/5 for the same person, the
 * first averaging the games' ratings rounded to a whole point out of 100,
 * the second adding the year's review scores on top, which a rated review
 * had already written into its game's rating.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

test("an average is written out of five with one decimal, in the reader's locale", () => {
  assert.equal(averageRatingLabel(78, "pt-BR"), "3,9/5");
  assert.equal(averageRatingLabel(80, "pt-BR"), "4,0/5");
  assert.equal(averageRatingLabel(80, "en"), "4.0/5");
  assert.equal(averageRatingLabel(100, "es"), "5,0/5");
  // Halves go up, from the value the API sends (3.85 is 3.8499... as a
  // double, which a formatter would round down).
  assert.equal(averageRatingLabel(77, "pt-BR"), "3,9/5");
});

test("both recaps round the same games the same way", () => {
  // The stats API rounds the average to a whole point before it is sent;
  // the year's page averages in the browser's precision. 76.6 and its
  // rounded 77 must read alike.
  assert.equal(
    averageRatingLabel(76.6, "pt-BR"),
    averageRatingLabel(77, "pt-BR"),
  );
  assert.equal(
    averageRatingLabel(76.4, "pt-BR"),
    averageRatingLabel(76, "pt-BR"),
  );
});

test("the stats page and a year's recap both write their average through it", async () => {
  const stats = await read(
    "src/app/[lang]/(platform)/u/[username]/stats/page.tsx",
  );
  const year = await read(
    "src/app/[lang]/(platform)/u/[username]/year/[year]/page.tsx",
  );
  assert.match(stats, /averageRatingLabel\(totals\.rating_average, lang\)/);
  assert.match(year, /averageRatingLabel\(average, lang\)/);
  for (const source of [stats, year])
    assert.match(
      source,
      /tri\(lang, "Nota média", "Average rating", "Nota media"\)/,
    );
  // A year averages one score per game (below), never its reviews and its
  // library side by side.
  assert.match(year, /const average = yearRatingAverage\(reviews, library\)/);
  assert.doesNotMatch(year, /review\.rating/);
  // The API keeps sending a whole point out of 100: same field, same type.
  const route = await read("src/app/api/v1/profiles/[username]/stats/route.ts");
  assert.match(
    route,
    /round\(avg\(quick_rating\)\) from public\.user_games[\s\S]*?\)::int as rating_average/,
  );
});

test("a year counts one score per game, its own review's where it has one", () => {
  const library = [
    { igdb_id: 1, quick_rating: 60 },
    { igdb_id: 2, quick_rating: 80 },
    { igdb_id: 3, quick_rating: null },
  ];
  // No review: the library's ratings, one per game.
  assert.equal(yearRatingAverage([], library), 70);
  // A game reviewed with a score in the year counts that score once, not
  // beside its library rating (which the review also wrote).
  assert.equal(
    yearRatingAverage(
      [{ igdb_id: 1, rating: 100, created_at: "2025-03-01T10:00:00Z" }],
      library,
    ),
    90,
  );
  // Reviewed twice: the year's latest score, whatever the order sent.
  assert.equal(
    yearRatingAverage(
      [
        { igdb_id: 1, rating: 40, created_at: "2025-09-01T10:00:00Z" },
        { igdb_id: 1, rating: 100, created_at: "2025-03-01T10:00:00Z" },
      ],
      library,
    ),
    60,
  );
  // A review without a score leaves the library's rating, and an earlier
  // scored review in the year still counts.
  assert.equal(
    yearRatingAverage(
      [
        { igdb_id: 2, rating: 40, created_at: "2025-02-01T10:00:00Z" },
        { igdb_id: 2, rating: null, created_at: "2025-08-01T10:00:00Z" },
      ],
      library,
    ),
    50,
  );
  // A game reviewed in the year whose library row moved in another year
  // still counts, with the review's score.
  assert.equal(
    yearRatingAverage(
      [{ igdb_id: 9, rating: 90, created_at: "2025-05-01T10:00:00Z" }],
      library,
    ),
    (60 + 80 + 90) / 3,
  );
  // Nothing scored: no average to show.
  assert.equal(
    yearRatingAverage(
      [{ igdb_id: 3, rating: null, created_at: "2025-05-01T10:00:00Z" }],
      [{ igdb_id: 3, quick_rating: null }],
    ),
    null,
  );
});

test("a year counts a review's score as the game's rating holds it", async () => {
  // The stats page averages `quick_rating`, which `create_review` writes in
  // steps of ten; the year counted the review's raw score. A review of 85
  // beside a rating of 70 read 4,0/5 on one page and 3,9/5 on the other.
  // `create_review` (0116) and the latest `update_review` (0118) write it the
  // same way.
  for (const file of [
    "db/migrations/0116_moderation_and_integrity.sql",
    "db/migrations/0118_moderation_fixes.sql",
  ])
    assert.match(
      await read(file),
      /least\(100, greatest\(10, round\(review_rating \/ 10\.0\)::integer \* 10\)\)/,
      file,
    );
  // Postgres rounds the numeric half away from zero, and clamps to 10..100.
  for (const [score, step] of [
    [85, 90],
    [84, 80],
    [45, 50],
    [100, 100],
    [3, 10],
    [0, 10],
    [5, 10],
  ] as const)
    assert.equal(reviewRatingStep(score), step, `${score}`);
  const library = [
    { igdb_id: 1, quick_rating: 90 },
    { igdb_id: 2, quick_rating: 70 },
  ];
  const year = yearRatingAverage(
    [{ igdb_id: 1, rating: 85, created_at: "2026-03-01T10:00:00Z" }],
    library,
  );
  assert.equal(year, 80);
  // One game, one value on both pages.
  assert.equal(
    averageRatingLabel(year!, "pt-BR"),
    averageRatingLabel(Math.round((90 + 70) / 2), "pt-BR"),
  );
  assert.equal(averageRatingLabel(year!, "pt-BR"), "4,0/5");
});
