import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * How the end-to-end specs delete the accounts they made.
 *
 * One at a time. Accounts in one spec usually know each other: one liked,
 * followed or answered another, so they share notifications, likes and
 * follows. Deleting two of them at once runs two cascades over those shared
 * rows in different orders, and PostgreSQL ends one of them with "deadlock
 * detected". The api-v1 feed teardown did that in 6 of 9 runs, and every
 * failure left fixture accounts behind in the test database.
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

test("no spec deletes its accounts at the same moment", async () => {
  const parallel: string[] = [];
  for (const file of await specs(path.join(process.cwd(), "tests/e2e"))) {
    const source = await readFile(file, "utf8");
    // A Promise.all (or allSettled) whose argument, up to the end of the
    // statement, deletes an account; or a map that starts every delete at once.
    if (
      /Promise\.all(?:Settled)?\([^;]*?\bdestroyAccount\b/.test(source) ||
      /\.map\(\s*(?:destroyAccount\b|\(?\w*\)?\s*=>\s*destroyAccount\()/.test(
        source,
      )
    )
      parallel.push(path.relative(process.cwd(), file));
  }
  assert.deepEqual(
    parallel,
    [],
    "delete them one after another: for (const account of accounts) await destroyAccount(account)",
  );
});
