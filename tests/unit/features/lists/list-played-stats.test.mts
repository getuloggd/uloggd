import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ListPlayedStats,
  listPlayedSummary,
} from "@/features/lists/components/list-played-stats";

const state = (
  igdb_id: number,
  status: string,
  extra: Partial<{
    playing: boolean;
    backlog: boolean;
    wishlist: boolean;
    quick_rating: number | null;
  }> = {},
) => ({
  igdb_id,
  status,
  playing: false,
  backlog: false,
  wishlist: false,
  quick_rating: null,
  ...extra,
});

test("a list counts what the reader played, shelf by shelf", () => {
  const summary = listPlayedSummary(
    [1, 2, 3, 4, 5, 6, 7, 8],
    [
      state(1, "COMPLETED", { quick_rating: 90 }),
      // Played and being played again: one game, two shelves, played once.
      state(2, "COMPLETED", { playing: true, quick_rating: 70 }),
      state(3, "ON_HOLD"),
      state(4, "DROPPED", { quick_rating: 20 }),
      state(5, "BACKLOG", { backlog: true }),
      state(6, "BACKLOG", { wishlist: true }),
      // Not in this list: its rating and status say nothing about it.
      state(99, "COMPLETED", { quick_rating: 10 }),
    ],
  );
  assert.equal(summary.total, 8);
  assert.equal(summary.played, 4);
  assert.equal(summary.percent, 50);
  // Unrated games are left out of the average, not counted as zero.
  assert.equal(summary.rated, 3);
  assert.equal(summary.average, 60);
  assert.deepEqual(summary.shelves, [
    { shelf: "COMPLETED", count: 2 },
    { shelf: "PLAYING", count: 1 },
    { shelf: "ON_HOLD", count: 1 },
    { shelf: "DROPPED", count: 1 },
    { shelf: "BACKLOG", count: 1 },
    { shelf: "WISHLIST", count: 1 },
  ]);
});

test("nothing logged reads as none played, with no average", () => {
  const summary = listPlayedSummary([1, 2, 3], []);
  assert.equal(summary.played, 0);
  assert.equal(summary.percent, 0);
  assert.equal(summary.average, null);
  assert.deepEqual(summary.shelves, []);
});

test("the played line is written in each of the three languages", () => {
  const initial = [state(1, "COMPLETED", { quick_rating: 80 })];
  const render = (lang: "pt-BR" | "en" | "es") =>
    renderToStaticMarkup(
      createElement(ListPlayedStats, { gameIds: [1, 2], initial, lang }),
    ).replace(/<!-- -->/g, "");
  assert.match(render("pt-BR"), /Você jogou 1 de 2/);
  assert.match(render("pt-BR"), /Sua média/);
  assert.match(render("pt-BR"), />Jogado</);
  assert.match(render("en"), /You played 1 of 2/);
  assert.match(render("es"), /Jugaste 1 de 2/);
  assert.match(render("es"), /Tu media/);
});

/**
 * The list page decided who may comment from the owner's profile setting
 * alone, while the list dialog still sets a scope per list and the database
 * enforces it: a list closed to comments showed the box, and posting failed.
 * The review page had the same gap. Both now combine the two, as the shot and
 * diary entry pages always did.
 */
test("list and review pages respect the post's own comment scope", async () => {
  const read = (path: string) =>
    readFile(new URL(`../../../../${path}`, import.meta.url), "utf8");
  const list = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  assert.match(list, /const listScope = list\.comments_scope/);
  assert.match(list, /allows\(ownerScope\) && allows\(listScope\)/);
  assert.doesNotMatch(list, /commentsScope=\{owner\?\.content_comment_scope/);
  // A collection's, a tier list's and a bingo card's threads.
  assert.equal(list.match(/canComment=\{canComment\}/g)?.length, 3);
  const review = await read("src/app/[lang]/(platform)/review/[id]/page.tsx");
  assert.match(review, /const reviewScope = review\.comments_scope/);
  assert.match(review, /allows\(authorScope\) && allows\(reviewScope\)/);
  assert.match(review, /commentsScope=\{commentsScope\}/);
});
