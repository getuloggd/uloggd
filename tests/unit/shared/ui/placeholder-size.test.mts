import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * A placeholder holds the room its content will take.
 *
 * Measured on a phone: a collection of 34 games behind a grid of ten squares,
 * and a page of 24 search results behind six, both let everything below them
 * jump down the moment the real thing arrived (0.13 and 0.07 of layout shift).
 * The counts are read from what is being waited for, not guessed.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("a collection's placeholder has one cell per game in the list", async () => {
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  assert.match(page, /<CollectionGridSkeleton count=\{items\.length\}/);
  const skeleton = await read(
    "src/features/lists/components/collection-grid-skeleton.tsx",
  );
  // The grid the real cards use, so the columns and gaps cannot drift apart.
  assert.match(skeleton, /className="library-grid list-items-loading"/);
  // The route cannot tell a list from a tier list, so it draws no body: the
  // page's own skeleton is the only one, instead of a grid that a tier list
  // then swapped for tiers.
  const detail = await read(
    "src/features/lists/components/list-detail-skeleton.tsx",
  );
  assert.doesNotMatch(detail, /CollectionGridSkeleton|TierlistSkeleton/);
  assert.match(detail, /list-detail-loading-body/);
  // Both boundaries a visit to a list passes through draw that same skeleton,
  // for the same reader, so the hand-over from /lists to /lists/[id] cannot
  // be seen.
  for (const route of [
    "src/app/[lang]/(platform)/lists/[id]/loading.tsx",
    "src/app/[lang]/(platform)/lists/loading.tsx",
  ]) {
    const source = await read(route);
    assert.match(source, /const signedIn = useSignedInSkeleton\(\);/, route);
    assert.match(
      source,
      /<ListDetailSkeleton signedIn=\{signedIn\} \/>/,
      route,
    );
  }
});

test("the search placeholder holds a page of results", async () => {
  // The count travels from the page size into the skeleton, which is now its
  // own component so the shape of a waiting result can follow the card it
  // becomes rather than being a rectangle declared inline.
  const workspace = await read(
    "src/features/catalog/components/entity-search-workspace.tsx",
  );
  assert.match(
    workspace,
    /<EntityResultsSkeleton scope=\{scope\} count=\{perPage\}/,
  );
  const skeleton = await read(
    "src/features/catalog/components/entity-results-skeleton.tsx",
  );
  assert.match(skeleton, /Array\.from\(\{ length: count \}/);
  // The same grid the results land in, so the columns cannot drift apart.
  assert.match(skeleton, /className="entity-search-grid"/);
  const client = await read(
    "src/features/catalog/components/entity-search-client.tsx",
  );
  assert.match(client, /perPage=\{perPage\}/);
});

test("the game skeleton is as tall as a game page", async () => {
  const loading = await read(
    "src/app/[lang]/(platform)/game/[slug]/loading.tsx",
  );
  // The body under the stage is built as GamePageTabs builds it: a plain
  // .game-tabs block whose first child is the tab row, with the row's 14px
  // margin passing through it as the page's does, then the panel's 16px
  // above the overview's columns. As a grid it held the margin inside and
  // started 14px above the page's section. Both sit at the page's gutters.
  assert.match(
    loading,
    /<section className=\{cn\("game-tabs", gameGutterClass\)\} aria-hidden="true">\s*<TabBarSkeleton count=\{5\} className="mt-3\.5 max-sm:-mx-0\.5" \/>\s*<div className="game-route-skeleton-panels pt-4">/,
  );
  assert.doesNotMatch(loading, /game-route-skeleton-body/);
  const tabs = await read("src/features/games/components/game-page-tabs.tsx");
  assert.match(
    tabs,
    /<section className=\{cn\("game-tabs", gameGutterClass\)\} ref=\{tabsRef\}>\s*<div\s+className=\{tabBarClass\(\{ className: "mt-3\.5 max-sm:-mx-0\.5" \}\)\}/,
  );
  const stage = await read("src/features/games/styles/game-stage.css");
  assert.match(stage, /\.game-tab-panel \{[^}]*padding-top: 16px;/);
  assert.match(
    stage,
    /\.game-tab-panel \.game-body-layout \{\s*padding-top: 0;/,
  );
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  // At the top level, not inside a media query, or it applies to nothing.
  assert.match(
    css,
    /\r?\n\.game-route-skeleton-panels > span \{\r?\n {2}height: \d+px;/,
  );
});

test("the game skeleton holds the overview's media panel where the page draws it", async () => {
  const loading = await read(
    "src/app/[lang]/(platform)/game/[slug]/loading.tsx",
  );
  // About the game, then the media, then the details, as the overview has
  // them, in the page's own panel frames.
  const summary = loading.indexOf('className="game-summary game-surface"');
  const media = loading.indexOf("sm:grid-rows-2");
  const details = loading.indexOf('className="game-surface"', media);
  assert.ok(summary > 0, "the about panel is drawn");
  assert.ok(media > summary, "the media panel follows the about panel");
  assert.ok(details > media, "the details panel follows the media panel");
  // The preview's own grid: a 16:9 tile, four beside it from 621px and under
  // it on a phone. If the panel changes shape, the skeleton has to follow.
  const preview = await read(
    "src/features/games/components/game-media-gallery.tsx",
  );
  for (const grid of [
    '"grid gap-2", thumbs.length > 0 && "sm:grid-cols-2"',
    '"aspect-video w-full rounded-8"',
    'className="grid grid-cols-2 gap-2 sm:grid-rows-2"',
    '"aspect-video sm:aspect-auto"',
  ])
    assert.ok(preview.includes(grid), `the preview still draws ${grid}`);
  assert.match(loading, /<div className="grid gap-2 sm:grid-cols-2">/);
  assert.match(loading, /skeleton-block aspect-video w-full rounded-8/);
  assert.match(
    loading,
    /<div className="grid grid-cols-2 gap-2 sm:grid-rows-2">\s*\{Array\.from\(\{ length: 4 \}/,
  );
  assert.match(loading, /skeleton-block aspect-video rounded-7 sm:aspect-auto/);
});
