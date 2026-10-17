import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

/**
 * next/font draws a metric-matched fallback face for a Google family only
 * when Next's own metrics table knows the family. For one it does not know,
 * the two bundlers part ways: webpack asks for the metrics unless
 * `adjustFontFallback` is false and logs an error when they are missing;
 * Turbopack asks unless an explicit `fallback` list is given, and warns
 * "Failed to find font override values" on every build. With both options
 * set, both write the same font stack and neither asks.
 */

const ROOT = process.cwd();
const require = createRequire(path.join(ROOT, "package.json"));
const metrics = require("next/dist/server/capsize-font-metrics.json") as Record<
  string,
  unknown
>;

// The key Next looks a family up by (next/dist/server/font-utils.js).
const metricsKey = (family: string) =>
  family
    .replace(/(?:^\w|[A-Z]|\b\w)/g, (word, index) =>
      index === 0 ? word.toLowerCase() : word.toUpperCase(),
    )
    .replace(/\s+/g, "");

test("a Google font Next has no metrics for declares its fallback itself", async () => {
  const source = await readFile(
    path.join(ROOT, "src/shared/constants/fonts.ts"),
    "utf8",
  );
  const calls = [...source.matchAll(/=\s*([A-Z]\w*)\(\{([\s\S]*?)\}\);/g)];
  assert.ok(calls.length >= 4, "the site's fonts are declared in fonts.ts");
  for (const [, loader, options] of calls) {
    const family = loader.replace(/_/g, " ");
    if (metricsKey(family) in metrics) continue;
    assert.match(
      options,
      /adjustFontFallback: false/,
      `${family}: without metrics, webpack's fallback lookup fails`,
    );
    assert.match(
      options,
      /fallback: \[[^\]]+\]/,
      `${family}: without metrics, Turbopack warns unless the stack is given`,
    );
  }
  // The one the site has today, so the test cannot pass by matching nothing.
  assert.equal(metricsKey("Atkinson Hyperlegible Next") in metrics, false);
  assert.match(source, /Atkinson_Hyperlegible_Next\(\{/);
});
