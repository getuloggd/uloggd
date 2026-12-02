import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DevelopersLanding } from "@/features/developers/components/developers-landing";
import { DOCS_SECTIONS } from "@/features/docs/api-reference.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * /developers presents the public API, and every way out of it is a promise
 * about a page someone else edits: the docs sections and the portal. The
 * landing is rendered as the server sends it, in each language, and held to
 * those pages.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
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

test("every in-page link has a heading to land on", () => {
  for (const lang of LANGS) {
    const html = render(lang);
    const ids = new Set(
      [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]),
    );
    const anchors = links(html)
      .map((link) => link.href)
      .filter((href) => href.startsWith("#"));
    for (const anchor of anchors)
      assert.ok(ids.has(anchor.slice(1)), `${lang}: ${anchor} has no target`);
  }
});

test("the landing links the portal, all in the page's language", () => {
  for (const lang of LANGS) {
    const hrefs = links(render(lang)).map((link) => link.href);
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

test("the landing has no em dash, and nothing it should never say", () => {
  for (const lang of LANGS) {
    const html = render(lang);
    assert.ok(!html.includes(EM_DASH), `${lang}: an em dash`);
    for (const link of links(html)) {
      // No repository or project template to send anyone to, and no address
      // to write to: the docs say how to start.
      assert.doesNotMatch(link.href, /github|template|mailto:/i, link.href);
      assert.doesNotMatch(link.text, /github|template|modelo|plantilla/i);
    }
    const text = decode(html.replace(/<[^>]*>/g, " "));
    assert.doesNotMatch(text, /GitHub/);
    assert.doesNotMatch(text, /(fase|phase) 1\.5/i);
    // Arcade was retired on 2026-12-01.
    assert.doesNotMatch(text, /arcade/i);
  }
});

test("code in the landing's prose stays on one line, and the headings balance their lines", () => {
  for (const lang of LANGS) {
    const html = render(lang);
    // The answer shapes are code, each kept whole: a line never ends
    // inside `{ data }`.
    const code = [
      ...html.matchAll(/<code class="([^"]*)">([^<]*)<\/code>/g),
    ].map((match) => ({ classes: match[1], text: decode(match[2]) }));
    for (const token of ["{ data, page }", "{ data }", "{ error }"]) {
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
