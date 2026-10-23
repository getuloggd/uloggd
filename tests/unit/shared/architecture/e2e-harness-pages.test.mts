import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * Pages only the browser tests serve (`/harness/...`, the rich text editors'
 * test page) must answer 404 in production. Two locks: the proxy knows the
 * segment only under `ULOGGD_E2E=1`, so anywhere else it rewrites the
 * request to the 404 page with a real status before any page runs; and
 * each page calls `notFound()` itself when the flag is off.
 */
const ROOT = process.cwd();
const HARNESS = path.join(ROOT, "src/app/[lang]/(platform)/harness");

async function pages(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return pages(file);
      return entry.name === "page.tsx" ? [file] : [];
    }),
  );
  return nested.flat();
}

test("the proxy knows the harness segment only under the harness flag", async () => {
  const proxy = await readFile(path.join(ROOT, "src/proxy.ts"), "utf8");
  const listed = /const harnessSegments = \[([\s\S]*?)\];/.exec(proxy);
  assert.ok(listed, "the harness segments moved or were renamed");
  assert.match(listed[1], /"harness"/);
  const known = /const knownSegments = new Set\(\[([\s\S]*?)\]\);/.exec(proxy);
  assert.ok(known, "the known segments moved or were renamed");
  assert.match(known[1], /\.\.\.\(E2E_ENABLED \? harnessSegments : \[\]\)/);
  assert.doesNotMatch(known[1], /"harness"/);
  const open = /const publicSegments = new Set\(\[([\s\S]*?)\]\);/.exec(proxy);
  assert.ok(open, "the public segments moved or were renamed");
  assert.doesNotMatch(open[1], /"harness"|harnessSegments/);
});

test("every harness page refuses to render outside the harness", async () => {
  const found = await pages(HARNESS);
  assert.ok(found.length > 0, "found no harness page");
  for (const file of found) {
    const source = await readFile(file, "utf8");
    assert.match(
      source,
      /if \(!E2E_ENABLED\) notFound\(\);/,
      `${path.relative(ROOT, file)} renders without the harness flag`,
    );
  }
});
