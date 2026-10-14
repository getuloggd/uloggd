import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * How the end-to-end specs wait for something to appear.
 *
 * `locator.isVisible()` and `isHidden()` look once and answer at once: the
 * `timeout` they still accept is ignored (Playwright's own types mark it
 * deprecated). The Arcade specs once wrote `isVisible({ timeout })` to wait
 * for the first-play notice, looked before the launch had answered, never
 * pressed it, and so failed every test that launched a game. A wait is an
 * `expect(...).toBeVisible()`, or a wait for whatever decides it.
 */
async function specs(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return specs(file);
      return entry.name.endsWith(".ts") ? [file] : [];
    }),
  );
  return nested.flat();
}

test("no spec counts on a timeout that isVisible or isHidden ignores", async () => {
  const ignored: string[] = [];
  for (const file of await specs(path.join(process.cwd(), "tests/e2e"))) {
    const source = await readFile(file, "utf8");
    for (const found of source.matchAll(
      /\.is(?:Visible|Hidden)\(\s*\{[^}]*\btimeout\b/g,
    ))
      ignored.push(
        `${path.relative(process.cwd(), file)}:${source.slice(0, found.index).split("\n").length}`,
      );
  }
  assert.deepEqual(
    ignored,
    [],
    "isVisible and isHidden never wait: use expect(locator).toBeVisible({ timeout }) or wait for what decides it",
  );
});
