import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { icons } from "lucide-react";
import {
  ARCADE_DOCS_TILES,
  DevelopersLanding,
} from "@/features/developers/components/developers-landing";
import { DOCS_ARCADE, DOCS_SECTIONS } from "@/features/docs/api-reference.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * /developers presents the public API and Arcade, and every way out of it is
 * a promise about a page someone else edits: the docs sections, the Arcade
 * guides and their titles, the terms, the portal. The landing is rendered as
 * the server sends it, in each language, and held to those pages.
 */

const ROOT = process.cwd();
const ARCADE_DOCS = path.join(ROOT, "content/docs/arcade");
const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const SUFFIX: Record<UiLang, string> = { "pt-BR": "", en: ".en", es: ".es" };
const EM_DASH = String.fromCharCode(0x2014);

const render = (lang: UiLang) =>
  renderToStaticMarkup(createElement(DevelopersLanding, { lang }));

const decode = (text: string) =>
  text
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Every link on the page: where it goes and the words it shows. */
function links(html: string) {
  return [
    ...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g),
  ].map((match) => ({
    href: decode(match[1]),
    text: decode(match[2].replace(/<[^>]*>/g, "")).trim(),
  }));
}

/** A page's front matter, as `key: value` lines, quotes taken off. */
async function frontMatter(file: string) {
  const text = await readFile(file, "utf8");
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  assert.ok(block, `${file} has no front matter`);
  const fields: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const field = /^(\w+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = field[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return fields;
}

test("every docs link on the landing is the docs root or a section that exists", () => {
  for (const lang of LANGS) {
    const root = `/${lang}/developers/docs`;
    const docs = links(render(lang))
      .map((link) => link.href)
      .filter((href) => href === root || href.startsWith(`${root}/`));
    assert.ok(
      docs.includes(root),
      `${lang}: the landing does not link the docs`,
    );
    for (const href of docs) {
      const section = href.slice(root.length + 1).split("#")[0];
      assert.ok(
        href === root || DOCS_SECTIONS.has(section),
        `${lang}: ${href} is not a docs section`,
      );
    }
  }
});

test("the landing links the Arcade docs and every Arcade guide, in the docs' order", () => {
  assert.deepEqual(
    ARCADE_DOCS_TILES.map((tile) => tile.slug),
    DOCS_ARCADE,
    "the Arcade tiles drifted from DOCS_ARCADE",
  );
  for (const lang of LANGS) {
    const hrefs = links(render(lang)).map((link) => link.href);
    assert.ok(
      hrefs.includes(`/${lang}/developers/docs/arcade`),
      `${lang}: no link to the Arcade docs`,
    );
    const guides = hrefs.filter((href) =>
      href.startsWith(`/${lang}/developers/docs/arcade/`),
    );
    assert.deepEqual(
      guides,
      DOCS_ARCADE.map((page) => `/${lang}/developers/docs/arcade/${page}`),
      `${lang}: the guide tiles are not one per DOCS_ARCADE page, in order`,
    );
  }
});

test("each Arcade tile carries its page's own title and icon, in every language", async () => {
  for (const tile of ARCADE_DOCS_TILES) {
    for (const [index, lang] of LANGS.entries()) {
      const file = path.join(ARCADE_DOCS, `${tile.slug}${SUFFIX[lang]}.mdx`);
      const { title, icon } = await frontMatter(file);
      assert.equal(
        tile.title[index],
        title,
        `${tile.slug} (${lang}): the tile says "${tile.title[index]}", the page "${title}"`,
      );
      assert.ok(
        icon && Object.hasOwn(icons, icon),
        `${file}: icon ${icon} is not a lucide icon`,
      );
      assert.equal(
        tile.icon,
        icons[icon as keyof typeof icons],
        `${tile.slug} (${lang}): the tile's icon is not the page's ${icon}`,
      );
      // And the rendered tile shows exactly that title.
      const shown = links(render(lang)).find(
        (link) => link.href === `/${lang}/developers/docs/arcade/${tile.slug}`,
      );
      assert.equal(
        shown?.text,
        title,
        `${tile.slug} (${lang}): rendered label`,
      );
    }
  }
});

test("every in-page link has a heading to land on", () => {
  for (const lang of LANGS) {
    const html = render(lang);
    const ids = new Set(
      [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]),
    );
    const anchors = links(html)
      .map((link) => link.href)
      .filter((href) => href.startsWith("#"));
    // The two product cards, at least.
    assert.ok(anchors.includes("#developers-ideas"), `${lang}: no API card`);
    assert.ok(
      anchors.includes("#developers-arcade"),
      `${lang}: no Arcade card`,
    );
    for (const anchor of anchors)
      assert.ok(ids.has(anchor.slice(1)), `${lang}: ${anchor} has no target`);
  }
});

test("the landing links the Arcade terms and the portal, all in the page's language", () => {
  for (const lang of LANGS) {
    const hrefs = links(render(lang)).map((link) => link.href);
    assert.ok(
      hrefs.includes(`/${lang}/legal/arcade-developer-terms`),
      `${lang}: no link to the Arcade Developer Terms`,
    );
    assert.ok(
      hrefs.includes(`/${lang}/developers/applications`),
      `${lang}: no link to the portal`,
    );
    for (const href of hrefs)
      assert.ok(
        href.startsWith("#") || href.startsWith(`/${lang}/`),
        `${lang}: ${href} leaves the page's language`,
      );
  }
});

test("the Arcade section is written in each language", () => {
  const headings = LANGS.map((lang) => {
    const heading =
      /<h2\b[^>]*\bid="developers-arcade"[^>]*>([\s\S]*?)<\/h2>/.exec(
        render(lang),
      )?.[1];
    assert.ok(heading, `${lang}: no Arcade heading`);
    return decode(heading);
  });
  assert.equal(new Set(headings).size, LANGS.length, headings.join(" | "));
});

test("the landing has no em dash, and nothing it should never say", () => {
  for (const lang of LANGS) {
    const html = render(lang);
    assert.ok(!html.includes(EM_DASH), `${lang}: an em dash`);
    for (const link of links(html)) {
      // No repository or project template to send anyone to, and no way to
      // ask for an invite: the docs say how, the landing only that it exists.
      assert.doesNotMatch(link.href, /github|template|mailto:/i, link.href);
      assert.doesNotMatch(link.text, /github|template|modelo|plantilla/i);
    }
    const text = decode(html.replace(/<[^>]*>/g, " "));
    assert.doesNotMatch(text, /GitHub/);
    assert.doesNotMatch(text, /(fase|phase) 1\.5/i);
  }
});

test("code in the landing's prose stays on one line, and the headings balance their lines", () => {
  for (const lang of LANGS) {
    const html = render(lang);
    // The answer shapes and the SDK's name are code, each kept whole: a
    // line never ends inside `{ data }` or `@uloggd/arcade-sdk`.
    const code = [
      ...html.matchAll(/<code class="([^"]*)">([^<]*)<\/code>/g),
    ].map((match) => ({ classes: match[1], text: decode(match[2]) }));
    for (const token of [
      "{ data, page }",
      "{ data }",
      "{ error }",
      "@uloggd/arcade-sdk",
    ]) {
      const found = code.filter((one) => one.text === token);
      assert.ok(found.length > 0, `${lang}: ${token} is not code`);
      for (const one of found)
        assert.match(one.classes, /\bwhitespace-nowrap\b/, `${lang}: ${token}`);
    }
    // No backtick of the markup left in the text.
    assert.ok(!decode(html.replace(/<[^>]*>/g, " ")).includes("`"), lang);
    // The page's title and every section's title wrap into even lines, so
    // none leaves its last word alone ("through the / API").
    const headings = [
      ...html.matchAll(/<h([12])\b[^>]*class="([^"]*)"[^>]*>/g),
    ];
    assert.ok(headings.length > 4, lang);
    for (const [, level, classes] of headings)
      assert.match(classes, /\btext-balance\b/, `${lang}: an h${level}`);
  }
});

test("the hero puts the first request beside the title only where the title keeps two lines", () => {
  // From 1024 to 1279 the column beside a 420px request is about 410px, and
  // the title, near its largest size there, broke into three lines with a
  // word alone; it stays over the request until `xl`.
  const hero =
    /<section class="([^"]*)" aria-labelledby="developers-title"/.exec(
      render("pt-BR"),
    )?.[1];
  assert.ok(hero, "no hero");
  assert.match(hero, /(^| )xl:grid-cols-\[minmax\(0,1fr\)_420px\]( |$)/);
  assert.doesNotMatch(hero, /(^| )lg:grid-cols-/);
});
