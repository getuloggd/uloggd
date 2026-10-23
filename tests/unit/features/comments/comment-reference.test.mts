import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RESOURCES, type Text } from "@/features/docs/api-reference.ts";
import { COMMENT_MAX_CHARACTERS } from "@/features/comments/comments.ts";
import { notificationTitle } from "@/features/notifications/notification-title.ts";
import { DIALECTS } from "@/shared/text/markdown/dialects.ts";

/**
 * What the reference and the docs pages promise about a comment's body,
 * held to the code that reads it. Phase 2 of docs/architecture/rich-text.md
 * made the body Markdown in the comment dialect without changing a byte of
 * what is stored, so an API client learns it only from the docs; and the
 * reference had said "up to 2000 characters" of a body the database holds
 * to 500.
 */

const root = new URL("../../../../", import.meta.url);
const read = (file: string) => readFile(new URL(file, root), "utf8");

/** Each page with the index of its language in a `Text`. */
const pages = (slug: string) =>
  [`${slug}.mdx`, `${slug}.en.mdx`, `${slug}.es.mdx`].map(
    (file, lang) => [`content/docs/resources/${file}`, lang] as const,
  );

function endpoint(slug: string, method: string, path: string) {
  const found = RESOURCES.find(
    (resource) => resource.slug === slug,
  )?.endpoints.find((entry) => entry.method === method && entry.path === path);
  assert.ok(found, `${method} ${path} is in the reference`);
  return found;
}

function bodyNote(method: string, path: string) {
  const note = endpoint("comments", method, path).body?.find(
    (param) => param.name === "body",
  )?.note;
  assert.ok(note, `${method} ${path} documents body`);
  return note;
}

/**
 * What the comment dialect lets a writer use, as each language names it.
 * The structural nodes (a paragraph, a list's item, a line break, the
 * source atoms that keep what the dialect cannot draw) are not chosen.
 */
const NAMED: Record<string, Text> = {
  bold: ["negrito", "bold", "negrita"],
  italic: ["itálico", "italic", "cursiva"],
  code: ["código em linha", "inline code", "código en línea"],
  spoiler: ["||spoilers||", "||spoilers||", "||spoilers||"],
  codeBlock: ["blocos de código", "code blocks", "bloques de código"],
  bulletList: ["marcadores", "bullet", "viñetas"],
  orderedList: ["numeradas", "numbered", "numeradas"],
  mention: ["@menções", "@mentions", "@menciones"],
};
const STRUCTURAL = new Set([
  "paragraph",
  "listItem",
  "hardBreak",
  "sourceBlock",
  "sourceInline",
]);

function namesTheDialect(text: string, lang: number, where: string) {
  for (const [construct, names] of Object.entries(NAMED))
    assert.ok(text.includes(names[lang]), `${construct} in ${where}`);
  assert.match(text, /\bHTML\b/, where);
  assert.match(text, /\bliteral\b/, where);
}

/** The kinds whose title is a comment's start, as the module lists them. */
async function commentTitledKinds() {
  const source = await read("src/features/notifications/notification-title.ts");
  const set = /const COMMENT_TITLED = new Set\(\[([\s\S]*?)\]\)/.exec(
    source,
  )?.[1];
  assert.ok(set, "COMMENT_TITLED is readable");
  const kinds = [...set.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  assert.equal(kinds.length, 6);
  for (const kind of kinds)
    assert.equal(notificationTitle(kind, "**x** `y`"), "x y", kind);
  return kinds;
}

test("the docs name exactly what the comment dialect draws", () => {
  const { marks, blocks, inline } = DIALECTS.comment;
  const drawn = [...marks, ...blocks, ...inline].filter(
    (name) => !STRUCTURAL.has(name),
  );
  assert.deepEqual([...drawn].sort(), Object.keys(NAMED).sort());
});

test("every route that answers or takes a comment's body says it is Markdown", async () => {
  endpoint("comments", "GET", "/api/v1/comments").summary.forEach(
    (text, lang) => namesTheDialect(text, lang, `GET comments [${lang}]`),
  );
  for (const [method, path] of [
    ["POST", "/api/v1/comments"],
    ["PATCH", "/api/v1/comments/{id}"],
  ])
    for (const text of bodyNote(method, path)) {
      assert.match(text, /^Markdown\b/, text);
      assert.match(
        text,
        new RegExp(`\\b1 (a|to) ${COMMENT_MAX_CHARACTERS}\\b`),
        text,
      );
      // The route's own cut, which the database's limit stays well inside.
      assert.match(text, /\b2000\b/, text);
      assert.ok(2 * COMMENT_MAX_CHARACTERS <= 2000);
      assert.match(text, /\b400 invalid_request\b/, text);
    }
  // The profile's conversation carries the same rows' bodies.
  for (const text of endpoint(
    "people",
    "GET",
    "/api/v1/profiles/{username}/social",
  ).summary) {
    assert.match(text, /\bcomments\b/, text);
    assert.match(text, /\bMarkdown\b/, text);
    assert.ok(text.includes("GET /api/v1/comments"), text);
  }
  for (const [file, lang] of pages("comments")) {
    const page = await read(file);
    namesTheDialect(page, lang, file);
    assert.ok(page.includes("/api/v1/profiles/{username}/social"), file);
    assert.match(
      page,
      new RegExp(`\\b1 (a|to)\\s+${COMMENT_MAX_CHARACTERS}\\b`),
      file,
    );
  }
});

test("the notifications docs say which titles are a comment's plain words", async () => {
  const kinds = await commentTitledKinds();
  const inbox = endpoint("notifications", "GET", "/api/v1/notifications");
  const where = (file: string, text: string) => {
    for (const kind of kinds)
      assert.match(text, new RegExp(`\\b${kind}\\b`), `${kind} in ${file}`);
    assert.match(text, /\btarget_title\b/, file);
    assert.match(text, /\bnull\b/, file);
  };
  inbox.summary.forEach((text, lang) => where(`summary [${lang}]`, text));
  for (const [file] of pages("notifications")) where(file, await read(file));
  // The example is one of those kinds, so its title is already words.
  const [item] = JSON.parse(inbox.example ?? "null").data;
  assert.ok(kinds.includes(item.kind), item.kind);
  assert.equal(
    notificationTitle(item.kind, item.target_title),
    item.target_title,
  );
});
