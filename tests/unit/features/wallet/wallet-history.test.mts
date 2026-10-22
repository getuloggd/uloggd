import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  filterHistory,
  formatOdds,
  historyCounts,
  historyEntries,
  historyKey,
  historyMonths,
  oddsBarPercent,
  type WalletGrant,
  type WalletTransfer,
} from "@/features/wallet/wallet-history.ts";
import {
  mineralCardClass,
  walletCollectionSlotClass,
  walletHistorySlotClass,
  walletRailCardClass,
  walletRailSlotClass,
} from "@/features/wallet/wallet-classes.ts";
import type { MineralHolding } from "@/features/wallet/minerals.ts";
import { NextDraw } from "@/features/wallet/components/next-draw.tsx";
import { WalletBodySkeleton } from "@/features/wallet/components/wallet-skeletons.tsx";
import { isWalletPath } from "@/features/wallet/components/wallet-header-anchor.tsx";
import type { ProfileLevel } from "@/features/profile/profile-level.ts";

/**
 * The wallet's history and odds (2026-10-21): draws and transfers in one
 * list under the month they happened in, the chances written in the
 * reader's language, and a placeholder in the page's own frames.
 */

const grant = (level: number, at: string): WalletGrant => ({
  level,
  mineral: "COPPER",
  created_at: at,
});

const transfer = (id: string, at: string): WalletTransfer => ({
  id,
  sender_id: "a",
  recipient_id: "b",
  note: null,
  created_at: at,
  items: [{ mineral: "GOLD", amount: 1 }],
  sender_username: "a",
  sender_display_name: null,
  recipient_username: "b",
  recipient_display_name: null,
});

const holdings: MineralHolding[] = [
  { mineral: "RUBY", amount: 0, weight: 1, rank: 6 },
  { mineral: "COPPER", amount: 3, weight: 225, rank: 1 },
  { mineral: "IRON", amount: 1, weight: 135, rank: 2 },
  { mineral: "GOLD", amount: 0, weight: 75, rank: 3 },
  { mineral: "EMERALD", amount: 0, weight: 40, rank: 4 },
  { mineral: "DIAMOND", amount: 1, weight: 24, rank: 5 },
];

const standing: ProfileLevel = {
  level: 2,
  xp: 4,
  level_floor: 4,
  next_level_at: 12,
  sources: [
    { activity: "REVIEW", count: 2, scored: 2, tenths: 6, earned_tenths: 12 },
  ],
};

test("draws and transfers are one list, newest first by the time itself", () => {
  // The same instant written with more digits of a second still sorts by
  // when, not by the string.
  const entries = historyEntries(
    [
      grant(2, "2026-09-01T10:00:00Z"),
      grant(3, "2026-10-02T10:00:00.000000+00:00"),
    ],
    [
      transfer("t1", "2026-10-02T09:59:59.9Z"),
      transfer("t2", "2026-10-20T08:00:00Z"),
    ],
  );
  assert.deepEqual(entries.map(historyKey), ["t2", "g3", "t1", "g2"]);
  assert.deepEqual(historyEntries(null, []), []);
});

test("the filters show their own kind and count it", () => {
  const grants = [grant(2, "2026-09-01T10:00:00Z")];
  const transfers = [transfer("t1", "2026-10-02T10:00:00Z")];
  const entries = historyEntries(grants, transfers);
  assert.equal(filterHistory(entries, "all").length, 2);
  assert.deepEqual(filterHistory(entries, "grant").map(historyKey), ["g2"]);
  assert.deepEqual(filterHistory(entries, "transfer").map(historyKey), ["t1"]);
  assert.deepEqual(historyCounts(grants, transfers), {
    all: 2,
    grant: 1,
    transfer: 1,
  });
  assert.deepEqual(historyCounts(null, []), { all: 0, grant: 0, transfer: 0 });
});

test("the history is grouped by month, in the reader's zone and language", () => {
  // The reader's zone is the process's here: São Paulo, three hours behind
  // UTC. Each test file runs in a process of its own.
  process.env.TZ = "America/Sao_Paulo";
  const entries = historyEntries(
    [
      grant(4, "2026-10-20T12:00:00Z"),
      // 23:30 on 31 October in São Paulo: October there, November in UTC.
      grant(3, "2026-11-01T02:30:00Z"),
      grant(2, "2026-09-15T12:00:00Z"),
    ],
    [],
  );
  const pt = historyMonths(entries, "pt-BR");
  assert.deepEqual(
    pt.map((month) => [month.key, month.label, month.entries.length]),
    [
      ["2026-10", "Outubro de 2026", 2],
      ["2026-09", "Setembro de 2026", 1],
    ],
  );
  assert.equal(historyMonths(entries, "en")[0].label, "October 2026");
  assert.equal(historyMonths(entries, "es")[1].label, "Septiembre de 2026");
  assert.deepEqual(historyMonths([], "pt-BR"), []);
});

test("the chances are written in the reader's language", () => {
  assert.equal(formatOdds(45, "pt-BR"), "45%");
  assert.equal(formatOdds(8, "pt-BR"), "8,0%");
  assert.equal(formatOdds(8, "en"), "8.0%");
  assert.equal(formatOdds(4.8, "es"), "4,8%");
  // Ruby: two decimals, never a 0% that reads as broken.
  assert.equal(formatOdds(0.2, "pt-BR"), "0,20%");
  assert.equal(formatOdds(0.2, "en"), "0.20%");
});

test("an odds bar is drawn against the likeliest, never under 3%", () => {
  assert.equal(oddsBarPercent(45, 45), 100);
  assert.equal(oddsBarPercent(27, 45), 60);
  assert.equal(oddsBarPercent(0.2, 45), 3);
  assert.equal(oddsBarPercent(50, 45), 100);
  assert.equal(oddsBarPercent(1, 0), 3);
});

test("the next draw lists every mineral's chance, commonest first", () => {
  const html = renderToStaticMarkup(
    createElement(NextDraw, { lang: "pt-BR", standing, holdings }),
  );
  const names = [...html.matchAll(/whitespace-nowrap text-fg">([^<]+)</g)].map(
    (match) => match[1],
  );
  assert.deepEqual(names, [
    "Cobre",
    "Ferro",
    "Ouro",
    "Esmeralda",
    "Diamante",
    "Rubi",
  ]);
  // 225 of 500 is 45%; 1 of 500 is 0,20%.
  assert.match(html, />45%</);
  assert.match(html, />0,20%</);
  assert.doesNotMatch(html, /\d\.\d+%/);
  // The next mineral's part is there, titled, with the chances under it.
  assert.match(html, /id="wallet-next-draw"/);
  assert.match(html, /Próximo minério/);
  assert.match(html, /Chance em cada sorteio/);
  // Without a standing the chances stand alone, under their own title.
  const alone = renderToStaticMarkup(
    createElement(NextDraw, { lang: "en", standing: null, holdings }),
  );
  assert.doesNotMatch(alone, /role="progressbar"/);
  assert.match(alone, /<h2 id="wallet-odds"[^>]*>Odds in each draw<\/h2>/);
});

test("the placeholder waits in the page's own frames", () => {
  const html = (owner: boolean) =>
    renderToStaticMarkup(createElement(WalletBodySkeleton, { owner }));
  for (const owner of [true, false]) {
    const markup = html(owner);
    assert.equal(
      markup.split(`class="${mineralCardClass()}"`).length - 1,
      6,
      "six slots",
    );
    assert.ok(markup.includes(`class="${walletCollectionSlotClass}"`));
    assert.ok(markup.includes(`class="${walletRailSlotClass}"`));
    assert.ok(markup.includes(`class="${walletRailCardClass}"`));
    // Only the owner's page has a history.
    assert.equal(markup.includes(`class="${walletHistorySlotClass}"`), owner);
  }
});

test("the header's wallet button knows its own page", () => {
  assert.ok(isWalletPath("/pt-BR/wallet/ueslei", "/pt-BR/wallet/ueslei"));
  assert.ok(isWalletPath("/pt-BR/wallet/Ueslei/", "/pt-BR/wallet/ueslei"));
  assert.ok(!isWalletPath("/pt-BR/wallet/outra", "/pt-BR/wallet/ueslei"));
  assert.ok(!isWalletPath("/pt-BR/lists/ueslei", "/pt-BR/wallet/ueslei"));
});

const source = (file: string) =>
  readFile(new URL(`../../../../src/${file}`, import.meta.url), "utf8");

test("the history's filters are toggle buttons over one list, not tabs", async () => {
  const wallet = await source(
    "features/wallet/components/wallet-workspace.tsx",
  );
  // Tabs promise panels of their own; these narrow one list, so each filter
  // says whether it is on and the bar is a plain group.
  assert.match(wallet, /aria-pressed=\{show === value\}/);
  assert.match(wallet, /role="group"/);
  assert.doesNotMatch(wallet, /role="tab(list|panel)?"/);
});

test("a claim redraws the wallet only when it paid something", async () => {
  const wallet = await source(
    "features/wallet/components/wallet-workspace.tsx",
  );
  // Nothing owed is the common case: an unguarded refresh would draw the
  // whole page again on every visit to your own wallet.
  assert.match(
    wallet,
    /if \(active && claimed\?\.length\) \{\s*router\.refresh\(\);/,
  );
  assert.equal(wallet.split("router.refresh(").length - 1, 1);
});

test("the mineral notice is drawn from the body, above the play bar", async () => {
  const notice = await source("features/wallet/components/mineral-notices.tsx");
  // `.profile-page` isolates its own stacking context, so the toast layer
  // only outranks the fixed play bar from `document.body`.
  assert.match(notice, /createPortal\(/);
  assert.match(notice, /document\.body,?\s*\)/);
  assert.match(notice, /"fixed z-\(--layer-toast\) /);
  // And the server renders nothing, so the portal never reaches for a body
  // there (every signed-in page would throw "document is not defined").
  assert.match(notice, /if \(!mounted \|\| !viewerId\) return null;/);
});

test("a draw in the history is the mineral and when, never a level", async () => {
  const wallet = await source(
    "features/wallet/components/wallet-workspace.tsx",
  );
  assert.match(
    wallet,
    /<strong className=\{historyTitleClass\}>\{name\}<\/strong>/,
  );
  assert.match(wallet, /tri\(lang, "Sorteio", "Draw", "Sorteo"\)/);
  assert.doesNotMatch(wallet, /grant\.level/);
});
