import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * Which code lets a signed-in reader's browser keep an answer (`apiRoute`'s
 * `browserCache`, src/server/api/route.ts).
 *
 * Only a read that holds nothing of the reader's may. The most liked lists
 * and the public gallery once did, and were right to while their like marks
 * were only drawn; once the cards' hearts could be pressed, a copy from
 * before a like drew the heart empty, and `POST /api/v1/likes`, which flips,
 * turned the next press into an unlike. Nothing in a route says whether its
 * answer carries such a mark, so the files allowed to say `browserCache` are
 * named here, each one read for it: a new one is added after checking that
 * its answer carries no like, follow or other mark the page lets the reader
 * change.
 *
 * Every source file is read, not only `route.ts`: some routes are built by a
 * factory elsewhere (`features/lists/server/api/collection.ts`,
 * `features/connections/server/api/social.ts`), and the option can be written
 * as a property, a shorthand or a method. Comments are left out, so saying
 * why a route has none is not having one.
 */
const ALLOWED = [
  // How many results each search tab holds: numbers, the same for everybody.
  "src/app/api/v1/search/counts/route.ts",
];

/** Where the option is defined and applied, not used. */
const DEFINED_IN = "src/server/api/route.ts";

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(file);
      return /\.tsx?$/.test(entry.name) ? [file] : [];
    }),
  );
  return nested.flat();
}

/**
 * The source without its comments. Block comments whole; a line comment from
 * its `//` on, unless the slashes follow a colon or a quote, as in a URL.
 */
function withoutComments(source: string) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

test("only reads that carry nothing of the reader's are kept by a signed-in browser", async () => {
  const kept: string[] = [];
  for (const file of await sourceFiles(path.join(process.cwd(), "src"))) {
    const name = path.relative(process.cwd(), file).split(path.sep).join("/");
    if (name === DEFINED_IN) continue;
    const source = withoutComments(await readFile(file, "utf8"));
    if (/\bbrowserCache\b/.test(source)) kept.push(name);
  }
  assert.deepEqual(
    kept.sort(),
    [...ALLOWED].sort(),
    "Code that sets browserCache keeps a signed-in reader's answer. Allow it here only if that answer carries no mark the reader can change.",
  );
});

test("the comment stripping keeps code and drops comments", () => {
  assert.match(withoutComments("const a = { browserCache };"), /browserCache/);
  assert.match(
    withoutComments("browserCache() { return 60; }"),
    /browserCache/,
  );
  assert.doesNotMatch(
    withoutComments("// no browserCache here\n/* nor browserCache */"),
    /browserCache/,
  );
  assert.match(
    withoutComments('fetch("https://x"); browserCache: () => 1'),
    /browserCache/,
  );
});
