import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  announceMinerals,
  drawSummary,
  MINERAL_CHECK_EVENT,
  requestMineralCheck,
  unseenDraws,
  type MineralCheckDetail,
  type PaidMineral,
} from "@/features/wallet/mineral-check.ts";
import { ClaimMinerals } from "@/features/wallet/components/claim-minerals.tsx";

/**
 * The mineral notice (2026-10-21), which replaced the XP card when the
 * levels left the site: after something that scores is written, the shell
 * reads the reader's own draws again and tells the ones it had not seen.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const NOTICES = "src/features/wallet/components/mineral-notices.tsx";

const draw = (level: number, mineral: PaidMineral["mineral"]): PaidMineral => ({
  level,
  mineral,
});

test("a check finds the draws that were not in the read before it", () => {
  // The first read, as `/minerals` orders it: newest first.
  const before = [draw(3, "IRON"), draw(2, "COPPER")];
  const known = new Set(before.map((one) => one.level));
  // A review crossed two thresholds at once.
  const after = [draw(5, "GOLD"), draw(4, "COPPER"), ...before];
  assert.deepEqual(unseenDraws(known, after), [
    draw(4, "COPPER"),
    draw(5, "GOLD"),
  ]);
  // Nothing new, and nothing at all, say nothing.
  assert.deepEqual(unseenDraws(known, before), []);
  assert.deepEqual(unseenDraws(new Set(), []), []);
  // The first draw ever, against an empty wallet.
  assert.deepEqual(unseenDraws(new Set(), [draw(2, "RUBY")]), [
    draw(2, "RUBY"),
  ]);
});

test("several draws are told as kinds, commonest first, with how many", () => {
  assert.deepEqual(
    drawSummary([
      draw(6, "RUBY"),
      draw(2, "COPPER"),
      draw(4, "GOLD"),
      draw(3, "COPPER"),
    ]),
    [
      { mineral: "COPPER", count: 2 },
      { mineral: "GOLD", count: 1 },
      { mineral: "RUBY", count: 1 },
    ],
  );
  assert.deepEqual(drawSummary([]), []);
});

test("a check and a claim's answer travel on one event", () => {
  const original = globalThis.window;
  const target = new EventTarget();
  const heard: MineralCheckDetail[] = [];
  target.addEventListener(MINERAL_CHECK_EVENT, (event) =>
    heard.push((event as CustomEvent<MineralCheckDetail>).detail),
  );
  Object.assign(globalThis, { window: target });
  try {
    requestMineralCheck();
    announceMinerals([draw(7, "DIAMOND")]);
    // A claim that paid nothing says nothing.
    announceMinerals([]);
  } finally {
    Object.assign(globalThis, { window: original });
  }
  assert.deepEqual(heard, [{}, { paid: [draw(7, "DIAMOND")] }]);
  assert.equal(MINERAL_CHECK_EVENT, "uloggd:mineral-check");
});

test("every surface that writes something that scores asks for a check", async () => {
  const surfaces = [
    [
      "src/features/games/game-actions.ts",
      'api.post<{ data: unknown }>("/library"',
    ],
    ["src/features/journal/components/game-log-actions.tsx", '"/reviews"'],
    [
      "src/features/journal/components/game-log-actions.tsx",
      '"/journal/journeys"',
    ],
    [
      "src/features/journal/components/game-log-actions.tsx",
      '"/journal/entries"',
    ],
    [
      "src/features/lists/components/create-list-form.tsx",
      'api.post<{ data: { public_id: string } }>("/lists"',
    ],
    // The gallery's uploads are published by the tab's queue, which goes on
    // after the dialog closes; the dialog only hands its items over.
    ["src/features/screenshots/upload/upload-runner.ts", "/api/screenshots"],
    [
      "src/features/comments/components/content-comments.tsx",
      'api.post<{ data: unknown }>("/comments"',
    ],
    [
      "src/features/comments/components/profile-comments.tsx",
      'api.post<{ data: Record<string, unknown> }>("/comments"',
    ],
    [
      "src/features/settings/components/backloggd-import-settings.tsx",
      "/api/imports/backloggd/commit",
    ],
  ] as const;

  for (const [file, mutation] of surfaces) {
    const source = await read(file);
    assert.ok(source.includes(mutation), `${file} lost ${mutation}`);
    assert.match(
      source,
      /requestMineralCheck\(\)/,
      `${file} writes something that scores without looking for a draw`,
    );
  }
});

test("a removal asks nothing, and the XP refresh is gone", async () => {
  // The database pays after an insert only, and the ledger is never taken
  // from, so a removal has nothing to find. These only remove.
  for (const file of [
    "src/features/activity/components/activity-entry-actions.tsx",
    "src/features/lists/components/list-owner-controls.tsx",
    "src/features/screenshots/components/screenshot-actions.tsx",
    "src/features/screenshots/components/shots-gallery.tsx",
  ])
    assert.doesNotMatch(await read(file), /requestMineralCheck/, file);

  const found: string[] = [];
  for (const entry of await readdir(path.join(ROOT, "src"), {
    recursive: true,
  })) {
    if (!/\.tsx?$/.test(entry)) continue;
    const source = await read(path.join("src", entry));
    if (/requestXpRefresh|uloggd:xp-refresh|XpFeedback/.test(source))
      found.push(entry);
  }
  assert.deepEqual(found, []);
});

test("the notice reads the reader's own draws through the API and tells the new ones", async () => {
  const source = await read(NOTICES);
  assert.match(source, /from "@\/shared\/api\/api-client"/);
  assert.match(
    source,
    /api\.get<\{ data: \{ grants: PaidMineral\[\] \} \}>\("\/minerals"\)/,
  );
  assert.match(source, /unseenDraws\(known, draws\)/);
  assert.match(source, /addEventListener\(MINERAL_CHECK_EVENT, onCheck\)/);
  // A live region that is in the page before anything is said in it, and
  // not one more status on every page.
  assert.match(source, /<div aria-live="polite" aria-atomic="true">/);
  assert.doesNotMatch(source, /role="status"/);
  // The words, in the three languages.
  assert.match(source, /`Novo minério: \$\{/);
  assert.match(source, /`New mineral: \$\{/);
  assert.match(source, /`Nuevo mineral: \$\{/);
  assert.match(source, /novos minérios`/);
  assert.match(source, /<MineralArt/);
  assert.match(source, /href=\{walletHref\}/);
});

test("silencing the notice does not stop the reading", async () => {
  // The preference is about being told. Somebody who turns it off and on
  // again must not be told old news, so every draw read or handed over is
  // marked as told before the gate.
  const source = await read(NOTICES);
  const tell = source.slice(source.indexOf("function tell("));
  const marked = tell.indexOf("told.add(draw.level)");
  const gate = tell.indexOf("!noticesWantedRef.current");
  const raise = tell.indexOf("setNotice(");
  assert.ok(marked > 0 && gate > 0 && raise > 0, "the notice lost a piece");
  assert.ok(marked < gate && gate < raise);
  // And the gate is at the render too, so turning it off takes the notice
  // on screen with it.
  assert.match(source, /\{notice && noticesWanted && \(/);
  assert.match(
    source,
    /const noticesWanted = useInterfacePreferences\(\)\.mineralNotices;/,
  );
});

test("the claim on your own profile hands what it paid to the notice", async () => {
  const claim = await read("src/features/wallet/components/claim-minerals.tsx");
  assert.match(claim, /api\.post<\{ data: PaidMineral\[\] \}>\("\/minerals"\)/);
  assert.match(
    claim,
    /if \(active && data\?\.length\) announceMinerals\(data\);/,
  );
  // One notice for the news, the shell's: none of its own, so nothing on
  // the server either.
  assert.doesNotMatch(claim, /createPortal/);
  assert.equal(renderToStaticMarkup(createElement(ClaimMinerals)), "");
  // The wallet's own claim tells it the same way.
  const wallet = await read(
    "src/features/wallet/components/wallet-workspace.tsx",
  );
  assert.match(wallet, /announceMinerals\(claimed\);/);
});

test("the preference defaults to on, survives an old browser, and keeps the old switch", async () => {
  const { normalizeInterfacePreferences, DEFAULT_INTERFACE_PREFERENCES } =
    await import("@/features/settings/interface-preferences");
  assert.equal(DEFAULT_INTERFACE_PREFERENCES.mineralNotices, true);
  // A browser that stored preferences before this setting existed has no key
  // for it, and must not silently lose the notice.
  assert.equal(
    normalizeInterfacePreferences({ font: "serif" }).mineralNotices,
    true,
  );
  assert.equal(normalizeInterfacePreferences({}).mineralNotices, true);
  assert.equal(normalizeInterfacePreferences(null).mineralNotices, true);
  // Only an explicit false turns it off.
  assert.equal(
    normalizeInterfacePreferences({ mineralNotices: false }).mineralNotices,
    false,
  );
  // The XP card's switch, stored before the levels left, carries over once:
  // the new name wins as soon as there is one, and is the only one kept.
  const old = normalizeInterfacePreferences({ xpNotices: false });
  assert.equal(old.mineralNotices, false);
  assert.ok(!("xpNotices" in old));
  assert.equal(
    normalizeInterfacePreferences({ xpNotices: false, mineralNotices: true })
      .mineralNotices,
    true,
  );
});
