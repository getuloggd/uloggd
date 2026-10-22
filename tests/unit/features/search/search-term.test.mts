import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { containsPattern } from "@/features/search/server/api/contains-pattern";

/**
 * A search term means what was typed, inside `ilike`.
 *
 * `searchTerm` escaped with the replacement "\$&", which JavaScript reads as
 * "$&", the match itself: nothing was escaped, so a `_` in a search of
 * somebody's connections, blocks or follow requests matched any character.
 * The people search went the other way and deleted `%`, `_`, commas and
 * parentheses, a guard for the PostgREST filter string it once built, so
 * "ana_b" looked for "anab". Both now go through `containsPattern`.
 *
 * `ilike` below is PostgreSQL's matching as its manual states it, so the
 * patterns are held to what the database would do with them.
 */
function ilike(value: string, pattern: string) {
  const literal = (character: string) =>
    character.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  let source = "";
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index];
    if (character === "\\") {
      const next = pattern[++index];
      // The database refuses such a pattern outright.
      if (next === undefined)
        throw new Error("LIKE pattern must not end with escape character");
      source += literal(next);
    } else if (character === "%") source += "[\\s\\S]*";
    else if (character === "_") source += "[\\s\\S]";
    else source += literal(character);
  }
  return new RegExp(`^${source}$`, "i").test(value);
}

test("the matcher reads a pattern as the database does", () => {
  // What the broken escape handed the database for "ana_b".
  assert.equal(ilike("anaxb", "%ana_b%"), true);
  assert.equal(ilike("ANA_B", "%ana\\_b%"), true);
  assert.equal(ilike("anaxb", "%ana\\_b%"), false);
  assert.throws(() => ilike("a", "%a\\"));
});

test("a literal underscore no longer matches any character", () => {
  const pattern = containsPattern("ana_b");
  assert.equal(pattern, "%ana\\_b%");
  for (const name of ["ana_b", "the_ana_b_fan", "ANA_B"])
    assert.equal(ilike(name, pattern), true, name);
  for (const name of ["anaxb", "anab", "ana-b"])
    assert.equal(ilike(name, pattern), false, name);
});

test("a percent sign and a backslash mean themselves too", () => {
  const percent = containsPattern("100%");
  assert.equal(ilike("only 100% runs", percent), true);
  assert.equal(ilike("1000 runs", percent), false);
  assert.equal(ilike("100 runs", percent), false);

  const slash = containsPattern("a\\b");
  assert.equal(ilike("a\\b", slash), true);
  assert.equal(ilike("ab", slash), false);

  // A trailing backslash is a character to find, not an escape left open.
  const trailing = containsPattern("end\\");
  assert.equal(ilike("the end\\", trailing), true);
  assert.equal(ilike("the end%", trailing), false);
});

/**
 * `searchTerm` is server-only, so it is read in a child process under the
 * react-server condition, where that import is the empty module.
 */
async function searchTerms(queries: (string | null)[]) {
  const searchModule = pathToFileURL(
    path.join(process.cwd(), "src/features/search/server/api/search.ts"),
  ).href;
  const source = `
    const { searchTerm } = await import(${JSON.stringify(searchModule)});
    const queries = ${JSON.stringify(queries)};
    console.log(JSON.stringify(queries.map((q) => searchTerm(new Request(
      "http://localhost/api/v1/social/blocks" +
        (q === null ? "" : "?q=" + encodeURIComponent(q)))))));
  `;
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--no-warnings",
      "--input-type=module",
      "--eval",
      source,
    ],
    { timeout: 60_000 },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!) as (string | null)[];
}

test("the connections, blocks and follow-requests searches escape what they are given", async () => {
  const [underscore, percent, slash, padded, blank, absent, long] =
    await searchTerms([
      "ana_b",
      "100%",
      "a\\b",
      "  ana  ",
      "   ",
      null,
      "_".repeat(70),
    ]);
  assert.equal(underscore, "%ana\\_b%");
  assert.equal(ilike("anaxb", underscore!), false);
  assert.equal(ilike("ana_b", underscore!), true);
  assert.equal(percent, "%100\\%%");
  assert.equal(slash, "%a\\\\b%");
  assert.equal(padded, "%ana%");
  // Nothing typed is no filter, never a pattern that matches nothing.
  assert.equal(blank, null);
  assert.equal(absent, null);
  // Cut to 60 before escaping, so no escape is ever cut in half.
  assert.equal(long, `%${"\\_".repeat(60)}%`);
});

test("the people search and its count escape instead of deleting", async () => {
  const read = (file: string) =>
    readFile(path.join(process.cwd(), file), "utf8");
  const people = await read("src/app/api/v1/search/people/route.ts");
  assert.doesNotMatch(people, /replace\(\/\[%_/);
  assert.match(people, /query\.length >= 2 \? containsPattern\(query\) : null/);
  // The count beside the people tab builds the same pattern, or a term with
  // a _ in it would count one set of people and list another.
  const counts = await read("src/app/api/v1/search/counts/route.ts");
  assert.match(counts, /\[query \? containsPattern\(query\) : null, CAP\]/);
});
