import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { DOCS_SECTIONS } from "@/features/docs/api-reference.ts";
import { docsHref } from "@/features/docs/docs-links.ts";

/**
 * The site links into the docs through docs-links.ts: a section and, often,
 * a heading id. Both are promises about files someone else edits, so each one
 * is held to the page on disk in all three languages. A link to a renamed
 * page or heading would still open, at the top of the wrong place, and
 * nothing in the browser would say so.
 */

const ROOT = process.cwd();
const CONTENT = path.join(ROOT, "content/docs");
const SRC = path.join(ROOT, "src");
const LOCALES = ["", ".en", ".es"] as const;

const read = (file: string) => readFile(file, "utf8");

/** The stable ids a page gives its headings, outside code fences. */
function headingIds(text: string) {
  let fenced = false;
  const ids: string[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    else if (!fenced) {
      const id = /^#{1,6} .*\[#([^\]]+)\]\s*$/.exec(line)?.[1];
      if (id) ids.push(id);
    }
  }
  return ids;
}

/** The file a section is written in, as the docs' own test resolves it. */
async function pageFile(section: string, locale: string) {
  const candidates = section
    ? [
        path.join(CONTENT, "(start)", `${section}${locale}.mdx`),
        path.join(CONTENT, `${section}${locale}.mdx`),
        path.join(CONTENT, section, `index${locale}.mdx`),
      ]
    : [path.join(CONTENT, "(start)", `index${locale}.mdx`)];
  for (const file of candidates)
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    )
      return file;
  return null;
}

/** A section is a docs page, and an anchor an id on it in every language. */
async function assertResolves(
  section: string,
  anchor: string | null,
  where: string,
) {
  assert.ok(
    section === "" || DOCS_SECTIONS.has(section),
    `${where}: ${section} is no docs page`,
  );
  if (!anchor) return;
  for (const locale of LOCALES) {
    const file = await pageFile(section, locale);
    assert.ok(file, `${where}: ${section} has no ${locale || "pt-BR"} page`);
    assert.ok(
      headingIds(await read(file)).includes(anchor),
      `${where}: ${path.relative(ROOT, file)} has no [#${anchor}]`,
    );
  }
}

test("docsHref builds the page and the anchor, and an empty section is the docs root", () => {
  assert.equal(docsHref("en", ""), "/en/developers/docs");
  assert.equal(
    docsHref("pt-BR", "resources/library"),
    "/pt-BR/developers/docs/resources/library",
  );
  assert.equal(
    docsHref("es", "authentication", "session-only"),
    "/es/developers/docs/authentication#session-only",
  );
  assert.equal(docsHref("en", "errors", null), "/en/developers/docs/errors");
});

test("a heading link is held to its page in all three languages", async () => {
  await assertResolves("authentication", "session-only", "authentication");
  await assertResolves("errors", "other-members", "errors");
  await assert.rejects(
    assertResolves("errors", "no-such-heading", "errors"),
    /has no \[#no-such-heading\]/,
  );
  await assert.rejects(
    assertResolves("no-such-page", null, "nowhere"),
    /no-such-page is no docs page/,
  );
});

async function sourceFiles(dir = SRC): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sourceFiles(full)));
    else if (/\.(ts|tsx)$/.test(entry.name)) found.push(full);
  }
  return found;
}

// A literal is a quoted string without interpolation; a call with a section
// held in a variable is left to review.
const LITERAL = String.raw`(["'\x60])((?:(?!\1)[^$\\])*)\1`;
const DOCS_CALL = new RegExp(
  String.raw`\bdocsHref\(\s*[^,()]+,\s*${LITERAL}\s*(?:,\s*(["'\x60])((?:(?!\3)[^$\\])*)\3\s*)?,?\s*\)`,
  "g",
);

function literalCalls(text: string) {
  return [...text.matchAll(DOCS_CALL)].map((match) => ({
    section: match[2],
    anchor: match[4] ?? null,
  }));
}

test("the scan finds literal calls, and leaves calls with variables alone", () => {
  const found = literalCalls(`
    docsHref(lang, "authentication", "session-only");
    docsHref(lang, 'scopes');
    docsHref(lang, section, "x");
  `);
  assert.deepEqual(found, [
    { section: "authentication", anchor: "session-only" },
    { section: "scopes", anchor: null },
  ]);
});

test("every docsHref call in src with literal arguments resolves", async () => {
  for (const file of await sourceFiles()) {
    const text = await read(file);
    if (!/\bdocsHref\(/.test(text)) continue;
    const where = path.relative(ROOT, file);
    for (const { section, anchor } of literalCalls(text))
      await assertResolves(section, anchor, where);
  }
});
