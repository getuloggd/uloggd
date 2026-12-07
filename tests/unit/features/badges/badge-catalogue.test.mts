import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BADGES,
  BADGE_PICTURES,
  findBadge,
} from "@/features/badges/badge-catalogue.ts";
import {
  badgeEntries,
  earnedText,
  holdersText,
  progressText,
} from "@/features/badges/badge-view.ts";
import { BadgeArt } from "@/features/badges/components/badge-art.tsx";
import type { ProfileBadgesAnswer } from "@/features/badges/badge-types.ts";
import {
  blockRequests,
  shapeBlockData,
  type ProfileBundle,
} from "@/features/profile/layout/block-data.ts";
import { createBlock } from "@/features/profile/layout/layout-blocks.ts";

/**
 * The badge catalogue as the interface knows it, held to the one the
 * database awards (migration 0147 and the migrations that added families
 * after it, such as 0158's Missões badges and 0162's ladders), and the
 * helpers every badge drawing shares.
 */

const BADGE_MIGRATIONS = [
  "0147_badges.sql",
  "0158_mission_challenges.sql",
  "0162_more_badges.sql",
  "0166_more_badges_and_secrets.sql",
];

async function migrationCatalogue() {
  const rows = new Map<
    string,
    { slug: string; family: string; threshold: number; position: number }
  >();
  for (const file of BADGE_MIGRATIONS) {
    const sql = await readFile(
      path.join(process.cwd(), "db/migrations", file),
      "utf8",
    );
    const seeds = sql.match(/INSERT INTO public\.badges[^;]*;/g) ?? [];
    assert.ok(seeds.length > 0, `${file} seeds badges`);
    for (const seed of seeds)
      for (const match of seed.matchAll(
        /\('([a-z0-9-]+)', '([a-z_]+)', (\d+), (\d+)\)/g,
      ))
        rows.set(match[1], {
          slug: match[1],
          family: match[2],
          threshold: Number(match[3]),
          position: Number(match[4]),
        });
  }
  return [...rows.values()];
}

test("the build's catalogue is the database's, slug for slug and in order", async () => {
  const rows = await migrationCatalogue();
  assert.ok(rows.length >= 20, "the migration's catalogue was read");
  assert.deepEqual(
    BADGES.map((badge) => [badge.slug, badge.family, badge.threshold]),
    rows
      .sort((a, b) => a.position - b.position)
      .map((row) => [row.slug, row.family, row.threshold]),
  );
});

test("every badge is named and explained in three languages, without an em dash", () => {
  const slugs = new Set<string>();
  for (const badge of BADGES) {
    assert.ok(!slugs.has(badge.slug), `duplicate ${badge.slug}`);
    slugs.add(badge.slug);
    for (const text of [...badge.name, ...badge.rule]) {
      assert.ok(text.trim().length > 0, badge.slug);
      assert.ok(!text.includes("\u2014"), `${badge.slug}: ${text}`);
    }
    assert.ok(BADGE_PICTURES.includes(badge.picture), badge.slug);
    if (badge.picture === "number") assert.ok(badge.label, badge.slug);
  }
});

test("no two badges share their art, and a ladder climbs", () => {
  const looks = new Map<string, string>();
  for (const badge of BADGES) {
    const look = [badge.frame, badge.tone, badge.picture, badge.label].join(
      "/",
    );
    assert.equal(looks.get(look), undefined, `${badge.slug} draws as ${look}`);
    looks.set(look, badge.slug);
  }
  const families = new Map<string, typeof BADGES>();
  for (const badge of BADGES)
    families.set(badge.family, [...(families.get(badge.family) ?? []), badge]);
  for (const [family, rungs] of families) {
    if (rungs.length < 2 || family === "tenure") continue;
    // Every rung of a ladder wears its number, and the art never steps down.
    for (const [index, rung] of rungs.entries()) {
      assert.ok(rung.banner, rung.slug);
      assert.ok(rung.tier, rung.slug);
      if (index > 0) {
        assert.ok(rung.threshold > rungs[index - 1].threshold, rung.slug);
        assert.ok(rung.tier! >= rungs[index - 1].tier!, rung.slug);
      }
    }
    assert.equal(new Set(rungs.map((rung) => rung.frame)).size, 1, family);
    assert.equal(new Set(rungs.map((rung) => rung.tone)).size, 1, family);
  }
  assert.equal(findBadge("hours-2500")?.banner, "2500h");
  assert.equal(findBadge("hours-2500")?.threshold, 150000);
  assert.deepEqual(findBadge("followers-1000")?.rule, [
    "Ganhou 1.000+ seguidores",
    "Gained 1,000+ followers",
    "Consiguió 1.000+ seguidores",
  ]);
});

test("the art draws every badge at the smallest and largest size, locked and not", () => {
  for (const badge of BADGES)
    for (const size of [32, 128])
      for (const locked of [false, true]) {
        const html = renderToStaticMarkup(
          h(BadgeArt, { badge, size, locked, label: badge.name[1] }),
        );
        assert.match(html, /<svg[^>]*viewBox="0 0 100 100"/, badge.slug);
        assert.match(html, new RegExp(`width="${size}"`), badge.slug);
        // Ids would collide when a page draws the same badge twice.
        assert.doesNotMatch(html, /\sid="/, badge.slug);
        assert.equal(html.includes("grayscale"), locked, badge.slug);
      }
});

const answer: ProfileBadgesAnswer = {
  earned: [
    {
      slug: "followers-3",
      earned_at: "2026-01-05T15:00:00.000Z",
      hidden: false,
    },
    {
      slug: "from-a-newer-build",
      earned_at: "2026-01-04T15:00:00.000Z",
      hidden: false,
    },
    { slug: "reviews-25", earned_at: "2026-01-03T15:00:00.000Z", hidden: true },
  ],
  holders: { "followers-3": 17, "hours-100": 1 },
  progress: [
    { slug: "hours-100", current: 2730, target: 6000 },
    { slug: "member-1", current: 120, target: 365 },
    { slug: "likes-received-10", current: 7, target: 10 },
  ],
};

test("an answer splits into earned and not yet, leaving out what the build does not know", () => {
  const { earned, locked } = badgeEntries(answer, "2026-07-01T12:00:00Z");
  assert.deepEqual(
    earned.map((entry) => [entry.badge.slug, entry.hidden, entry.holders]),
    [
      ["followers-3", false, 17],
      ["reviews-25", true, 0],
    ],
  );
  assert.equal(locked.length, BADGES.length - 2);
  const hours = locked.find((entry) => entry.badge.slug === "hours-100");
  // Minutes are shown as whole hours.
  assert.deepEqual(hours?.progress, { current: 45, target: 100 });
  assert.equal(progressText(hours!, "pt-BR"), "45/100 h");
  const year = locked.find((entry) => entry.badge.slug === "member-1");
  assert.equal(progressText(year!, "en"), "120/365 days");
  // A one-off has no bar.
  const bingo = locked.find((entry) => entry.badge.slug === "bingo-1");
  assert.equal(bingo?.progress, null);
  // Joined before 2027, so the early-member badge is not closed to them.
  const early = locked.find((entry) => entry.badge.slug === "early-member");
  assert.equal(early?.closed, false);
  assert.equal(
    badgeEntries(answer, "2027-02-01T12:00:00Z").locked.find(
      (entry) => entry.badge.slug === "early-member",
    )?.closed,
    true,
  );
  // Anybody but the owner gets no progress, so nothing "not yet".
  assert.deepEqual(badgeEntries({ ...answer, progress: null }).locked, []);
});

test("a secret badge is a mystery until it is earned", () => {
  const secrets = BADGES.filter((badge) => badge.secret);
  assert.ok(secrets.length >= 10, "the secret badges are in the catalogue");
  for (const badge of secrets) {
    assert.equal(badge.unit, "once", badge.slug);
    for (const line of badge.secret!) assert.doesNotMatch(line, /\u2014/);
  }
  const { earned, locked } = badgeEntries(
    {
      earned: [
        {
          slug: "secret-lost",
          earned_at: "2026-12-07T15:00:00.000Z",
          hidden: false,
        },
      ],
      holders: {},
      progress: [],
    },
    "2026-07-01T12:00:00Z",
  );
  // Earned, it says what it was for.
  assert.equal(earned[0].badge.name[0], "Perdido");
  assert.equal(earned[0].badge.picture, "map");
  // Not yet, only the hint shows.
  const konami = locked.find((entry) => entry.badge.slug === "secret-konami");
  assert.equal(konami?.badge.name[1], "Secret achievement");
  assert.equal(konami?.badge.picture, "mystery");
  assert.equal(konami?.badge.rule[1], "Up, up... you know the rest.");
  assert.equal(konami?.progress, null);
});

test("dates and counts read naturally in each language", () => {
  assert.equal(
    earnedText("2026-01-05T15:00:00.000Z", "pt-BR"),
    "Conquistada em 5 de jan. de 2026",
  );
  assert.match(
    earnedText("2026-01-05T15:00:00.000Z", "en"),
    /^Earned on Jan 5, 2026$/,
  );
  assert.match(
    earnedText("2026-01-05T15:00:00.000Z", "es"),
    /^Conseguida el 5 ene/,
  );
  assert.equal(holdersText(1, "pt-BR"), "1 membro tem esta insígnia");
  assert.equal(holdersText(1204, "pt-BR"), "1.204 membros têm esta insígnia");
  assert.equal(holdersText(0, "en"), "Nobody has this badge yet");
});

test("the badge block reads the badges route and shows only what is not hidden", () => {
  const block = createBlock("badges", "badges");
  const bundle = { profile: { id: "p", username: "ana" } } as ProfileBundle;
  const requests = blockRequests(block, bundle);
  assert.deepEqual(requests, {
    badges: { path: "/profiles/ana/badges", base: "v1", optional: true },
  });
  const data = shapeBlockData(block, { badges: { data: answer } }, bundle);
  assert.deepEqual(
    data?.badges.map((entry) => entry.badge.slug),
    ["followers-3"],
  );
  assert.equal(data?.total, 1);
  // Nothing earned, or an old replica's 404: nothing to draw.
  assert.equal(
    shapeBlockData(
      block,
      { badges: { data: { ...answer, earned: [] } } },
      bundle,
    ),
    null,
  );
  assert.equal(shapeBlockData(block, { badges: null }, bundle), null);
  assert.equal(findBadge("nope"), undefined);
});
