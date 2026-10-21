import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LevelProgress } from "@/features/profile/components/level-progress.tsx";
import {
  LevelMark,
  ProfileLevelBadge,
} from "@/features/profile/components/profile-level-badge.tsx";
import { NextDraw } from "@/features/wallet/components/next-draw.tsx";
import {
  levelPosition,
  type ProfileLevel,
} from "@/features/profile/profile-level.ts";

/**
 * One standing, one reading, wherever the level's progress is shown.
 *
 * The wallet said "0 / 8 XP" from the floored total, the dialog on reaching
 * the level "0,1 / 8 XP" from the exact one, the breakdown "faltam 8" and the
 * ring beside a name sat at zero, all for the same 4.1 XP (2026-10-20). Every
 * surface now goes through `levelPosition` and draws `LevelBar`.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

/** The owner's screenshot: level 2, 4.1 XP of lines, published as 4. */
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

const bar = (html: string) =>
  /<div[^>]*role="progressbar"[^>]*>.*?<\/div><\/div>/.exec(html)?.[0];

test("the position reads the exact total, at the published level", () => {
  const position = levelPosition(standing);
  assert.equal(position.xp, 4.1);
  assert.equal(position.level, 2);
  assert.equal(position.next, 3);
  // Whole tenths, not 7.8999... from 12 - 4.1.
  assert.equal(position.remaining, 7.9);
  assert.ok(Math.abs(position.progress - 0.1 / 8) < 1e-9);
});

test("the wallet and the dialogs read the same total, in the same words", () => {
  for (const [lang, sentence] of [
    ["pt-BR", "7,9 XP para o nível 3"],
    ["en", "7.9 XP to level 3"],
    ["es", "7,9 XP para el nivel 3"],
  ] as const) {
    const wallet = renderToStaticMarkup(
      createElement(NextDraw, { lang, standing }),
    );
    const dialog = renderToStaticMarkup(
      createElement(LevelProgress, { lang, standing }),
    );
    assert.ok(
      wallet.includes(sentence),
      `${lang}: the wallet says ${sentence}`,
    );
    assert.ok(
      dialog.includes(sentence),
      `${lang}: the dialog says ${sentence}`,
    );
    // The same bar, attribute for attribute: valuenow 4.1 and 1.25% wide.
    const walletBar = bar(wallet);
    assert.ok(walletBar, `${lang}: the wallet draws the level's bar`);
    assert.equal(walletBar, bar(dialog), lang);
    assert.match(walletBar, /aria-valuenow="4\.1"/);
    assert.match(walletBar, /width:1\.25%/);
    // The floored reading is gone from the wallet.
    assert.doesNotMatch(wallet, /0 \/ 8/);
  }
});

test("the ring beside a name stands where the dialog's bar does", () => {
  const { progress } = levelPosition(standing);
  for (const ring of [
    renderToStaticMarkup(createElement(LevelMark, { lang: "pt-BR", standing })),
    renderToStaticMarkup(
      createElement(ProfileLevelBadge, { lang: "pt-BR", standing }),
    ),
  ]) {
    const length = Number(/stroke-dasharray="([\d.]+)"/.exec(ring)?.[1]);
    const offset = Number(/stroke-dashoffset="([\d.]+)"/.exec(ring)?.[1]);
    assert.ok(length > 0, ring);
    // At the floored total this would be the whole circumference, empty.
    assert.ok(Math.abs(offset - length * (1 - progress)) < 0.01, ring);
  }
});

test("nothing outside the reading works the progress out on its own", async () => {
  // The XP notice and the two dialogs read the position and its sentence.
  const notice = await read(
    "src/features/profile/components/xp-feedback-provider.tsx",
  );
  assert.match(notice, /levelPosition\(notice\.next\)/);
  assert.match(notice, /levelRemainingText\(lang, position\)/);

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
