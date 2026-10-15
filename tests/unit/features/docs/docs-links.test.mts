import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { DOCS_SECTIONS } from "@/features/docs/api-reference.ts";
import {
  ARCADE_GUIDE,
  arcadeGuideHref,
  docsHref,
  type ArcadeGuideKey,
} from "@/features/docs/docs-links.ts";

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
    docsHref("pt-BR", "arcade/hosting"),
    "/pt-BR/developers/docs/arcade/hosting",
  );
  assert.equal(
    docsHref("es", "arcade/hosting", "proof-file"),
    "/es/developers/docs/arcade/hosting#proof-file",
  );
  assert.equal(
    docsHref("en", "arcade/testing", null),
    "/en/developers/docs/arcade/testing",
  );
  assert.equal(
    arcadeGuideHref("pt-BR", "invite"),
    "/pt-BR/developers/docs/arcade#preview-status",
  );
});

test("every Arcade guide link reaches a docs page, and its heading in all three languages", async () => {
  const keys = Object.keys(ARCADE_GUIDE) as ArcadeGuideKey[];
  assert.ok(keys.length > 0, "the guide has entries");
  for (const key of keys) {
    const [section, anchor] = ARCADE_GUIDE[key];
    await assertResolves(section, anchor, `ARCADE_GUIDE.${key}`);
  }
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
// or key held in a variable is left to the types (ArcadeGuideKey) and to
// review.
const LITERAL = String.raw`(["'\x60])((?:(?!\1)[^$\\])*)\1`;
const DOCS_CALL = new RegExp(
  String.raw`\bdocsHref\(\s*[^,()]+,\s*${LITERAL}\s*(?:,\s*(["'\x60])((?:(?!\3)[^$\\])*)\3\s*)?,?\s*\)`,
  "g",
);
const GUIDE_CALL = new RegExp(
  String.raw`\barcadeGuideHref\(\s*[^,()]+,\s*${LITERAL}\s*,?\s*\)`,
  "g",
);

function literalCalls(text: string) {
  return {
    docs: [...text.matchAll(DOCS_CALL)].map((match) => ({
      section: match[2],
      anchor: match[4] ?? null,
    })),
    guide: [...text.matchAll(GUIDE_CALL)].map((match) => match[2]),
  };
}

test("the scan finds literal calls, and leaves calls with variables alone", () => {
  const found = literalCalls(`
    docsHref(lang, "arcade/hosting", "proof-file");
    docsHref(lang, 'scopes');
    docsHref(lang, section, "x");
    arcadeGuideHref(lang, "invite");
    arcadeGuideHref(lang, key);
  `);
  assert.deepEqual(found.docs, [
    { section: "arcade/hosting", anchor: "proof-file" },
    { section: "scopes", anchor: null },
  ]);
  assert.deepEqual(found.guide, ["invite"]);
});

test("every docsHref and arcadeGuideHref call in src with literal arguments resolves", async () => {
  for (const file of await sourceFiles()) {
    const text = await read(file);
    if (!/\b(docsHref|arcadeGuideHref)\(/.test(text)) continue;
    const where = path.relative(ROOT, file);
    const { docs, guide } = literalCalls(text);
    for (const { section, anchor } of docs)
      await assertResolves(section, anchor, where);
    for (const key of guide)
      assert.ok(
        Object.hasOwn(ARCADE_GUIDE, key),
        `${where}: arcadeGuideHref names ${key}, which ARCADE_GUIDE does not have`,
      );
  }
});
