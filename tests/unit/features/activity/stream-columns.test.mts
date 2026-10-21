import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";

import {
  estimateEntryHeight,
  streamColumns,
} from "@/features/activity/stream-columns.ts";
import { ActivityStream } from "@/features/activity/components/activity-stream.tsx";
import type { SocialEntry } from "@/features/activity/types.ts";

/**
 * The feed in two columns, each post at its own height (the owner,
 * 2026-10-21: a session of one line beside a clip was stretched to the
 * clip's height, an empty card). What has to hold: a post goes under the
 * column that is shorter so far, the split is decided from the posts alone
 * (so the server and the browser draw the same columns), a post's place
 * never depends on the posts after it (so "Carregar mais" moves nothing),
 * and no card is stretched to its neighbour any more.
 */

let made = 0;
function post(extra: Partial<SocialEntry>): SocialEntry {
  made += 1;
  return {
    id: `e${made}`,
    publicId: `Pub${made}`,
    kind: "diary",
    profileId: `p${made}`,
    profile: {
      username: `pessoa${made}`,
      display_name: null,
      avatar_url: null,
      verified: false,
    },
    igdbId: 900_000 + made,
    gameSlug: `e2e-game-${made}`,
    game: null,
    playedOn: "2026-10-20",
    spoilers: false,
    visibility: "PUBLIC",
    createdAt: new Date(
      Date.UTC(2026, 9, 21, 12) - made * 60_000,
    ).toISOString(),
    ...extra,
  } as SocialEntry;
}
const clip = (extra: Partial<SocialEntry> = {}) =>
  post({
    kind: "screenshot",
    mediaKind: "clip",
    imageUrl: "https://media.uloggd.com/clips/a/b.avif",
    imageWidth: 1920,
    imageHeight: 1080,
    ...extra,
  });
const session = (extra: Partial<SocialEntry> = {}) =>
  post({ kind: "diary", minutes: 45, ...extra });
const review = (extra: Partial<SocialEntry> = {}) =>
  post({ kind: "review", rating: 80, ratingMode: "score_10", ...extra });
const LONG =
  "Uma frase sobre o jogo, com o tamanho de uma linha inteira. ".repeat(6);

test("a post is estimated by what it holds", () => {
  // A clip is the tallest thing a post can be; a session of one line the
  // shortest, as short as a review with only its score.
  assert.ok(estimateEntryHeight(clip()) > estimateEntryHeight(session()) + 150);
  assert.equal(
    estimateEntryHeight(session()),
    estimateEntryHeight(review({ content: "" })),
  );
  // Words add lines up to the preview's five; a spoiler is its cover.
  const short = estimateEntryHeight(review({ content: "Curto." }));
  const long = estimateEntryHeight(review({ content: LONG }));
  assert.ok(long > short);
  assert.equal(estimateEntryHeight(review({ content: LONG.repeat(4) })), long);
  assert.ok(
    estimateEntryHeight(review({ content: LONG, spoilers: true })) < long,
  );
  // A sensitive picture waits behind a panel shorter than the picture.
  assert.ok(
    estimateEntryHeight(clip({ sensitive: true })) <
      estimateEntryHeight(clip()),
  );
  // A session's pictures: more of them, more rows.
  const picture = {
    url: "https://media.uloggd.com/a.webp",
    width: 1920,
    height: 1080,
    caption: null,
  };
  const pictures = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...picture,
      id: `i${index}`,
    }));
  assert.ok(
    estimateEntryHeight(session({ images: pictures(4) })) >
      estimateEntryHeight(session({ images: pictures(2) })),
  );
  assert.ok(
    estimateEntryHeight(session({ images: pictures(2) })) >
      estimateEntryHeight(session()),
  );
});

test("each post goes under the shorter column, newest first", () => {
  // The owner's screenshot: a clip, a session of one line beside it, and
  // the next post right under the session rather than under the clip.
  assert.deepEqual(streamColumns([clip(), session(), session()]), [
    [0],
    [1, 2],
  ]);
  // The newest opens the left column and the next the right, whatever they are.
  assert.deepEqual(streamColumns([session(), clip()]), [[0], [1]]);
  assert.deepEqual(streamColumns([session(), session(), clip()]), [
    [0, 2],
    [1],
  ]);
  assert.deepEqual(streamColumns([]), [[], []]);
});

test("the columns end close together, and a post's place never depends on what follows", () => {
  const kinds = [
    () => clip(),
    () => session(),
    () => session({ content: LONG }),
    () => review({ content: LONG }),
    () => review({ content: "Curto." }),
    () => clip({ sensitive: true }),
  ];
  // A fixed, varied feed: the same posts every run.
  const feed = Array.from({ length: 60 }, (_, index) =>
    kinds[(index * 7 + Math.floor(index / 3)) % kinds.length](),
  );
  const [left, right] = streamColumns(feed);
  assert.deepEqual(
    [...left, ...right].sort((a, b) => a - b),
    feed.map((_, i) => i),
  );
  // Each card with the 16px under it, as the columns stack them.
  const total = (column: number[]) =>
    column.reduce(
      (sum, index) => sum + estimateEntryHeight(feed[index]) + 16,
      0,
    );
  const tallest = Math.max(...feed.map(estimateEntryHeight));
  assert.ok(Math.abs(total(left) - total(right)) <= tallest + 16);
  // "Carregar mais": the first page's posts keep their columns when the
  // next page joins them.
  for (const size of [1, 2, 7, 30, 59]) {
    const [shortLeft, shortRight] = streamColumns(feed.slice(0, size));
    assert.deepEqual(
      left.filter((index) => index < size),
      shortLeft,
    );
    assert.deepEqual(
      right.filter((index) => index < size),
      shortRight,
    );
  }
});

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;
const html = (entries: SocialEntry[], extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(ActivityStream, { entries, lang: "pt-BR", ...extra }),
    ),
  ).replace(/<!-- -->/g, "");

test("the server draws the columns, and one column puts the feed's order back", () => {
  const feed = [clip(), session(), session()];
  const markup = html(feed);
  // The stream's own width decides: two columns from 856px, two 420px cards
  // and the gap.
  assert.match(markup, /^<div class="@container\/stream min-w-0">/);
  assert.match(
    markup,
    /<div class="activity-stream grid gap-3 sm:gap-4 @min-\[856px\]\/stream:grid-cols-2" data-display="timeline">/,
  );
  const columns = markup.match(
    /<div class="([^"]*)" data-stream-column="(left|right)">/g,
  );
  assert.equal(columns?.length, 2);
  // Narrower, the columns step aside and each post's place in the feed
  // draws them in order.
  for (const column of columns!)
    assert.match(
      column,
      /class="contents @min-\[856px\]\/stream:flex @min-\[856px\]\/stream:min-w-0 @min-\[856px\]\/stream:flex-col @min-\[856px\]\/stream:gap-\[inherit\]"/,
    );
  const right = markup.slice(markup.indexOf('data-stream-column="right"'));
  const left = markup.slice(0, markup.indexOf('data-stream-column="right"'));
  assert.match(
    left,
    /<div style="order:0"><article class="activity-entry" data-kind="screenshot"/,
  );
  assert.match(
    right,
    /<div style="order:1"><article class="activity-entry" data-kind="diary"[\s\S]*<div style="order:2"><article class="activity-entry" data-kind="diary"/,
  );
  // The same posts draw the same markup: nothing for the browser to move.
  assert.equal(html(feed), markup);
  // No card is stretched to its neighbour's height any more.
  assert.doesNotMatch(markup, /content-between|h-full/);
  // One post takes the whole row, and the archive is a plain list.
  const one = html([session()]);
  assert.doesNotMatch(one, /data-stream-column|@container|style="order/);
  assert.match(
    one,
    /^<div class="activity-stream grid gap-3 sm:gap-4" data-display="timeline">/,
  );
  assert.doesNotMatch(html(feed, { display: "archive" }), /data-stream-column/);
  // The home's latest logs sit 10px apart, the columns inheriting it.
  assert.match(
    html(feed, { tight: true }),
    /class="activity-stream grid gap-2\.5 @min-\[856px\]/,
  );
});

test("no stylesheet lays out or stretches the stream any more", async () => {
  const sheets = [
    "src/components/shared/styles/content-surfaces.css",
    "src/features/home/styles/community.css",
    "src/features/settings/styles/preferences.css",
  ];
  for (const sheet of sheets) {
    const css = await readFile(sheet, "utf8");
    // Unlayered, any of these would beat the utilities in the markup.
    assert.doesNotMatch(
      css,
      /\.activity-stream(\[data-display="timeline"\])?\s*[{>+]/,
      sheet,
    );
    assert.doesNotMatch(css, /\.activity-stream \{/, sheet);
  }
  const surfaces = await readFile(sheets[0], "utf8");
  assert.doesNotMatch(surfaces, /> \* > \.activity-entry \{\s*height: 100%/);
  assert.doesNotMatch(surfaces, /:last-child:nth-child\(odd\)/);
});
