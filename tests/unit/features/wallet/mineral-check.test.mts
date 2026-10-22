import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  announceMinerals,
  createMineralTracker,
  drawSummary,
  MINERAL_CHECK_EVENT,
  oneReadAtATime,
  requestMineralCheck,
  takeAnnouncedMinerals,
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
  // The batch also waits for the notice to take it, once.
  assert.deepEqual(takeAnnouncedMinerals(), [draw(7, "DIAMOND")]);
  assert.deepEqual(takeAnnouncedMinerals(), []);
});

/** The wallet as `/minerals` reads it, newest first. */
const ledger = (...levels: number[]) =>
  levels
    .sort((a, b) => b - a)
    .map((level) => draw(level, level % 2 ? "IRON" : "COPPER"));

test("nothing is told on load: what is in the wallet is not news", () => {
  const tracker = createMineralTracker();
  assert.deepEqual(tracker.baseline(ledger(2, 3, 4)), []);
  // A check that finds nothing more says nothing either.
  assert.deepEqual(tracker.found(ledger(2, 3, 4)), []);
  // Nor does a read that failed.
  assert.deepEqual(tracker.found(null), []);
});

test("what one read finds is one batch, oldest first, told once", () => {
  const tracker = createMineralTracker();
  tracker.baseline(ledger(2));
  // A review crossed two thresholds at once: one notice for both.
  assert.deepEqual(tracker.found(ledger(2, 3, 4)), ledger(3, 4).reverse());
  assert.deepEqual(tracker.found(ledger(2, 3, 4)), []);
  // The next write's draw is the next batch, alone.
  assert.deepEqual(tracker.found(ledger(2, 3, 4, 5)), ledger(5));
});

test("a claim's hand-over and a read tell a draw once, whichever lands first", () => {
  // The hand-over first, then a read that has the draw too.
  const handed = createMineralTracker();
  handed.baseline(ledger(2));
  assert.deepEqual(handed.paid(ledger(3)), ledger(3));
  assert.deepEqual(handed.found(ledger(2, 3)), []);
  assert.deepEqual(handed.paid(ledger(3)), [], "handed over twice");

  // The read first: it landed after the claim paid, and before its answer.
  const read = createMineralTracker();
  read.baseline(ledger(2));
  assert.deepEqual(read.found(ledger(2, 3)), ledger(3));
  assert.deepEqual(read.paid(ledger(3, 4)), ledger(4));

  // A draw the first read already had is still told when a claim hands it
  // over: the read may have landed after the claim paid.
  const late = createMineralTracker();
  late.baseline(ledger(2, 3));
  assert.deepEqual(late.paid(ledger(3)), ledger(3));
  assert.deepEqual(late.found(ledger(2, 3)), []);
});

test("a failed first read stays silent, and the next read takes its place", () => {
  const tracker = createMineralTracker();
  assert.deepEqual(tracker.baseline(null), []);
  // Nothing to compare with: everything here would look new, and is not.
  assert.deepEqual(tracker.found(ledger(2, 3, 4)), []);
  // From there on, what is new is told.
  assert.deepEqual(tracker.found(ledger(2, 3, 4, 5)), ledger(5));
});

test("a claim that answered before the notice listened is told when it listens", () => {
  // A hard load of your own profile: the claim's answer arrives first, with
  // no notice listening (and no window here at all), and the notice's first
  // read already has the draw.
  takeAnnouncedMinerals();
  announceMinerals(ledger(9));
  const tracker = createMineralTracker();
  assert.deepEqual(tracker.baseline(ledger(2, 9)), []);
  assert.deepEqual(tracker.paid(takeAnnouncedMinerals()), ledger(9));
  // Taken once: a notice mounted again does not tell it again.
  assert.deepEqual(takeAnnouncedMinerals(), []);
  assert.deepEqual(tracker.found(ledger(2, 9)), []);
});

test("checks that arrive together are one more read, and their draws one batch", async () => {
  const tracker = createMineralTracker();
  tracker.baseline(ledger(2));
  let wallet = ledger(2);
  let reads = 0;
  const told: PaidMineral[][] = [];
  const waiting: (() => void)[] = [];
  const check = oneReadAtATime(async () => {
    reads += 1;
    const read = wallet;
    await new Promise<void>((resolve) => waiting.push(resolve));
    const fresh = tracker.found(read);
    if (fresh.length) told.push(fresh);
  });
  const settled = () => new Promise((resolve) => setImmediate(resolve));

  const first = check();
  // An import pays two draws while the first read is out, and asks twice.
  wallet = ledger(2, 3, 4);
  await check();
  await check();
  assert.equal(reads, 1, "the checks wait for the read that is out");
  waiting.shift()!();
  await settled();
  // The first read left before the draws: one more read finds them both.
  assert.equal(reads, 2);
  waiting.shift()!();
  await first;
  assert.equal(reads, 2, "two checks, one more read");
  assert.deepEqual(told, [ledger(3, 4).reverse()]);
  // And the next check reads again.
  const next = check();
  assert.equal(reads, 3);
  waiting.shift()!();
  await next;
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
  assert.match(source, /addEventListener\(MINERAL_CHECK_EVENT, onCheck\)/);
  // What is new and what was told is the tracker's, tested above: the
  // component keeps no record of its own.
  assert.match(source, /const tracker = createMineralTracker\(\);/);
  assert.match(source, /tracker\.baseline\(draws\);/);
  assert.match(source, /tell\(tracker\.found\(draws\)\)/);
  assert.match(source, /const check = oneReadAtATime\(/);
  // A claim's batch is taken where it waits, on the first read and on
  // every hand-over, so one that came before the notice is not lost.
  assert.equal(
    source.split("tell(tracker.paid(takeAnnouncedMinerals()));").length - 1,
    2,
  );
  assert.doesNotMatch(source, /new Set\b|unseenDraws/);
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
  // again must not be told old news, so what the tracker returns counts as
  // told whether or not anybody was shown it.
  const tracker = createMineralTracker();
  tracker.baseline(ledger(2));
  tracker.found(ledger(2, 3));
  tracker.paid(ledger(4));
  // Turned on again: the same draws, read again, are not news.
  assert.deepEqual(tracker.found(ledger(2, 3, 4)), []);

  // The gate is where the notice is raised, after the tracker has counted
  // them, and at the render, so turning it off takes the notice on screen
  // with it. And turning it off clears the notice itself: kept, it came
  // back when they were turned on again in the same visit.
  const source = await read(NOTICES);
  const tell = source.slice(source.indexOf("function tell("));
  const gate = tell.indexOf("!noticesWantedRef.current");
  const raise = tell.indexOf("setNotice(");
  assert.ok(gate > 0 && raise > gate, "the notice lost its gate");
  assert.match(source, /\{notice && noticesWanted && \(/);
  assert.match(
    source,
    /const noticesWanted = useInterfacePreferences\(\)\.mineralNotices;/,
  );
  assert.match(
    source,
    /if \(noticesWere !== noticesWanted\) \{\s*setNoticesWere\(noticesWanted\);\s*if \(!noticesWanted\) setNotice\(null\);/,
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
