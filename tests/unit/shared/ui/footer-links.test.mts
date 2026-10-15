import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DOCS_SECTIONS } from "@/features/docs/api-reference.ts";

/**
 * The footer is the one list of everything public on the site, and it is
 * written by hand. Arcade, its docs and its developer terms all shipped
 * without a link there, because nothing compared the footer with the places
 * that already know which pages exist: the legal documents, the sitemap and
 * the docs sections the proxy answers. These do.
 */

const ROOT = process.cwd();
const FOOTER = "src/components/layout/platform-footer.tsx";
const EM_DASH = String.fromCharCode(0x2014);

const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

/** The paths after the locale that the footer links to, "/search" for `/${lang}/search`. */
async function footerPaths() {
  const source = await read(FOOTER);
  return new Set(
    [...source.matchAll(/href: `\/\$\{lang\}(\/[^`]*)`/g)].map(
      (match) => match[1],
    ),
  );
}

test("every legal document has a link in the footer", async () => {
  const content = await read("src/features/legal/legal-content.ts");
  const union = /export type LegalDocument =([^;]+);/.exec(content)?.[1];
  assert.ok(union, "LegalDocument is no longer a string union");
  const slugs = [...union.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(slugs.includes("arcade-developer-terms"));
  const paths = await footerPaths();
  for (const slug of slugs)
    assert.ok(
      paths.has(`/legal/${slug}`),
      `the footer does not link /legal/${slug}`,
    );
});

test("every fixed page in the sitemap has a link in the footer", async () => {
  const sitemap = await read("src/app/sitemap.ts");
  const shell = /const shell = \[([\s\S]*?)\n {2}\];/.exec(sitemap)?.[1];
  assert.ok(shell, "the sitemap has no shell list");
  const fixed = [...shell.matchAll(/entry\("(\/[^"]*)"/g)]
    .map((match) => match[1])
    .filter((page) => page !== "/");
  assert.ok(fixed.includes("/arcade"));
  const paths = await footerPaths();
  for (const page of fixed)
    assert.ok(paths.has(page), `the footer does not link ${page}`);
});

test("the footer's docs links are sections the docs answer", async () => {
  const docs = [...(await footerPaths())]
    .filter((page) => page.startsWith("/developers/docs/"))
    .map((page) => page.slice("/developers/docs/".length));
  assert.ok(
    docs.includes("arcade"),
    "the footer does not link the Arcade docs",
  );
  for (const section of docs)
    assert.ok(
      DOCS_SECTIONS.has(section),
      `the footer links /developers/docs/${section}, which is not a docs section`,
    );
});

test("the footer's text has no em dash", async () => {
  assert.equal((await read(FOOTER)).includes(EM_DASH), false);
});

test("the Arcade developer terms have one name, in every locale", async () => {
  for (const locale of ["pt-BR", "en", "es"]) {
    const dictionary = JSON.parse(
      await read(`src/shared/i18n/dictionaries/${locale}.json`),
    );
    const name = dictionary.legal?.arcadeDeveloperTerms;
    assert.equal(typeof name, "string", `${locale} has no name for the terms`);
    assert.ok(name.trim(), `${locale} names the terms with nothing`);
    assert.equal(name.includes(EM_DASH), false);
  }
  // The footer and the legal sidebar read the same key, so they cannot
  // name the document differently.
  for (const file of [FOOTER, "src/features/legal/legal-documents.tsx"])
    assert.match(
      await read(file),
      /d\.legal\.arcadeDeveloperTerms/,
      `${file} does not name the terms from the dictionary`,
    );
});
