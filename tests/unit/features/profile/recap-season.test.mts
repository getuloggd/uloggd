import assert from "node:assert/strict";
import test from "node:test";
import { recapSeason } from "@/features/profile/recap-season.ts";
import { yearFigures } from "@/features/profile/recap-figures.ts";

test("the recap is invited to through December and January, by São Paulo's calendar", () => {
  assert.deepEqual(recapSeason(new Date("2026-12-08T12:00:00Z")), {
    year: 2026,
    ongoing: true,
  });
  assert.deepEqual(recapSeason(new Date("2027-01-20T12:00:00Z")), {
    year: 2026,
    ongoing: false,
  });
  // 1h UTC on 1 December is still 30 November in São Paulo.
  assert.equal(recapSeason(new Date("2026-12-01T01:00:00Z")), null);
  // 1h UTC on 1 January is still New Year's Eve there: the year is ongoing.
  assert.deepEqual(recapSeason(new Date("2027-01-01T01:00:00Z")), {
    year: 2026,
    ongoing: true,
  });
  assert.equal(recapSeason(new Date("2027-02-01T12:00:00Z")), null);
  assert.equal(recapSeason(new Date("2026-07-15T12:00:00Z")), null);
});

test("a year's figures count a game played from sessions or the library, once", () => {
  const figures = yearFigures(
    {
      sessions: [
        {
          igdb_id: 1,
          played_on: "2026-03-01",
          minutes: 90,
          marks_finish: false,
        },
        {
          igdb_id: 1,
          played_on: "2026-03-02",
          minutes: 30,
          marks_finish: true,
        },
        {
          igdb_id: 2,
          played_on: "2026-04-01",
          minutes: null,
          marks_finish: false,
        },
      ],
      library: [
        // Played in the library alone, finished in the year.
        {
          igdb_id: 3,
          status: "PLAYED",
          quick_rating: null,
          liked: false,
          started_at: null,
          completed_at: "2026-05-01",
          added: false,
          played: true,
        },
        // Wishlisted in the year: not played, and its old finish is not this year's.
        {
          igdb_id: 4,
          status: "WISHLIST",
          quick_rating: null,
          liked: false,
          started_at: null,
          completed_at: "2024-01-01",
          added: true,
          played: false,
        },
      ],
    },
    2026,
  );
  assert.deepEqual(figures.playedIds.sort(), [1, 2, 3]);
  assert.deepEqual([...figures.finishedIds].sort(), [1, 3]);
  assert.equal(figures.totalMinutes, 120);
});
