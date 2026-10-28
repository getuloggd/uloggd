import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { RESOURCES, type Text } from "@/features/docs/api-reference.ts";
import { COMMENT_MAX_CHARACTERS } from "@/features/comments/comments.ts";
import { notificationTitle } from "@/features/notifications/notification-title.ts";
import { COMMENT_KINDS } from "@/features/notifications/notification-line.ts";
import { DIALECTS } from "@/shared/text/markdown/dialects.ts";
import { isCommentGif } from "@/features/comments/comment-gif.ts";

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
  strike: ["~~riscado~~", "~~strikethrough~~", "~~tachado~~"],
  code: ["código em linha", "inline code", "código en línea"],
  spoiler: ["||spoilers||", "||spoilers||", "||spoilers||"],
  codeBlock: ["blocos de código", "code blocks", "bloques de código"],
  bulletList: ["marcadores", "bullet", "viñetas"],
  orderedList: ["numeradas", "numbered", "numeradas"],
  mention: ["@menções", "@mentions", "@menciones"],
};
/** That a single tilde does not strike, where a GFM reader's would. */
const TWO_TILDES: Text = ["dois tis", "two tildes", "dos virgulillas"];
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
  assert.ok(text.includes(TWO_TILDES[lang]), `two tildes in ${where}`);
  assert.match(text, /\bHTML\b/, where);
  assert.match(text, /\bliteral\b/, where);
}

/**
 * The kinds whose title is a comment's start, as the modules list them: the
 * title module reads the inbox line's set, so both say the same six.
 */
function commentTitledKinds() {
  const kinds = [...COMMENT_KINDS];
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
  for (const path of ["/api/v1/comments", "/api/v1/comments/{id}"])
    endpoint("comments", "GET", path).summary.forEach((text, lang) =>
      namesTheDialect(text, lang, `GET ${path} [${lang}]`),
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
  const kinds = commentTitledKinds();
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

/** The body of a SQL function as the latest migration that defines it. */
async function latestFunction(name: string) {
  const files = (await readdir(new URL("db/migrations/", root)))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const pattern = new RegExp(
    `CREATE OR REPLACE FUNCTION ${name.replace(".", "\\.")}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`,
  );
  let body: string | undefined;
  for (const file of files)
    body = pattern.exec(await read(`db/migrations/${file}`))?.[1] ?? body;
  assert.ok(body, `${name} is defined in db/migrations`);
  return body;
}

/** What says a reply's title is withheld, as each language words it. */
const WITHHELD: Record<string, Text> = {
  mark: ["marcado como spoiler", "marked as a spoiler", "marcado como spoiler"],
  author: ["autor", "author", "autor"],
  staff: ["moderação", "moderation", "moderación"],
  later: ["depois", "later", "después"],
  backtick: ["crase", "backtick", "comilla invertida"],
  pipes: ["||", "||", "||"],
};
const KEPT: Text = [
  "mantêm o título",
  "keep their title",
  "conservan su título",
];

test("the notifications docs say when a reply's title is withheld", async () => {
  const kinds = commentTitledKinds();
  // The database gives a reply no title when it is marked (0134) or holds
  // a backtick and two pipes, where its code decides its spoilers (0139).
  const title = await latestFunction("private.comment_notification_title");
  assert.match(title, /when spoilers then null/);
  assert.match(
    title,
    /when strpos\(body, '`'\) > 0 and strpos\(body, '\|\|'\) > 0 then null/,
  );
  // A mark set later takes the title off these kinds only; a like notifies
  // the comment's author, who wrote the words.
  const forget = await latestFunction("private.forget_comment_title");
  const listed = /kind in \(([^)]*)\)/.exec(forget)?.[1];
  assert.ok(listed, "forget_comment_title names its kinds");
  const withheld = [...listed.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(
    [...withheld].sort(),
    kinds.filter((kind) => !kind.endsWith("_like")).sort(),
  );

  const where = (file: string, text: string, lang: number) => {
    const flat = text.replace(/\s+/g, " ");
    const sentence = flat
      .split(/(?<=\.) /)
      .find((part) => part.includes(WITHHELD.mark[lang]));
    assert.ok(sentence, `the withheld title in ${file}`);
    for (const [what, words] of Object.entries(WITHHELD))
      assert.ok(sentence.includes(words[lang]), `${what} in ${file}`);
    assert.match(sentence, /\bnull\b/, file);
    for (const kind of kinds)
      if (withheld.includes(kind))
        assert.match(
          sentence,
          new RegExp(`\\b${kind}\\b`),
          `${kind} in ${file}`,
        );
      else assert.doesNotMatch(sentence, new RegExp(`\\b${kind}\\b`), file);
    assert.ok(flat.includes(KEPT[lang]), `the likes keep theirs in ${file}`);
  };
  const inbox = endpoint("notifications", "GET", "/api/v1/notifications");
  inbox.summary.forEach((text, lang) => where(`summary [${lang}]`, text, lang));
  for (const [file, lang] of pages("notifications"))
    where(file, await read(file), lang);
});

/** KLIPY's media hosts, as `isCommentGif` and the database allow them. */
const KLIPY_HOSTS = [
  "static.klipy.com",
  "static1.klipy.com",
  "static2.klipy.com",
];
/** The stored GIF's keys, every one of them and no other. */
const GIF_KEYS = [
  "provider",
  "slug",
  "title",
  "width",
  "height",
  "mp4",
  "webp",
  "poster",
];
/** That an empty body no longer says "removed", as each language words it. */
const EMPTY_BODY: Text = ["body vazio", "empty body", "body vacío"];

function param(method: string, path: string, name: string) {
  const found = endpoint("comments", method, path).body?.find(
    (one) => one.name === name,
  );
  assert.ok(found, `${method} ${path} documents ${name}`);
  return found;
}

test("a comment's GIF is documented where comments are answered, with the meaning change it brings", async () => {
  const answering = [
    endpoint("comments", "GET", "/api/v1/comments").summary,
    endpoint("comments", "GET", "/api/v1/comments/{id}").summary,
  ];
  for (const summary of answering)
    summary.forEach((text, lang) => {
      assert.match(text, /\bgif\b/, text);
      for (const host of KLIPY_HOSTS) assert.ok(text.includes(host), host);
      // An empty body was "removed" before GIFs; deleted_at says it now.
      assert.ok(text.includes(EMPTY_BODY[lang]), text);
      assert.match(text, /\bdeleted_at\b/, text);
    });
  // The wall in a profile's social read carries it through the same rows.
  for (const text of endpoint(
    "people",
    "GET",
    "/api/v1/profiles/{username}/social",
  ).summary)
    assert.match(text, /\bgif\b/, text);
  for (const [file, lang] of pages("comments")) {
    const page = await read(file);
    assert.match(page, /\[#gifs\]/, file);
    assert.match(page, /\[#one-reply\]/, file);
    assert.ok(page.includes("GET /api/v1/comments/{id}"), file);
    assert.ok(page.includes("PATCH /api/v1/comments/{id}"), file);
    for (const host of KLIPY_HOSTS) assert.ok(page.includes(host), file);
    assert.match(page, /`deleted_at`/, file);
    assert.ok(
      page.replace(/`/g, "").replace(/\s+/g, " ").includes(EMPTY_BODY[lang]),
      `${file} says what an empty body means now`,
    );
  }
});

test("POST and PATCH say what gif takes, and PATCH that null removes it, unlike contains_spoilers", () => {
  for (const method of ["POST", "PATCH"]) {
    const path =
      method === "POST" ? "/api/v1/comments" : "/api/v1/comments/{id}";
    for (const text of param(method, path, "gif").note) {
      for (const key of GIF_KEYS)
        assert.match(text, new RegExp(`\\b${key}\\b`), `${key}: ${text}`);
      for (const host of KLIPY_HOSTS) assert.ok(text.includes(host), text);
      assert.match(text, /\b4096\b/, text);
      assert.match(text, /\b200\b/, text);
      assert.match(text, /\b400 invalid_request\b/, text);
    }
  }
  // A GIF alone is a reply, so body is no longer required on the POST.
  assert.notEqual(param("POST", "/api/v1/comments", "body").required, true);
  assert.equal(param("PATCH", "/api/v1/comments/{id}", "body").required, true);
  for (const text of param("PATCH", "/api/v1/comments/{id}", "gif").note) {
    assert.match(text, /\bnull\b/, text);
    assert.match(text, /\bcontains_spoilers\b/, text);
  }
  // PATCH and DELETE take the uuid only, which the single read does not.
  for (const method of ["PATCH", "DELETE"])
    for (const text of endpoint("comments", method, "/api/v1/comments/{id}")
      .summary)
      assert.match(text, /\buuid\b/, text);
});

test("the single read's example is the answer's shape, its GIF one the routes accept", () => {
  const one = endpoint("comments", "GET", "/api/v1/comments/{id}");
  const example = JSON.parse(one.example ?? "null");
  assert.deepEqual(Object.keys(example).sort(), [
    "ancestors",
    "data",
    "replies",
    "target",
  ]);
  assert.equal(example.data.on, "review");
  assert.equal(example.data.gif, null);
  assert.equal(typeof example.data.like_count, "number");
  assert.deepEqual(Object.keys(example.target).sort(), [
    "author",
    "comments_scope",
    "contains_spoilers",
    "game",
    "id",
    "on",
    "path",
    "public_id",
    "sensitive",
    "thumbnail_url",
    "title",
    "variant",
    "viewer_follows_author",
  ]);
  assert.ok(isCommentGif(example.replies[0].gif));
  assert.equal(example.replies[0].body, "");
});

test("the notifications say where comment_path leads, and only for comments", async () => {
  const kinds = commentTitledKinds();
  const inbox = endpoint("notifications", "GET", "/api/v1/notifications");
  const where = (file: string, text: string) => {
    assert.match(text, /\bcomment_path\b/, file);
    assert.match(text, /comment\/[<{]public_id[>}]/, file);
  };
  inbox.summary.forEach((text, lang) => where(`summary [${lang}]`, text));
  for (const [file] of pages("notifications")) where(file, await read(file));
  const [item] = JSON.parse(inbox.example ?? "null").data;
  assert.ok(kinds.includes(item.kind));
  assert.match(item.comment_path, /^comment\/[^/#]+$/);
  assert.match(
    item.path,
    new RegExp(`#comment-${item.comment_path.slice(8)}$`),
  );
});

test("the notifications say comment_gif is the comment's GIF, false on every other kind", async () => {
  const kinds = commentTitledKinds();
  const inbox = endpoint("notifications", "GET", "/api/v1/notifications");
  const where = (file: string, text: string) => {
    assert.match(text, /\bcomment_gif\b/, file);
    assert.match(text, /\btrue\b/, file);
    assert.match(text, /\bfalse\b/, file);
    assert.match(text, /\bGIF\b/, file);
  };
  inbox.summary.forEach((text, lang) => where(`summary [${lang}]`, text));
  for (const [file] of pages("notifications")) where(file, await read(file));
  const items = JSON.parse(inbox.example ?? "null").data as {
    kind: string;
    target_title: string | null;
    comment_gif: unknown;
  }[];
  for (const item of items) {
    assert.equal(typeof item.comment_gif, "boolean", item.kind);
    if (item.comment_gif) assert.ok(kinds.includes(item.kind), item.kind);
  }
  // The case it is for: a comment that is a GIF alone, which has no title.
  assert.ok(
    items.some((item) => item.comment_gif === true && !item.target_title),
    "the example shows a GIF alone",
  );
});
