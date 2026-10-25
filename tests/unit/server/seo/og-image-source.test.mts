import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

/**
 * The pictures a card draws: fetched past the Next data cache with a time
 * limit, embedded at the size drawn, and a failure that may pass marks the
 * card so it is kept a minute rather than its kind's hours. A picture that is
 * gone (404) or cannot be decoded is not a failure: the card without it is
 * the real card.
 */
test("pictures are fetched uncached and bounded, and only passing failures mark the card", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/unit/fixtures/og-image-source-probe.mts",
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  assert.equal(result.status, 0, result.stderr);
  const seen = JSON.parse(result.stdout.trim().split("\n").at(-1)!);

  // A small JPEG goes in as it is, and is no failure.
  assert.equal(seen.small.prefix, "data:image/jpeg;base64,");
  assert.equal(seen.small.asIs, true);
  assert.equal(seen.small.degraded, false);
  // WebP is converted, at the size asked for.
  assert.deepEqual(seen.converted, { width: 96, height: 96, degraded: false });
  // A 503 or a thrown fetch: no picture, and the card is kept a minute.
  assert.deepEqual(seen.busy, { value: null, degraded: true });
  assert.deepEqual(seen.thrown, { value: null, degraded: true });
  // A 404: no picture, and the card is the real one.
  assert.deepEqual(seen.gone, { value: null, degraded: false });
  assert.deepEqual(seen.none, { value: null, degraded: false });
  // Bytes that are not a picture will not be one in a minute either: no
  // picture, and the card keeps its hours rather than being redrawn forever.
  assert.deepEqual(seen.corrupt, { value: null, degraded: false });
  // Never the Next data cache (process memory), always a time limit.
  assert.equal(seen.allNoStore, true);

  // A tier row: one picture of three tiles at twice 50x68, 8 apart, the
  // cover asked at IGDB's small size; the missing one leaves an empty tile
  // and marks the card.
  assert.deepEqual(seen.strip, {
    width: 3 * 50 + 2 * 8,
    pixels: 2 * (3 * 50 + 2 * 8),
    height: 136,
    alpha: true,
    degraded: true,
  });
  // One unreadable cover is one empty tile: the row keeps the cover that
  // arrived, and the card is not marked.
  assert.deepEqual(seen.corruptStrip, { width: 2 * 50 + 8, degraded: false });
  assert.deepEqual(seen.stripAsked, [
    "https://images.igdb.com/igdb/image/upload/t_cover_small/one.jpg",
  ]);
  assert.equal(
    seen.resized,
    "https://images.igdb.com/igdb/image/upload/t_cover_small/co1.jpg",
  );
  assert.equal(seen.untouched, "https://media.uloggd.com/avatars/a.webp");
});
