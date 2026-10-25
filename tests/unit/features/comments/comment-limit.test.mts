import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import {
  sourceDocument,
  sourceJSON,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import { allowsLength, fitText } from "@/components/shared/rich-text/length";
import {
  COMMENT_MAX_CHARACTERS,
  commentCharacterCount,
  isValidCommentBody,
  normalizeCommentBody,
} from "@/features/comments/comments";
import { dialectLimit, measureText } from "@/shared/text/markdown/dialects";

/**
 * A comment's limit, as the editor counts it and as the routes refuse it
 * (docs/architecture/rich-text.md, phase 2): 500 code points of the text
 * `normalizeCommentBody` leaves, line endings as `\n` and no spaces, tabs or
 * line breaks around it. The counter (`measureText`), the editor's refusal
 * (`SourceInput`, over the lines the field holds) and the textarea's cut
 * (`fitText`) must agree with the check the forms run before sending
 * (`isValidCommentBody`), with the comment routes and with the database's
 * `normalize_comment_body`, which the routes hand the text to. Held on the
 * texts where counting goes wrong: emoji (two UTF-16 units, or several code
 * points joined), combining marks, and whitespace at the ends.
 */

const ROOT = process.cwd();

/** Invisible characters, named rather than pasted. */
const NBSP = String.fromCodePoint(0xa0);
const ACUTE = String.fromCodePoint(0x301);
const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x3000);

/** One unit of text each, repeated up to the limit below. */
const UNITS = [
  "a",
  "🎮", // one code point, two UTF-16 units
  "👨‍👩‍👧‍👦", // seven code points joined into one emoji
  "🇧🇷", // two regional indicators
  "❤️", // a heart and its variation selector
  "1️⃣", // a keycap: three code points
  `e${ACUTE}`, // e and a combining acute accent
  "é", // the same letter precomposed
  NBSP, // a no-break space, which nobody trims
];

/** Texts with something at their ends or in their line endings. */
const EDGES = [
  ...UNITS.map((unit) => `jogo ${unit}`),
  "  espaços em volta  ",
  "texto \n\n",
  "\r\nlinha\r\n",
  "\ttab\t",
  `${NBSP}no-break${NBSP}`,
  `${IDEOGRAPHIC_SPACE}espaço ideográfico${IDEOGRAPHIC_SPACE}`,
  "**negrito**, `código` e ||spoiler||",
  "- um\n- dois\n\n```\nx\n```",
  "",
  " \n\t ",
];

/** The count the routes and the database reach, as the forms run it. */
const routeCount = (text: string) =>
  commentCharacterCount(normalizeCommentBody(text));

/** The text the comment field holds once it has loaded `text`. */
const SCHEMA = getSchema(sourceDocument(true));
const fieldText = (text: string) =>
  sourceText(SCHEMA.nodeFromJSON(sourceJSON(text)));

test("the counter counts what the routes count", () => {
  assert.equal(dialectLimit("comment"), COMMENT_MAX_CHARACTERS);
  for (const text of EDGES) {
    const label = JSON.stringify(text);
    // The counter under the field.
    assert.equal(measureText("comment", text), routeCount(text), label);
    // The editor's limit, measured on the document it loaded.
    assert.equal(
      measureText("comment", fieldText(text)),
      routeCount(text),
      label,
    );
  }
});

test("what the editor lets through the routes take, and one more they refuse", () => {
  for (const unit of UNITS) {
    const label = JSON.stringify(unit);
    // The textarea's cut of a long paste, between whole code points, and
    // counted alike by all (a no-break space at the end stays: the
    // database trims only spaces, tabs and line breaks).
    const atLimit = fitText("comment", `x${unit.repeat(600)}`, 500);
    assert.doesNotMatch(atLimit, /[\uD800-\uDBFF]$/, label);
    assert.equal(measureText("comment", atLimit), 500, label);
    assert.equal(routeCount(atLimit), 500, label);
    assert.equal(isValidCommentBody(atLimit), true, label);
    // The route's own check: at most 2000 UTF-16 units of what is sent.
    assert.ok(normalizeCommentBody(atLimit).length <= 2000, label);
    // Whitespace after it is not counted by anyone.
    assert.equal(measureText("comment", `${atLimit}  \n\t`), 500, label);
    assert.equal(isValidCommentBody(`${atLimit}  \n\t`), true, label);
    // One more code point is refused by the editor and by the routes.
    const over = `${atLimit}x`;
    assert.equal(measureText("comment", over), 501, label);
    assert.equal(allowsLength(500, 501, 500), false, label);
    assert.equal(isValidCommentBody(over), false, label);
  }
  // The emoji are counted by code point, not by what one sees: 500 game
  // controllers fit, 500 families of four do not (seven code points each).
  assert.equal(measureText("comment", "🎮".repeat(500)), 500);
  assert.equal(measureText("comment", "👨‍👩‍👧‍👦".repeat(72)), 504);
});

async function read(file: string) {
  return readFile(path.join(ROOT, file), "utf8");
}

test("the routes hand the text to the database's check, which counts the same", async () => {
  // Both comment routes take at most 2000 UTF-16 units and leave the rest
  // to the database: 500 code points are at most 1000 units.
  for (const route of [
    "src/app/api/v1/comments/route.ts",
    "src/app/api/v1/comments/[id]/route.ts",
  ])
    assert.match(
      await read(route),
      /optionalText\(body, "body", 2000\)/,
      route,
    );
  assert.ok(2 * COMMENT_MAX_CHARACTERS <= 2000);
  // The database: line endings as `\n`, spaces, tabs and line breaks
  // trimmed, then 1 to 500 code points, as `normalizeCommentBody` and
  // `commentCharacterCount`. No migration redefines it.
  const baseline = await read("db/baseline/0200_postgresql_baseline.sql");
  const body =
    /CREATE FUNCTION public\.normalize_comment_body\(comment_body text\)[\s\S]*?\$\$;/.exec(
      baseline,
    )?.[0] ?? "";
  assert.match(
    body,
    /replace\(\s*replace\(coalesce\(comment_body, ''\), chr\(13\) \|\| chr\(10\), chr\(10\)\),\s*chr\(13\),\s*chr\(10\)\s*\)/,
  );
  assert.match(body, /btrim\(clean_body, E' \\t\\n\\r'\)/);
  assert.match(
    body,
    new RegExp(
      `char_length\\(clean_body\\) not between 1 and ${COMMENT_MAX_CHARACTERS}`,
    ),
  );
  for (const name of await readdir(path.join(ROOT, "db/migrations")))
    assert.doesNotMatch(
      await read(`db/migrations/${name}`),
      /FUNCTION public\.normalize_comment_body\(/,
      name,
    );
});
