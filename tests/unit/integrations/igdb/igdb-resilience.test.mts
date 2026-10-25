import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();

/**
 * The catalogue is a service, and a service is sometimes unreachable.
 *
 * Production filled with `IGDB request failed (429)` and a digest beside it,
 * which is a five hundred handed to somebody. A rate limit upstream should
 * make a page slightly out of date, never broken, and a share card should
 * never be the thing that breaks: crawlers generate most of that traffic, so
 * a throw there comes back every few seconds until somebody notices.
 *
 * These read the source rather than the network, because the behaviour worth
 * protecting is a decision about failure, and a test that needs IGDB to be
 * down to run is a test nobody runs.
 */

test("a rate limit is backed off and held for everybody", async () => {
  const source = await readFile(
    path.join(ROOT, "src/integrations/igdb/transport.ts"),
    "utf8",
  );
  assert.match(source, /response\.status === 429/);
  assert.match(source, /Retry-After/);
  assert.match(
    source,
    /holdIgdb\(delay\)/,
    "one worker's 429 holds the rest back too",
  );
});

test("every share card that reads the catalogue is guarded", async () => {
  const cards = [
    "src/app/[lang]/(platform)/game/[slug]/opengraph-image.tsx",
    "src/app/[lang]/(platform)/entry/[id]/opengraph-image.tsx",
    "src/app/[lang]/(platform)/journal/[id]/opengraph-image.tsx",
    "src/app/[lang]/(platform)/review/[id]/opengraph-image.tsx",
    "src/app/[lang]/(platform)/shot/[id]/opengraph-image.tsx",
  ];
  // `shareImage` is the guard: a card that throws, or takes past its
  // deadline, answers as the plain card (share-image-core.ts). Every card
  // route answers through it (og-caching.test.mts); these read the catalogue.
  for (const card of cards) {
    const source = await readFile(path.join(ROOT, card), "utf8");
    assert.match(
      source,
      /return shareImage\(/,
      `${card} can still throw at a crawler`,
    );
    assert.doesNotMatch(
      source,
      /export default async function Image\(\{ params \}/,
      `${card} exports the unguarded card directly`,
    );
  }
  const core = await readFile(
    path.join(ROOT, "src/server/seo/share-image-core.ts"),
    "utf8",
  );
  assert.match(core, /fell back to the plain card/);
  assert.match(core, /return drawPlain\(fallback\)/);
});

test("the series asks for editions only when they can matter", async () => {
  const source = await readFile(
    path.join(ROOT, "src/integrations/igdb/igdb.ts"),
    "utf8",
  );
  assert.match(source, /withVersions = true/);
  assert.match(source, /getSeriesGamesMany\(\[series\], \{ withVersions \}\)/);
  assert.match(source, /const editions = withVersions\s*\?/);
  const panel = await readFile(
    path.join(ROOT, "src/features/series/components/series-progress.tsx"),
    "utf8",
  );
  assert.match(
    panel,
    /getSeriesGames\(game\.series, signedIn\)/,
    "a signed-out reader has nothing for an edition to satisfy",
  );
});
