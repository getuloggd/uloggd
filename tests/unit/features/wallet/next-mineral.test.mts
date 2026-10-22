import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextDraw } from "@/features/wallet/components/next-draw.tsx";
import { drawPercent } from "@/features/wallet/wallet-history.ts";
import {
  levelPosition,
  type ProfileLevel,
} from "@/features/profile/profile-level.ts";

/**
 * How near the next mineral is, on the wallet: a percentage and a bar, no
 * points and no level (2026-10-21).
 *
 * The reading behind it is one: the wallet said "0 / 8 XP" from the floored
 * total, the dialog on reaching the level "0,1 / 8 XP" from the exact one,
 * and the ring beside a name sat at zero, all for the same 4.1 points
 * (2026-10-20). Everything went through `levelPosition`; the ring, the
 * breakdown, the dialogs and the XP card went with the levels, and the
 * wallet is what still reads it.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

/** The owner's screenshot: 4.1 points of lines, published as 4, between
 * the thresholds 4 and 12. */
const standing: ProfileLevel = {
  level: 2,
  xp: 4,
  level_floor: 4,
  next_level_at: 12,
  sources: [
    { activity: "REVIEW", count: 2, scored: 2, tenths: 6, earned_tenths: 12 },
    { activity: "JOURNEY", count: 1, scored: 1, tenths: 5, earned_tenths: 5 },
    { activity: "LIST", count: 1, scored: 1, tenths: 4, earned_tenths: 4 },
    {
      activity: "SCREENSHOT",
      count: 1,
      scored: 1,
      tenths: 3,
      earned_tenths: 3,
    },
    { activity: "SESSION", count: 1, scored: 1, tenths: 3, earned_tenths: 3 },
    { activity: "COMMENT", count: 1, scored: 1, tenths: 2, earned_tenths: 2 },
    { activity: "GAME", count: 32, scored: 12, tenths: 1, earned_tenths: 12 },
  ],
};

/** Halfway: 8 points, 4 of the 8 between the thresholds 4 and 12. */
const halfway: ProfileLevel = {
  ...standing,
  xp: 8,
  sources: [
    { activity: "REVIEW", count: 2, scored: 2, tenths: 6, earned_tenths: 80 },
  ],
};

const bar = (html: string) =>
  /<div[^>]*role="progressbar"[^>]*>.*?<\/div><\/div>/.exec(html)?.[0];
/** What a reader sees and hears: the text, and the bar's words. */
const said = (html: string) =>
  [
    html.replace(/<[^>]+>/g, " "),
    ...[...html.matchAll(/aria-(?:label|valuetext)="([^"]*)"/g)].map(
      (match) => match[1],
    ),
  ].join(" ");

test("the position reads the exact total, between the published thresholds", () => {
  const position = levelPosition(standing);
  assert.equal(position.xp, 4.1);
  // Whole tenths, not 7.8999... from 12 - 4.1.
  assert.equal(position.remaining, 7.9);
  assert.ok(Math.abs(position.progress - 0.1 / 8) < 1e-9);
});

test("the percentage is floored and never says done before the draw", () => {
  assert.equal(drawPercent(levelPosition(standing)), 1);
  assert.equal(drawPercent({ progress: 0 }), 0);
  assert.equal(drawPercent({ progress: 0.505 }), 50);
  assert.equal(drawPercent({ progress: 0.999 }), 99);
  assert.equal(drawPercent({ progress: 1 }), 99);
  assert.equal(drawPercent({ progress: -0.2 }), 0);
});

test("the wallet says how near the next mineral is, with no points and no level", () => {
  for (const [lang, title, sentence] of [
    ["pt-BR", "Próximo minério", "50% do caminho"],
    ["en", "Next mineral", "50% of the way"],
    ["es", "Próximo mineral", "50% del camino"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(NextDraw, { lang, standing: halfway }),
    );
    assert.ok(html.includes(title), `${lang}: ${title}`);
    assert.ok(html.includes(sentence), `${lang}: ${sentence}`);
    const drawn = bar(html);
    assert.ok(drawn, `${lang}: the wallet draws the bar`);
    assert.match(drawn, /aria-valuenow="50"/);
    assert.match(drawn, /aria-valuemax="100"/);
    assert.match(drawn, /width:50%/);
    // What counts, in one sentence.
    assert.match(html, /(sessões|sessions|sesiones)/);
    // Nothing of the scoring behind it.
    assert.doesNotMatch(
      said(html),
      /\bXP\b|n[íi]vel|niveles?\b|\blevels?\b|\d+(?:[.,]\d+)? \/ \d+/i,
      lang,
    );
  }
});

test("nothing outside the reading works the progress out on its own", async () => {
  // The wallet reads the position, and its figure through `drawPercent`.
  const card = await read("src/features/wallet/components/next-draw.tsx");
  assert.match(card, /drawPercent\(levelPosition\(standing\)\)/);

  // No component reaches past `levelPosition` to the published total, the
  // floor or the raw helpers, which is how the readings came apart.
  const found: string[] = [];
  for (const dir of ["src/features", "src/components", "src/app"]) {
    for (const entry of await readdir(path.join(ROOT, dir), {
      recursive: true,
    })) {
      if (!/\.tsx$/.test(entry)) continue;
      const file = path.join(dir, entry).split(path.sep).join("/");
      const source = await read(file);
      for (const pattern of [
        /\b(?:standing|next|previous)\.xp\b/,
        /\blevelProgress\(/,
        /\bxpToNextLevel\(/,
        /\bprofileXpTenths\(/,
      ])
        if (pattern.test(source)) found.push(`${file}: ${pattern}`);
    }
  }
  assert.deepEqual(found, []);
});
