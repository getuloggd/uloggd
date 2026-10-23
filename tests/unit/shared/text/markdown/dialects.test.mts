import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  COMMENT_MAX_CHARACTERS,
  commentCharacterCount,
  normalizeCommentBody,
} from "@/features/comments/comments";
import { LAYOUT_LIMITS } from "@/features/profile/layout/profile-layout";
import { PROFILE_TEXT_LIMITS } from "@/features/settings/profile-types";
import {
  DIALECT_NAMES,
  DIALECTS,
  dialectHas,
  dialectLimit,
  measureText,
  usesProtocol,
} from "@/shared/text/markdown/dialects";

/**
 * The dialects (docs/architecture/rich-text.md, section 3): what each
 * surface holds, and its limit. `src/shared` cannot import the features
 * that own the limits, so the numbers are written there and this reads each
 * one's source: a limit that moves without the dialect fails here.
 */

const root = new URL("../../../../../", import.meta.url);
const source = (path: string) => readFile(new URL(path, root), "utf8");
/** Whether a file still says what a pattern says (without printing it). */
async function holds(path: string, pattern: string) {
  assert.ok(
    new RegExp(pattern).test(await source(path)),
    `${path} no longer reads /${pattern}/`,
  );
}
/** A number as code may write it: `10000` or `10_000`. */
const written = (value: number | null) =>
  String(value).replace(/\B(?=(\d{3})+$)/g, "_?");

test("every dialect is whole: an item with its list, a summary with its box", () => {
  for (const name of DIALECT_NAMES) {
    const dialect = DIALECTS[name];
    assert.equal(dialect.name, name);
    const has = (type: Parameters<typeof dialectHas>[1]) =>
      dialectHas(name, type);
    assert.equal(
      has("listItem"),
      has("bulletList") || has("orderedList"),
      name,
    );
    assert.equal(has("bulletList"), has("orderedList"), name);
    assert.equal(has("taskItem"), has("taskList"), name);
    assert.equal(has("detailsSummary"), has("details"), name);
    // Anything outside a dialect is kept as source, so every dialect can.
    assert.ok(has("paragraph") && has("sourceInline"), name);
    // Underline is not Markdown.
    assert.equal(has("underline" as never), false, name);
    // The compact renderer reads no GFM and switches constructs off; the
    // full ones read what their plugins read.
    if (dialect.renderer === "compact") {
      assert.equal(dialect.gfm, false, name);
      assert.ok(dialect.disabledConstructs.includes("htmlFlow"), name);
    } else {
      assert.equal(dialect.gfm, true, name);
      assert.deepEqual(dialect.disabledConstructs, [], name);
    }
    assert.equal(dialect.multiline, dialect.enter !== "submit", name);
  }
});

test("the dialects hold what section 3 gives them", () => {
  const marks = (name: (typeof DIALECT_NAMES)[number]) =>
    [...DIALECTS[name].marks].sort();
  assert.deepEqual(marks("review"), [
    "bold",
    "code",
    "italic",
    "link",
    "spoiler",
    "strike",
  ]);
  assert.deepEqual(marks("showcase"), marks("review"));
  assert.deepEqual(marks("comment"), ["bold", "code", "italic", "spoiler"]);
  assert.deepEqual(marks("note"), marks("comment"));
  assert.deepEqual(marks("caption"), ["bold", "code", "italic"]);
  assert.deepEqual(marks("bio"), ["bold", "italic"]);
  assert.deepEqual(marks("thought"), ["bold", "italic"]);
  // The caption is the comment without spoilers; the note keeps the set.
  assert.deepEqual(DIALECTS.caption.blocks, DIALECTS.comment.blocks);
  assert.deepEqual(DIALECTS.caption.inline, DIALECTS.comment.inline);
  // Only the showcase has games, callouts, boxes, regions, checklists, rules
  // and sized pictures; the review has pictures without a size.
  for (const type of [
    "gameEmbed",
    "callout",
    "details",
    "region",
    "taskList",
    "horizontalRule",
  ] as const)
    for (const name of DIALECT_NAMES)
      assert.equal(dialectHas(name, type), name === "showcase", type);
  assert.equal(DIALECTS.showcase.imageSize, true);
  assert.equal(DIALECTS.review.imageSize, false);
  for (const name of ["comment", "caption", "note", "bio", "thought"] as const)
    assert.equal(dialectHas(name, "image"), false, name);
  // The thought is one line: no break.
  assert.equal(dialectHas("thought", "hardBreak"), false);
  assert.equal(dialectHas("bio", "hardBreak"), true);
  // Enter (owner decision, 2026-10-22).
  assert.equal(DIALECTS.comment.enter, "send");
  assert.equal(DIALECTS.thought.enter, "submit");
  assert.equal(DIALECTS.review.enter, "paragraph");
  assert.equal(DIALECTS.showcase.enter, "paragraph");
});

test("the bio and the thought read no list or code; comments read no HTML", () => {
  for (const name of ["bio", "thought"] as const)
    for (const construct of ["list", "codeFenced", "codeText"])
      assert.ok(
        DIALECTS[name].disabledConstructs.includes(construct),
        `${name} ${construct}`,
      );
  for (const name of ["comment", "caption"] as const) {
    assert.deepEqual(
      [...DIALECTS[name].disabledConstructs].sort(),
      [
        "autolink",
        "blockQuote",
        "codeIndented",
        "definition",
        "headingAtx",
        "htmlFlow",
        "htmlText",
        "labelStartImage",
        "labelStartLink",
        "setextUnderline",
        "thematicBreak",
      ],
      name,
    );
  }
});

test("the limits are the ones their owners enforce", async () => {
  // Comments: the form, the routes and the database share the constant.
  assert.equal(DIALECTS.comment.limit.max, COMMENT_MAX_CHARACTERS);
  // Bio and thought: the profile's table, held to the route and the
  // database by profile-limits.test.
  assert.equal(DIALECTS.bio.limit.max, PROFILE_TEXT_LIMITS.bio);
  assert.equal(DIALECTS.thought.limit.max, PROFILE_TEXT_LIMITS.thought);
  // The studio's text block.
  assert.equal(dialectLimit("showcase", "studio"), LAYOUT_LIMITS.textBody);
  // The settings drawer, as the profile route refuses it.
  await holds(
    "src/app/api/v1/profile/route.ts",
    String.raw`optionalText\(body, "drawer", ${written(dialectLimit("showcase", "drawer"))}\)`,
  );
  // A review, as both review routes refuse it.
  for (const route of [
    "src/app/api/v1/reviews/route.ts",
    "src/app/api/v1/reviews/[id]/route.ts",
  ])
    await holds(
      route,
      String.raw`optionalText\(body, "content", ${written(dialectLimit("review"))}\)`,
    );
  // A journal entry's note, as the table's column and check hold it, and a
  // play session's: `close_play_session` writes it into that same column.
  for (const field of ["entry", "session"]) {
    const limit = written(dialectLimit("note", field));
    await holds(
      "db/baseline/0200_postgresql_baseline.sql",
      String.raw`CREATE TABLE public\.diary_entries \([^;]*\n    note character varying\(${limit}\),`,
    );
    await holds(
      "db/baseline/0200_postgresql_baseline.sql",
      String.raw`diary_entries_note_check CHECK \(\(\(note IS NULL\) OR \(char_length\(\(note\)::text\) <= ${limit}\)\)\)`,
    );
  }
  for (const path of [
    "db/baseline/0200_postgresql_baseline.sql",
    "db/migrations/0102_domain_authorization.sql",
  ])
    await holds(
      path,
      String.raw`FUNCTION public\.close_play_session\([^)]*session_note text[\s\S]*?update public\.diary_entries[\s\S]*?note = coalesce\(nullif\(trim\(coalesce\(session_note, ''\)\), ''\), note\)`,
    );
  // And as the session's route refuses it.
  await holds(
    "src/app/api/v1/journal/sessions/[id]/route.ts",
    String.raw`optionalText\(body, "note", ${written(dialectLimit("note", "session"))}\)`,
  );
  // And every form that writes one: the journey's day, an entry's edit
  // (PATCH journal/entries) and a session's close (PATCH journal/sessions).
  await holds(
    "src/features/journal/components/journey-day-editor.tsx",
    String.raw`id="diary-note"[\s\S]{0,200}maxLength=\{${written(dialectLimit("note", "entry"))}\}`,
  );
  await holds(
    "src/features/activity/components/activity-entry-actions.tsx",
    String.raw`name="note"\s+maxLength=\{${written(dialectLimit("note", "entry"))}\}`,
  );
  await holds(
    "src/features/play/components/play-session-bar.tsx",
    String.raw`value=\{note\}\s+maxLength=\{${written(dialectLimit("note", "session"))}\}`,
  );
  // Each caption field brings its own.
  assert.equal(dialectLimit("caption"), null);
  assert.equal(dialectLimit("note"), null);
  assert.equal(dialectLimit("comment", "anything"), COMMENT_MAX_CHARACTERS);
});

test("a text is measured as the layer that refuses it measures", () => {
  for (const text of [
    "  oi\r\n\r\n",
    "\n\t😀 emoji é ",
    "a\r\nb\rc",
    " espaço duro ",
    "",
  ])
    assert.equal(
      measureText("comment", text),
      commentCharacterCount(normalizeCommentBody(text)),
      JSON.stringify(text),
    );
  // The profile route: without the spaces around, in code points.
  assert.equal(measureText("bio", "  😀😀  "), 2);
  assert.equal(measureText("thought", " oi "), 2);
  // The API's `.length`: an emoji is two.
  assert.equal(measureText("review", " 😀 "), 4);
  assert.equal(measureText("showcase", "😀"), 2);
});

test("links go to http, https or mailto; pictures to https", () => {
  for (const url of [
    "https://example.com",
    "http://example.com",
    "HTTPS://EXAMPLE.COM",
    "mailto:ana@example.com",
  ])
    assert.ok(usesProtocol(url, ["http", "https", "mailto"]), url);
  for (const url of [
    "javascript:alert(1)",
    "java\nscript:alert(1)",
    " javascript:alert(1)",
    "\u0000javascript:alert(1)",
    "data:text/html,x",
    "vbscript:x",
    "/u/ana",
    "#x",
    "example.com",
    "",
  ])
    assert.equal(usesProtocol(url, ["http", "https", "mailto"]), false, url);
  assert.equal(usesProtocol("http://example.com/a.png", ["https"]), false);
});
