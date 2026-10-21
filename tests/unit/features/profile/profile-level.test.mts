import assert from "node:assert/strict";
import test from "node:test";
import {
  exactXp,
  levelProgress,
  profileXpChange,
  profileXpTenths,
  xpToNextLevel,
  type ProfileLevel,
} from "@/features/profile/profile-level.ts";

/**
 * The arithmetic behind the ring.
 *
 * The database owns the curve, the rates and the breakdown, and is tested
 * against all three. What lives here is the translation from a standing into a
 * fraction of a circle, where the failures are a ring that overflows its own
 * track or one that never moves.
 */

test("progress runs from empty to full across a level", () => {
  const level = { level_floor: 50, next_level_at: 150 };
  assert.equal(levelProgress({ ...level, xp: 50 }), 0);
  assert.equal(levelProgress({ ...level, xp: 100 }), 0.5);
  assert.equal(levelProgress({ ...level, xp: 150 }), 1);
});

test("progress is clamped to the ring", () => {
  // The standing is read at one instant and the level is derived from the same
  // row, so these should not happen; a ring drawn past its own circumference
  // wraps and reads as almost empty, which is the worst possible failure for
  // someone who just levelled up.
  const level = { level_floor: 50, next_level_at: 150 };
  assert.equal(levelProgress({ ...level, xp: 400 }), 1);
  assert.equal(levelProgress({ ...level, xp: 10 }), 0);
});

test("a level with no width does not divide by zero", () => {
  const flat = { xp: 0, level_floor: 0, next_level_at: 0 };
  assert.equal(levelProgress(flat), 0);
  assert.ok(Number.isFinite(levelProgress(flat)));
});

test("the remaining XP never goes negative", () => {
  assert.equal(xpToNextLevel({ xp: 118, next_level_at: 150 }), 32);
  assert.equal(xpToNextLevel({ xp: 150, next_level_at: 150 }), 0);
  assert.equal(xpToNextLevel({ xp: 200, next_level_at: 150 }), 0);
});

function standing(
  level: number,
  reviewTenths: number,
  commentTenths: number,
): ProfileLevel {
  return {
    level,
    xp: Math.floor((reviewTenths + commentTenths) / 10),
    level_floor: level === 1 ? 0 : 4,
    next_level_at: level === 1 ? 4 : 12,
    sources: [
      {
        activity: "REVIEW",
        count: 1,
        scored: 1,
        tenths: 6,
        earned_tenths: reviewTenths,
      },
      {
        activity: "COMMENT",
        count: 1,
        scored: 1,
        tenths: 2,
        earned_tenths: commentTenths,
      },
    ],
  };
}

test("XP feedback keeps fractional gains the public total floors", () => {
  const before = standing(1, 6, 0);
  const after = standing(1, 6, 2);
  assert.equal(before.xp, after.xp);
  assert.equal(profileXpTenths(after), 8);
  assert.deepEqual(profileXpChange(before, after), {
    deltaTenths: 2,
    activities: ["COMMENT"],
    levelsGained: 0,
  });
});

test("XP feedback detects a level crossed by confirmed source totals", () => {
  const before = standing(1, 36, 2);
  const after = standing(2, 42, 2);
  assert.deepEqual(profileXpChange(before, after), {
    deltaTenths: 6,
    activities: ["REVIEW"],
    levelsGained: 1,
  });
});

test("the exact total is the sum of the lines, at the floored total's level", () => {
  // 4.1 XP of lines: the database publishes 4, the dialog prints 4.1, and
  // both are level 2, whose threshold is a whole 4.
  const mixed = standing(2, 36, 5);
  mixed.xp = 4;
  assert.equal(exactXp(mixed), 4.1);
  assert.equal(Math.floor(exactXp(mixed)), mixed.xp);

  // Whole lines print whole.
  assert.equal(exactXp(standing(1, 6, 4)), 1);
});

test("the exact total falls back to the published one when the lines disagree", () => {
  // No lines at all, as a standing read without them would arrive.
  assert.equal(
    exactXp({ xp: 150, sources: [] }),
    150,
    "an empty breakdown does not print zero over a level-4 ring",
  );
  // Lines that floor to something else are not believed either.
  const stale = standing(2, 36, 5);
  stale.xp = 9;
  assert.equal(exactXp(stale), 9);
});
