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

/** What follows the statement at `index`, past blank lines and line comments. */
function nextStatement(source: string, index: number) {
  const end = /;\r?\n/g;
  end.lastIndex = index;
  let rest = end.exec(source) ? source.slice(end.lastIndex) : "";
  for (;;) {
    rest = rest.trimStart();
    if (!rest.startsWith("//")) return rest;
    rest = rest.slice(rest.indexOf("\n") + 1);
  }
}

/**
 * The Arcade specs make accounts and then change them (a publisher on the
 * allowlist, a moderator, a player under the age floor, the owner of the
 * fixture app), and a refusal in one of those steps used to leave the
 * account in the test database. So the statement right after an account is
 * made either opens the `try` that deletes it, or puts it on a list that a
 * teardown deletes.
 */
test("the Arcade specs delete every account they make, even when the next step fails", async () => {
  const files = (await specs(path.join(process.cwd(), "tests/e2e"))).filter(
    (file) => path.basename(file).startsWith("arcade"),
  );
  assert.ok(files.length >= 4, "the Arcade specs and their fixture moved");
  const leaks: string[] = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const where = (index: number) =>
      `${path.relative(process.cwd(), file)}:${source.slice(0, index).split("\n").length}`;
    for (const made of source.matchAll(
      /\b(?:const|let)\s+(\w+)\s*=\s*await\s+(?:createAccount|createPublisher|createModerator|createYoungAccount)\(/g,
    )) {
      const rest = nextStatement(source, made.index);
      const tracked = new RegExp(String.raw`^\w+\.push\([^)]*\b${made[1]}\b`);
      if (!rest.startsWith("try {") && !tracked.test(rest))
        leaks.push(`${where(made.index)} ${made[1]}`);
    }
    // An account made by hand, the way the young player is.
    for (const made of source.matchAll(/insert into uloggd_auth\."user"/g))
      if (!nextStatement(source, made.index).startsWith("try {"))
        leaks.push(`${where(made.index)} a hand-made account`);
  }
  assert.deepEqual(
    leaks,
    [],
    "follow each with try { ... } catch (error) { await destroyAccount(account); throw error; }, or push it onto the list a finally or afterEach deletes",
  );
});

/**
 * Games seeded for the directory's pages stay listed until removed, and
 * every later search of the directory would find them. So the statement
 * right after they are seeded opens the `try` whose `finally` removes them.
 */
test("the Arcade specs remove the directory games they seed, even when a step fails", async () => {
  const files = (await specs(path.join(process.cwd(), "tests/e2e"))).filter(
    (file) => path.basename(file).startsWith("arcade"),
  );
  const leaks: string[] = [];
  let seeds = 0;
  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const made of source.matchAll(
      /\b(?:const|let)\s+(\w+)\s*=\s*await\s+seedDirectoryGames\(/g,
    )) {
      seeds += 1;
      const rest = nextStatement(source, made.index);
      const removed = new RegExp(
        String.raw`\}\s*finally\s*\{\s*await\s+${made[1]}\.remove\(\);`,
      );
      if (!rest.startsWith("try {") || !removed.test(rest))
        leaks.push(
          `${path.relative(process.cwd(), file)}:${source.slice(0, made.index).split("\n").length} ${made[1]}`,
        );
    }
  }
  assert.ok(seeds > 0, "the directory spec and its seeded games moved");
  assert.deepEqual(
    leaks,
    [],
    "follow each with try { ... } finally { await seeded.remove(); }",
  );
});
