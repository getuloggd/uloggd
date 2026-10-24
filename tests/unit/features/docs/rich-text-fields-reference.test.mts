import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { RESOURCES, type Text } from "@/features/docs/api-reference.ts";
import {
  DIALECTS,
  dialectLimit,
  type DialectName,
} from "@/shared/text/markdown/dialects.ts";

/**
 * What the reference and the docs pages promise about the fields phase 3 of
 * docs/architecture/rich-text.md made Markdown, held to the code that reads
 * them: each one names its dialect's constructs and its real limit, as the
 * dialect counts it (which the dialects test holds to the routes and the
 * database). The stored text did not change form, so an API client learns
 * it only from the docs; and the reference had said a list's description
 * took 1000 characters and an item's note 500, where the database holds
 * them to 500 and 300, and had given an aspect's note no limit at all.
 * Strikethrough joined them on 2026-10-24, read with two tildes only where
 * GitHub Flavored Markdown takes one too, so the docs say that as well.
 */

const root = new URL("../../../../", import.meta.url);
const read = (file: string) => readFile(new URL(file, root), "utf8");

/** Each page with the index of its language in a `Text`. */
const pages = (slug: string) =>
  [`${slug}.mdx`, `${slug}.en.mdx`, `${slug}.es.mdx`].map(
    (file, lang) => [`content/docs/resources/${file}`, lang] as const,
  );

function endpoint(method: string, path: string) {
  const found = RESOURCES.flatMap((resource) => resource.endpoints).find(
    (entry) => entry.method === method && entry.path === path,
  );
  assert.ok(found, `${method} ${path} is in the reference`);
  return found;
}

function bodyNote(method: string, path: string, name: string) {
  const note = endpoint(method, path).body?.find(
    (param) => param.name === name,
  )?.note;
  assert.ok(note, `${method} ${path} documents ${name}`);
  return note;
}

/** What a writer may use, as each language names it. */
const NAMED: Record<string, Text> = {
  bold: ["negrito", "bold", "negrita"],
  italic: ["itálico", "italic", "cursiva"],
  strike: ["~~riscado~~", "~~strikethrough~~", "~~tachado~~"],
  code: ["código em linha", "inline code", "código en línea"],
  codeBlock: ["blocos de código", "code blocks", "bloques de código"],
  bulletList: ["marcadores", "bullet", "viñetas"],
  orderedList: ["numeradas", "numbered", "numeradas"],
  mention: ["@menções", "@mentions", "@menciones"],
};
/** Structure a writer does not choose: a paragraph, an item, a break, the
 * source atoms that keep what a dialect cannot draw. */
const STRUCTURAL = new Set([
  "paragraph",
  "listItem",
  "hardBreak",
  "sourceBlock",
  "sourceInline",
]);
const drawn = (dialect: DialectName) => {
  const { marks, blocks, inline } = DIALECTS[dialect];
  return [...marks, ...blocks, ...inline].filter(
    (name) => !STRUCTURAL.has(name),
  );
};
/** That a single tilde does not strike, where a GFM reader's would. */
const TWO_TILDES: Text = ["dois tis", "two tildes", "dos virgulillas"];
const CODE_POINTS: Text = [
  "pontos de código",
  "code points",
  "puntos de código",
];

/** That a text names what the dialect draws, and that the rest is text. */
function namesTheDialect(
  text: string,
  dialect: DialectName,
  lang: number,
  where: string,
) {
  for (const construct of drawn(dialect))
    assert.ok(
      text.includes(NAMED[construct][lang]),
      `${construct} in ${where}`,
    );
  // And nothing it does not draw: a caption is not a comment.
  for (const [construct, names] of Object.entries(NAMED))
    if (!drawn(dialect).includes(construct as never))
      assert.ok(!text.includes(names[lang]), `no ${construct} in ${where}`);
  if (drawn(dialect).includes("strike"))
    assert.ok(text.includes(TWO_TILDES[lang]), `two tildes in ${where}`);
  assert.match(text, /\bMarkdown\b/, where);
  assert.match(text, /\bHTML\b/, where);
  assert.match(text, /\bliteral\b/, where);
}

/** That a text gives a limit as the dialect counts it. */
function givesTheLimit(text: string, max: number, lang: number, where: string) {
  assert.match(text, new RegExp(`\\b${max}\\b`), where);
  assert.ok(text.includes(CODE_POINTS[lang]), `code points in ${where}`);
}

test("the docs name exactly what the caption, the bio and the thought draw", () => {
  assert.deepEqual(drawn("caption").sort(), [
    "bold",
    "bulletList",
    "code",
    "codeBlock",
    "italic",
    "mention",
    "orderedList",
    "strike",
  ]);
  assert.deepEqual(drawn("bio").sort(), [
    "bold",
    "italic",
    "mention",
    "strike",
  ]);
  // The thought draws the bio's set on one line.
  assert.deepEqual(drawn("thought").sort(), drawn("bio").sort());
  assert.equal(DIALECTS.thought.multiline, false);
  for (const name of drawn("caption"))
    assert.ok(NAMED[name], `${name} has its words`);
});

/** Each body field of phase 3, its dialect and the limit it is given. */
const FIELDS: [string, string, string, DialectName, string | undefined][] = [
  ["POST", "/api/v1/screenshots", "description", "caption", "shot"],
  ["PATCH", "/api/v1/screenshots/{id}", "description", "caption", "shot"],
  ["POST", "/api/v1/lists", "description", "caption", "listDescription"],
  ["PATCH", "/api/v1/lists/{id}", "description", "caption", "listDescription"],
  [
    "PATCH",
    "/api/v1/lists/{id}/items/{item_id}",
    "note",
    "caption",
    "listItem",
  ],
  ["POST", "/api/v1/reviews", "aspects", "caption", "aspect"],
  ["PATCH", "/api/v1/profile", "bio", "bio", undefined],
  ["PATCH", "/api/v1/profile", "thought", "thought", undefined],
];

test("every field that takes one says it is Markdown, what it draws and its real limit", () => {
  for (const [method, path, name, dialect, field] of FIELDS) {
    const max = dialectLimit(dialect, field);
    assert.ok(max, `${dialect} ${field} has a limit`);
    bodyNote(method, path, name).forEach((text, lang) => {
      const where = `${method} ${path} ${name} [${lang}]`;
      namesTheDialect(text, dialect, lang, where);
      givesTheLimit(text, max, lang, where);
      assert.match(text, /\b400 invalid_request\b/, where);
    });
  }
  // A caption's spoiler bars are text, which a comment's are not.
  for (const text of bodyNote("POST", "/api/v1/screenshots", "description"))
    assert.ok(text.includes("||spoilers||"), text);
  // The thought is one line.
  bodyNote("PATCH", "/api/v1/profile", "thought").forEach((text, lang) =>
    assert.ok(
      text.includes(["quebra de linha", "line break", "salto de línea"][lang]),
      text,
    ),
  );
  // An aspect: how many, and the label's own limit, as the database holds
  // them (create_review and update_review).
  for (const text of bodyNote("POST", "/api/v1/reviews", "aspects")) {
    assert.match(text, /\b8\b/, text);
    assert.match(text, /\b32\b/, text);
    assert.doesNotMatch(text, /\b12\b/, text);
  }
  // A shot's description is taken away by an empty text, and kept by null.
  bodyNote("PATCH", "/api/v1/screenshots/{id}", "description").forEach(
    (text, lang) => {
      assert.ok(text.includes(["vazio", "empty", "vacío"][lang]), text);
      assert.match(text, /\bnull\b/, text);
    },
  );
});

test("an award's rules and categories give their own limits", async () => {
  const rules = dialectLimit("caption", "awardRules")!;
  const category = dialectLimit("caption", "awardCategory")!;
  endpoint("POST", "/api/v1/awards").summary.forEach((text, lang) => {
    const where = `POST /api/v1/awards [${lang}]`;
    namesTheDialect(text, "caption", lang, where);
    givesTheLimit(text, rules, lang, where);
    givesTheLimit(text, category, lang, where);
  });
  for (const [file, lang] of pages("awards")) {
    const page = await read(file);
    namesTheDialect(page, "caption", lang, file);
    givesTheLimit(page, rules, lang, file);
    givesTheLimit(page, category, lang, file);
  }
});

test("a journal note says how it is drawn and counted", async () => {
  const max = dialectLimit("note", "entry")!;
  assert.equal(dialectLimit("note", "session"), max);
  // The note's limit is in UTF-16 units, as its routes count it.
  assert.equal(DIALECTS.note.limit.unit, "utf16");
  for (const [method, path] of [
    ["POST", "/api/v1/journal/entries"],
    ["PATCH", "/api/v1/journal/sessions/{id}"],
  ])
    for (const text of bodyNote(method, path, "note")) {
      assert.match(text, /^Markdown\b/, text);
      assert.match(text, new RegExp(`\\b${max} (unidades )?UTF-16\\b`), text);
      assert.match(text, /\|\|spoilers\|\|/, text);
    }
  for (const [file] of pages("journal")) {
    const page = await read(file);
    assert.match(page, new RegExp(`\\b${max} (unidades )?UTF-16\\b`), file);
    assert.match(page, /\bMarkdown\b/, file);
  }
});

test("the docs pages name each field's dialect and limit", async () => {
  const caption = (field: string) => dialectLimit("caption", field)!;
  const PAGES: [string, DialectName, number[]][] = [
    ["screenshots", "caption", [caption("shot")]],
    ["lists", "caption", [caption("listDescription"), caption("listItem")]],
    ["reviews", "caption", [caption("aspect")]],
    ["profile", "bio", [dialectLimit("bio")!, dialectLimit("thought")!]],
  ];
  for (const [slug, dialect, limits] of PAGES)
    for (const [file, lang] of pages(slug)) {
      const page = await read(file);
      namesTheDialect(page, dialect, lang, file);
      for (const max of limits) givesTheLimit(page, max, lang, file);
    }
});

/** The routes that answer a plain field, found by reading them. */
async function answering(field: string) {
  const found: string[] = [];
  async function walk(directory: string) {
    for (const entry of await readdir(new URL(directory, root), {
      withFileTypes: true,
    })) {
      const path = `${directory}${entry.name}`;
      if (entry.isDirectory()) await walk(`${path}/`);
      else if (
        entry.name === "route.ts" &&
        new RegExp(`\\b${field}: plainTextField\\(`).test(await read(path))
      )
        found.push(
          `/${path}`
            .replace(/^\/src\/app/, "")
            .replace(/\/route\.ts$/, "")
            .replace(/\[(\w+)\]/g, "{$1}"),
        );
    }
  }
  await walk("src/app/api/v1/");
  return found.sort();
}

test("every read that answers the plain words beside a rich field says so", async () => {
  const say = (path: string, field: string) =>
    endpoint("GET", path).summary.forEach((text) =>
      assert.match(text, new RegExp(`\\b${field}\\b`), `${field} in ${path}`),
    );
  // Read from the routes, so a new one cannot go undocumented.
  const descriptions = await answering("description_text");
  assert.deepEqual(descriptions, [
    "/api/v1/profiles/{username}/screenshots",
    "/api/v1/screenshots/{id}",
  ]);
  for (const path of descriptions) say(path, "description_text");
  const bios = await answering("bio_text");
  assert.deepEqual(bios, [
    "/api/v1/discovery/people",
    "/api/v1/profiles/{username}/connections",
    "/api/v1/search/people",
  ]);
  for (const path of bios) say(path, "bio_text");
  // The feed's entries are built in one reader, for every route that reads
  // activity with shots in it.
  assert.match(
    await read("src/features/activity/server/api/activity-read.ts"),
    /contentText: screenshot\s+\? plainTextField\(/,
  );
  for (const path of ["/api/v1/activity", "/api/v1/games/{slug}/activity"])
    say(path, "contentText");
  for (const [file] of pages("people")) {
    const page = await read(file);
    for (const field of ["bio_text", "description_text", "contentText"])
      assert.match(page, new RegExp(`\\b${field}\\b`), `${field} in ${file}`);
  }
  for (const [file] of pages("screenshots"))
    assert.match(await read(file), /\bdescription_text\b/, file);
});
