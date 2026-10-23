import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  FIELDS,
  checkText,
} from "../../../../scripts/maintenance/check-rich-text-roundtrip.mts";
import { FIELDS as AUDITED } from "../../../../scripts/maintenance/audit-rich-text.mts";
import { DIALECT_NAMES } from "../../../../src/shared/text/markdown/dialects";
import { RICH_TEXT_CORPUS } from "../../shared/text/markdown/corpus.mts";

/**
 * The data check of the rich text codec (docs/architecture/rich-text.md,
 * section 2, "Tests", item 7): every stored text of a local copy through
 * the lossless and edit-equivalence checks, counted, never printed.
 */

test("it reads every text an editor will write, each in its dialect", () => {
  const names = FIELDS.map((field) => field.name);
  for (const name of [
    "reviews.content",
    "profiles.drawer",
    "profile_layouts.draft text blocks",
    "profile_layouts.published text blocks",
    "diary_entries.note",
    ...AUDITED.map((field) => field.name),
  ])
    assert.ok(names.includes(name), name);
  for (const field of FIELDS)
    assert.ok(DIALECT_NAMES.includes(field.dialect), field.name);
});

test("the corpus passes every check", () => {
  for (const entry of RICH_TEXT_CORPUS)
    assert.deepEqual(
      { ...checkText(entry.text, entry.dialect), sources: 0 },
      {
        lossless: false,
        saved: false,
        drawn: false,
        parsed: false,
        stable: false,
        sources: 0,
      },
      `${entry.dialect}: ${JSON.stringify(entry.text)}`,
    );
  // Source atoms are counted.
  assert.equal(checkText("| a |\n|---|\n| 1 |", "review").sources, 1);
});

test("it reads a local copy only, and prints counts only", async () => {
  const source = await readFile(
    new URL(
      "../../../../scripts/maintenance/check-rich-text-roundtrip.mts",
      import.meta.url,
    ),
    "utf8",
  );
  // The test environment's guard, then the audit's refusal of any host that
  // is not this machine, before connecting; read only.
  const guard = source.indexOf("loadTestEnvironment({ requireFlag: true })");
  const local = source.indexOf("localDatabase(");
  const connect = source.indexOf("client.connect()");
  assert.ok(guard > 0 && local > guard && connect > local);
  assert.match(source, /begin transaction read only/);
  // What is printed: labels and counts, never the stored text or an error
  // that could quote it.
  for (const line of source.match(/console\.(?:log|error)\([^;]*;/g) ?? [])
    for (const [, value] of line.matchAll(/\$\{([^}]*)\}/g))
      assert.doesNotMatch(value, /\bwritten\b|\btext\b/, line);
});
