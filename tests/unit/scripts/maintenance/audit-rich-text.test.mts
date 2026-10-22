import assert from "node:assert/strict";
import test from "node:test";
import {
  FIELDS,
  classifyRow,
  localDatabase,
  type Category,
  type CompactDialect,
} from "../../../../scripts/maintenance/audit-rich-text.mts";

/**
 * The audit of old plain-text rows (docs/architecture/rich-text.md, section
 * 6) counts a row when reading it as its compact dialect would change how it
 * looks, and says why in categories, never in the row's words.
 */

const read = (
  text: string,
  dialect: CompactDialect = "comment",
  mentions = true,
) => [...classifyRow(text, { dialect, mentions })].sort() as Category[];

test("plain text that reads the same as Markdown is not counted", () => {
  for (const text of [
    "Tom & Jerry, 10/10",
    "snake_case_name e 2 * 3",
    "# não é título",
    "> não é citação",
    "[link](https://x.com) e https://x.com e <https://x.com>",
    "<b>negrito?</b> <script>x</script>",
    "---",
    "Valeu @ana! ||spoiler||",
    "linha um\nlinha dois\n\n\n\nlinha três",
    "ana@example.com",
  ])
    assert.deepEqual(read(text), [], text);
});

test("what the compact dialects read is counted, by kind", () => {
  assert.deepEqual(read("muito *bom* e **ótimo**"), ["emphasis"]);
  assert.deepEqual(read("2*3*4"), ["emphasis"]);
  assert.deepEqual(read("use `npm i`"), ["inline code"]);
  assert.deepEqual(read("```\ncódigo\n```"), ["code block"]);
  assert.deepEqual(read("- um\n- dois"), ["list"]);
  assert.deepEqual(read("2024. Que ano"), ["list"]);
  assert.deepEqual(read("\\*literal\\*"), ["escape"]);
  assert.deepEqual(read("fim de linha\\\nseguinte"), ["escape"]);
  assert.deepEqual(read("Tom &amp; Jerry"), ["entity"]);
  assert.deepEqual(read("   recuado"), ["whitespace"]);
  assert.deepEqual(read("um\n   dois"), ["whitespace"]);
  // Indentation inside code is the code's own.
  assert.deepEqual(read("```\n   recuado\n```"), ["code block"]);
});

test("the bio and the thought read emphasis only, and now link mentions", () => {
  for (const dialect of ["bio", "thought"] as const) {
    assert.deepEqual(read("*oi*", dialect, false), ["emphasis"]);
    assert.deepEqual(read("`npm i` e\n- item", dialect, false), []);
    // They never linked a mention; the dialect does.
    assert.deepEqual(read("fã de @ana", dialect, false), ["mention"]);
    assert.deepEqual(read("ana@example.com", dialect, false), []);
  }
  // A comment already linked it: nothing changes.
  assert.deepEqual(read("fã de @ana"), []);
});

test("every field names its dialect and selects one column", () => {
  const names = FIELDS.map((field) => field.name);
  assert.equal(new Set(names).size, names.length);
  for (const field of FIELDS) {
    assert.ok(
      ["comment", "caption", "bio", "thought"].includes(field.dialect),
      field.name,
    );
    assert.match(field.select, /^select [\s\S]+ from public\./, field.name);
    // Read only, and never a row's id or author.
    assert.doesNotMatch(
      field.select,
      /\b(?:insert|update|delete|id|user_id|profile_id)\b/i,
    );
  }
});

test("the audit refuses any database that is not on this machine", () => {
  assert.throws(() => localDatabase(undefined), /No local database/);
  for (const url of [
    "postgres://user:secret@db.example.com:5432/uloggd_test",
    "postgres://uloggd-atlas.squareweb.app/uloggd",
    "postgres://10.0.0.5/uloggd_rehearsal",
  ])
    assert.throws(() => localDatabase(url), /Refusing/, url);
  const local = localDatabase(
    "postgres://postgres:secret@127.0.0.1:5549/legacy_fixture",
  );
  assert.equal(local.label, "127.0.0.1:5549/legacy_fixture");
  // The password never reaches what the script prints.
  assert.doesNotMatch(local.label, /secret/);
});

test("the audit refuses a remote host named in the URL's parameters", () => {
  // pg connects to `host` over the URL's own host; libpq also reads
  // `hostaddr` and lists of hosts.
  for (const url of [
    "postgres://u:p@127.0.0.1:5549/x_test?host=remote.example.net",
    "postgres://u:p@127.0.0.1:5549/x_test?HOST=remote.example.net",
    "postgres://u:p@127.0.0.1:5549/x_test?hostaddr=10.0.0.5",
    "postgres://u:p@127.0.0.1:5549/x_test?host=localhost,remote.example.net",
    "postgres://u:p@127.0.0.1:5549/x_test?host=localhost&host=remote.example.net",
    "postgres://u:p@127.0.0.1:5549/x_test?host=",
  ])
    assert.throws(() => localDatabase(url), /Refusing/, url);
  // A loopback host or port given as a parameter is the one pg uses.
  const local = localDatabase(
    "postgres://u:p@127.0.0.1:5549/x_test?host=localhost&hostaddr=127.0.0.1&port=5550",
  );
  assert.equal(local.label, "localhost:5550/x_test");
});
