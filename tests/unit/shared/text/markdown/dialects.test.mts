import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { AWARD_LIMITS, parseAward } from "@/features/awards/awards";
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
  // Strikethrough in every dialect (owner decision, 2026-10-24): the
  // compact ones read GitHub's `~~x~~` alone, not the rest of GFM.
  assert.deepEqual(marks("comment"), [
    "bold",
    "code",
    "italic",
    "spoiler",
    "strike",
  ]);
  assert.deepEqual(marks("note"), marks("comment"));
  assert.deepEqual(marks("caption"), ["bold", "code", "italic", "strike"]);
  assert.deepEqual(marks("bio"), ["bold", "italic", "strike"]);
  assert.deepEqual(marks("thought"), ["bold", "italic", "strike"]);
  for (const name of DIALECT_NAMES)
    assert.equal(dialectHas(name, "strike"), true, name);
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
  // And every form that writes one, a compact field in the note dialect
  // with its field's limit (phase 3): the journey's day and an entry's edit
  // (PATCH journal/entries, both reading the note from `FormData`) and a
  // session's close (PATCH journal/sessions, no form).
  for (const { path, id, field, named } of [
    {
      path: "src/features/journal/components/journey-day-editor.tsx",
      id: 'id="diary-note"',
      field: "entry",
      named: true,
    },
    {
      path: "src/features/activity/components/activity-entry-actions.tsx",
      id: "id={`entry-note-${id}`}",
      field: "entry",
      named: true,
    },
    {
      path: "src/features/play/components/play-session-bar.tsx",
      id: 'id="play-close-note"',
      field: "session",
      named: false,
    },
  ]) {
    const text = await source(path);
    const fields = [...text.matchAll(/<CompactField\b[\s\S]*?\/>/g)]
      .map(([element]) => element)
      .filter((element) => element.includes(id));
    assert.equal(fields.length, 1, `${path} writes its note in a CompactField`);
    assert.match(fields[0], /\bdialect="note"/, path);
    assert.match(
      fields[0],
      new RegExp(
        String.raw`\bmaxLength=\{dialectLimit\("note", "${field}"\) \?\? undefined\}`,
      ),
      path,
    );
    if (named) assert.match(fields[0], /\bname="note"/, path);
    assert.doesNotMatch(text, /<textarea\b/, `${path} keeps a plain textarea`);
  }
  // A dialect with a limit per field has none of its own.
  assert.equal(dialectLimit("caption"), null);
  assert.equal(dialectLimit("note"), null);
  assert.equal(dialectLimit("comment", "anything"), COMMENT_MAX_CHARACTERS);
});

/**
 * The body of a SQL function as the latest migration that defines it, in
 * either quoting the migrations use (`$$` or `$function$`).
 */
async function latestFunction(name: string) {
  const files = (await readdir(new URL("db/migrations/", root)))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const pattern = new RegExp(
    String.raw`CREATE OR REPLACE FUNCTION ${name.replace(".", "\\.")}\([\s\S]*?\$(\w*)\$([\s\S]*?)\$\1\$`,
    "g",
  );
  let body: string | undefined;
  for (const file of files)
    for (const match of (await source(`db/migrations/${file}`)).matchAll(
      pattern,
    ))
      body = match[2];
  assert.ok(body, `${name} is defined in db/migrations`);
  return body;
}

test("each caption field's limit is its database's, and its routes count it alike", async () => {
  // Phase 3 (docs/architecture/rich-text.md, section 7): code points of the
  // trimmed text, as PostgreSQL's char_length of the stored text counts it.
  assert.equal(DIALECTS.caption.limit.unit, "codePoints");
  assert.equal(DIALECTS.caption.limit.measured, "trimmed");
  assert.deepEqual(Object.keys(DIALECTS.caption.limit.max ?? {}).sort(), [
    "aspect",
    "awardCategory",
    "awardRules",
    "listDescription",
    "listItem",
    "shot",
  ]);
  const limit = (field: string) => written(dialectLimit("caption", field));
  const baseline = "db/baseline/0200_postgresql_baseline.sql";

  // A shot's or a clip's description: the column and its check, the API's
  // two ways in, the website's upload and the edit.
  await holds(
    baseline,
    String.raw`CREATE TABLE public\.screenshots \([^;]*\n    description character varying\(${limit("shot")}\),`,
  );
  await holds(
    baseline,
    String.raw`screenshots_description_check CHECK \(\(\(description IS NULL\) OR \(\(char_length\(TRIM\(BOTH FROM description\)\) >= 1\) AND \(char_length\(TRIM\(BOTH FROM description\)\) <= ${limit("shot")}\)\)\)\)`,
  );
  await holds(
    "src/app/api/v1/screenshots/route.ts",
    String.raw`const MAX_DESCRIPTION = ${limit("shot")};\r?\nconst codePoints = \(text: string\) => \[\.\.\.text\]\.length;`,
  );
  assert.equal(
    (await source("src/app/api/v1/screenshots/route.ts")).match(
      /codePoints\(description\) > MAX_DESCRIPTION/g,
    )?.length,
    2,
  );
  await holds(
    "src/app/api/screenshots/route.ts",
    String.raw`const maxDescription = ${limit("shot")};[\s\S]*\[\.\.\.description\]\.length <= maxDescription`,
  );
  await holds(
    "src/app/api/v1/screenshots/[id]/route.ts",
    String.raw`optionalTrimmedText\(body, "description", ${limit("shot")}\)`,
  );

  // A review aspect's note: create_review and update_review, untrimmed
  // there, so the route trims before it counts and sends.
  for (const name of ["public.create_review", "public.update_review"])
    assert.match(
      await latestFunction(name),
      new RegExp(
        String.raw`char_length\(coalesce\(aspect ->> 'note', ''\)\) > ${limit("aspect")}`,
      ),
      name,
    );
  await holds(
    "src/features/reviews/server/api/aspects.ts",
    String.raw`const NOTE_MAX = ${limit("aspect")};`,
  );
  await holds(
    "src/features/reviews/server/api/aspects.ts",
    String.raw`row\.note\.trim\(\)[\s\S]*codePoints\(note\) > NOTE_MAX`,
  );

  // A list's description: the column, both functions and both routes.
  await holds(
    baseline,
    String.raw`CREATE TABLE public\.game_lists \([^;]*\n    description character varying\(${limit("listDescription")}\),`,
  );
  for (const name of ["public.create_game_list", "public.update_game_list"])
    assert.match(
      await latestFunction(name),
      new RegExp(
        String.raw`char_length\(trim\(coalesce\(list_description, ''\)\)\) > ${limit("listDescription")}`,
      ),
      name,
    );
  for (const route of [
    "src/app/api/v1/lists/route.ts",
    "src/app/api/v1/lists/[id]/route.ts",
  ])
    await holds(
      route,
      String.raw`optionalTrimmedText\(body, "description", ${limit("listDescription")}\)`,
    );

  // A list item's note.
  await holds(
    baseline,
    String.raw`CREATE TABLE public\.game_list_items \([^;]*\n    note character varying\(${limit("listItem")}\),`,
  );
  assert.match(
    await latestFunction("public.set_list_item_note"),
    new RegExp(
      String.raw`char_length\(trim\(coalesce\(item_note, ''\)\)\) > ${limit("listItem")}`,
    ),
  );
  await holds(
    "src/app/api/v1/lists/[id]/items/[item_id]/route.ts",
    String.raw`optionalTrimmedText\(body, "note", ${limit("listItem")}\)`,
  );

  // An award's rules, held by the table's check, and a category's
  // description, held by the parser alone.
  assert.equal(dialectLimit("caption", "awardRules"), AWARD_LIMITS.rules);
  assert.equal(
    dialectLimit("caption", "awardCategory"),
    AWARD_LIMITS.categoryDescription,
  );
  await holds(
    baseline,
    String.raw`game_awards_rules_check CHECK \(\(char_length\(rules\) <= ${limit("awardRules")}\)\)`,
  );
});

test("an award's parser counts its caption fields as the dialect does", () => {
  const edition = (rules: string, description: string) => ({
    name: "Prêmios",
    year: 2026,
    mode: "PERSONAL",
    rules,
    source: "CATALOG",
    source_list_id: null,
    visibility: "PUBLIC",
    status: "DRAFT",
    categories: [
      {
        id: "00000000-0000-4000-8000-0000000000a1",
        name: "Jogo do ano",
        description,
        max_nominees: 5,
        nominees: [],
        winner: null,
      },
    ],
  });
  const emoji = "\u{1F3C6}";
  for (const [field, max] of [
    ["awardRules", AWARD_LIMITS.rules],
    ["awardCategory", AWARD_LIMITS.categoryDescription],
  ] as const) {
    const fits = ` ${emoji.repeat(max)}\n`;
    const over = `${emoji.repeat(max)}a`;
    assert.equal(measureText("caption", fits), max, field);
    assert.equal(measureText("caption", over), max + 1, field);
    const doc = (text: string) =>
      field === "awardRules" ? edition(text, "") : edition("", text);
    // Stored trimmed, an emoji counted once.
    const parsed = parseAward(doc(fits));
    assert.equal(
      field === "awardRules" ? parsed.rules : parsed.categories[0].description,
      emoji.repeat(max),
      field,
    );
    assert.throws(() => parseAward(doc(over)), field);
  }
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
  // A caption, as its database counts it: without the whitespace around, in
  // code points.
  assert.equal(measureText("caption", "\n 😀😀 \n"), 2);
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
