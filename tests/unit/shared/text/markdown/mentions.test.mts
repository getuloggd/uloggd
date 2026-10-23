import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { RichText } from "@/components/shared/rich-text/rich-text";
import { MentionText } from "@/features/comments/components/mention-text";
import {
  MENTION_QUERY,
  extractMentions,
  mentionPattern,
} from "@/shared/text/markdown/mentions";

/**
 * One grammar for `@mentions` (docs/architecture/rich-text.md, section 5):
 * the renderer, the comments and the editor each had a pattern of their own,
 * so an address became a mention on the page and a long name was linked in
 * part in a comment. A comment is drawn by `RichText` since phase 2; a
 * shot's description and a review's aspect note still by `MentionText`
 * (until phase 3), so both are held to it.
 */

const names = (text: string) =>
  Array.from(text.matchAll(mentionPattern()), (match) => match[1]);

const page = (content: string) =>
  renderToStaticMarkup(
    createElement(MarkdownContent, {
      content,
      lang: "pt-BR",
      variant: "review",
    }),
  );
const comment = (text: string) =>
  renderToStaticMarkup(
    createElement(RichText, { text, dialect: "comment", lang: "pt-BR" }),
  );
const caption = (text: string) =>
  renderToStaticMarkup(createElement(MentionText, { text, lang: "pt-BR" }));
const links = (html: string) =>
  Array.from(
    html.matchAll(/<a class="(?:md|user)-mention" href="([^"]+)">([^<]+)</g),
    (match) => `${match[1]} ${match[2]}`,
  );

test("an address is not a mention, on the page or in a comment", () => {
  assert.deepEqual(names("ana@example.com"), []);
  const text = "Escreva para ana@example.com ou @bia.";
  assert.deepEqual(names(text), ["bia"]);
  assert.deepEqual(links(page(text)), ["/pt-BR/u/bia @bia"]);
  for (const draw of [comment, caption])
    assert.deepEqual(links(draw(text)), ["/pt-BR/u/bia @bia"]);
  // The page links the address as an address.
  assert.match(page(text), /<a href="mailto:ana@example\.com"/);
  // Nor is an `@` inside a URL, a path or after another `@` or a dot.
  for (const text of [
    "https://twitter.com/@ana",
    "[aqui](https://x.com/@ana)",
    "x.@ana",
    "@@ana",
  ]) {
    assert.deepEqual(names(text), [], text);
    assert.deepEqual(links(page(text)), [], text);
    for (const draw of [comment, caption])
      assert.deepEqual(links(draw(text)), [], text);
  }
});

test("letters of any script bound a mention, not only ASCII ones", () => {
  // An address whose name has an accent is still an address, and a name
  // followed by a letter is a longer word.
  for (const text of [
    "josé@example.com",
    "çà@ana",
    "é@ana",
    "١@ana",
    "@anaé",
    "@aná",
  ]) {
    assert.deepEqual(names(text), [], text);
    assert.deepEqual(links(page(text)), [], text);
    for (const draw of [comment, caption])
      assert.deepEqual(links(draw(text)), [], text);
  }
  // Names are ASCII: the Kelvin sign and the long s are not k and s.
  assert.deepEqual(names("@Kana @ſana"), []);
  // Punctuation and emoji are not letters.
  assert.deepEqual(names("«@ana» 😀@bia ¿@cid?"), ["ana", "bia", "cid"]);
});

test("an emoji right before the @ stays whole in a comment", () => {
  for (const emoji of ["😀", "🎮"]) {
    // The comment draws it as its Twemoji, whole, right before the link.
    const html = comment(`${emoji}@ana`);
    assert.deepEqual(links(html), ["/pt-BR/u/ana @ana"]);
    assert.match(
      html,
      new RegExp(`<img class="twemoji"[^>]*alt="${emoji}"[^>]*/><a `),
    );
    // MentionText keeps the code point before the @ in the link's span.
    const plain = caption(`${emoji}@ana`);
    assert.deepEqual(links(plain), ["/pt-BR/u/ana @ana"]);
    assert.ok(plain.includes(`<span>${emoji}<a`), plain);
    // No half of a surrogate pair anywhere.
    for (const one of [html, plain])
      assert.doesNotMatch(one, /[\uD800-\uDFFF]/u);
  }
});

test("an emoji ending in a variation selector or a keycap still leaves a mention", () => {
  // Both are combining marks, which otherwise join the `@` to a word.
  const heart = `${String.fromCodePoint(0x2764, 0xfe0f)}@ana`;
  const keycap = `1${String.fromCodePoint(0xfe0f, 0x20e3)}@ana`;
  const text = `${String.fromCodePoint(0x2764, 0xfe0e)}@ana`;
  for (const one of [heart, keycap, text]) {
    assert.deepEqual(names(one), ["ana"], JSON.stringify(one));
    assert.deepEqual(links(page(one)), ["/pt-BR/u/ana @ana"]);
    for (const draw of [comment, caption])
      assert.deepEqual(links(draw(one)), ["/pt-BR/u/ana @ana"]);
    assert.ok(MENTION_QUERY.test(one));
  }
  // Any other mark still makes it part of a word.
  assert.deepEqual(names(`e${String.fromCodePoint(0x301)}@ana`), []);
});

test("a name of 25 to 32 characters is linked whole", () => {
  for (const name of [
    "abcdefghij_klmnopqrstu_vw", // 25
    "player_one_with_a_long_handle_32", // 32
  ]) {
    const text = `Valeu @${name} pela dica`;
    const link = `/pt-BR/u/${name} @${name}`;
    assert.deepEqual(names(text), [name]);
    assert.deepEqual(links(page(text)), [link]);
    for (const draw of [comment, caption])
      assert.deepEqual(links(draw(text)), [link]);
  }
});

test("only a name the database could hold is linked", () => {
  // Three to 32 characters, no double or trailing underscore, nothing but
  // letters, digits and underscores: anything else is left as text, not
  // linked in part.
  for (const text of [
    "@ab",
    "@player_one_with_a_long_handle_333",
    "@ana__bob",
    "@ana_",
    "@_ana",
  ]) {
    assert.deepEqual(names(text), [], text);
    assert.deepEqual(links(page(text)), [], text);
    for (const draw of [comment, caption])
      assert.deepEqual(links(draw(text)), [], text);
  }
  // Punctuation after a name ends it, and stays outside the link.
  assert.deepEqual(names("(@ana), @bia. @cid's @dan-"), [
    "ana",
    "bia",
    "cid",
    "dan",
  ]);
  assert.match(
    page("Valeu @ana."),
    /<a class="md-mention" href="\/pt-BR\/u\/ana">@ana<\/a>\./,
  );
});

test("a mention is read in any case and linked lower-cased", () => {
  assert.deepEqual(names("Oi @Ana_Silva"), ["Ana_Silva"]);
  assert.deepEqual(links(page("Oi @Ana_Silva")), [
    "/pt-BR/u/ana_silva @Ana_Silva",
  ]);
  for (const draw of [comment, caption])
    assert.deepEqual(links(draw("Oi @Ana_Silva")), [
      "/pt-BR/u/ana_silva @Ana_Silva",
    ]);
});

test("the people a text mentions, once each and never from code", () => {
  assert.deepEqual(
    extractMentions(
      "@Ana e @bia, de novo @ana; `@cid` e\n```\n@dan\n```\nfim @eva",
    ),
    ["ana", "bia", "eva"],
  );
  assert.deepEqual(extractMentions("ana@example.com"), []);
});

test("the editor's trigger is a mention being typed where one can start", () => {
  const before = (text: string) =>
    new RegExp(`(?:${MENTION_QUERY.source})$`, MENTION_QUERY.flags).exec(
      text,
    )?.[0] ?? null;
  assert.equal(before("Oi @"), "@");
  assert.equal(before("Oi @an"), "@an");
  assert.equal(before("Oi @Ana_S"), "@Ana_S");
  assert.equal(before("@ana"), "@ana");
  assert.equal(before("ana@exa"), null);
  assert.equal(before("https://x.com/@an"), null);
});
