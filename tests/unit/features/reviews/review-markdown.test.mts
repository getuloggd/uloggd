import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import {
  SpoilerGroupContext,
  SpoilerMark,
} from "@/components/shared/spoiler-mark";
import type { UiLang } from "@/shared/i18n/ui-text";

function renderReview(content: string, lang: UiLang = "pt-BR") {
  return renderToStaticMarkup(
    createElement(MarkdownContent, {
      content,
      lang,
      variant: "review",
    }),
  );
}

function renderShowcase(content: string) {
  return renderToStaticMarkup(
    createElement(MarkdownContent, {
      content,
      lang: "pt-BR",
      variant: "showcase",
    }),
  );
}

test("review markdown renders basic formatting, mentions and spoilers", () => {
  const html = renderReview(
    "**Excelente** para @alice, mas o final é ||surpreendente||.",
  );

  assert.match(html, /<strong>Excelente<\/strong>/);
  assert.match(html, /href="\/pt-BR\/u\/alice"/);
  // Covered, the mark is a button named for what it does, in the reader's
  // language, with the hook the browser specs find it by.
  assert.match(
    html,
    /<span role="button" tabindex="0" data-ui="true" data-spoiler="hidden" aria-label="Revelar spoiler"[^>]*>surpreendente<\/span>/,
  );
  assert.match(
    renderReview("||x||", "en"),
    /role="button"[^>]*data-spoiler="hidden" aria-label="Reveal spoiler"/,
  );
  assert.match(
    renderReview("||x||", "es"),
    /role="button"[^>]*data-spoiler="hidden" aria-label="Revelar spoiler"/,
  );
});

test("a spoiler across a blank line, a list, a quote or a heading leaves nothing uncovered", () => {
  // Markdown ends a paragraph at a blank line, and also at a line that
  // starts a list item, a quote or a heading: a spoiler covered as one piece
  // left whatever followed such a break in the clear.
  const samples: [string, number, RegExp][] = [
    [
      "Antes ||primeiro segredo\n\nsegundo segredo\n\n\n\nterceiro segredo|| depois.",
      3,
      /segredo/,
    ],
    ["Antes ||Plot:\n- Aerith dies|| depois.", 2, /Plot|Aerith/],
    ["Antes ||Intro\n> quoted secret|| depois.", 2, /Intro|secret/],
    ["Antes ||Intro\n# heading secret|| depois.", 2, /Intro|secret/],
  ];
  for (const render of [renderReview, renderShowcase])
    for (const [source, marks, secret] of samples) {
      const html = render(source);
      // Every line of the spoiler is its own covered mark.
      assert.equal(html.match(/data-spoiler="hidden"/g)?.length, marks, source);
      // No list, quote or heading opened inside the spoiler.
      assert.doesNotMatch(html, /<(?:ul|ol|li|blockquote|h\d)\b/, source);
      // Take the covered marks out and nothing of the spoiler is left.
      const uncovered = html.replace(
        /<span[^>]*data-spoiler="hidden"[^>]*>[^<]*<\/span>/g,
        "",
      );
      assert.doesNotMatch(uncovered, secret, source);
      assert.match(uncovered, /Antes/, source);
      assert.match(uncovered, /depois\./, source);
    }
});

test("a spoiler over two lines is one spoiler, and code is left alone", () => {
  // One mark per line, both of the same spoiler: revealing either reveals
  // the two, so the reader asks once.
  const twoLines = renderReview("||linha um\nlinha dois|| e ||outro||");
  assert.match(
    twoLines,
    /data-spoiler="hidden"[^>]*data-spoiler-group="0"[^>]*>linha um<\/span><br\/>\s*<span[^>]*data-spoiler="hidden"[^>]*data-spoiler-group="0"[^>]*>linha dois<\/span> e <span[^>]*data-spoiler-group="1"[^>]*>outro<\/span>/,
  );
  assert.match(
    renderShowcase("||linha um\nlinha dois||"),
    /data-spoiler-group="0"[^>]*>linha um[\s\S]*data-spoiler-group="0"[^>]*>linha dois/,
  );
  // Pipes in code are code, in a span and in a fence.
  const code = renderReview("Use `||x||` e\n\n```\n||y||\n```");
  assert.doesNotMatch(code, /data-spoiler/);
  assert.match(code, /<code>\|\|x\|\|<\/code>/);
  assert.match(code, /\|\|y\|\|/);
});

// The text a reader sees before revealing anything: the covered marks (and
// the inline code a covered line may hold) taken out.
const uncovered = (html: string) =>
  html.replace(
    /<span[^>]*data-spoiler="hidden"[^>]*>(?:[^<]|<\/?code>)*<\/span>/g,
    "",
  );

test("a spoiler holding a fenced block covers the code and leaves the text after it alone", () => {
  // The fence was shielded while the spoiler was wrapped and put back whole:
  // its closing backticks, with `</spoiler>` after them, opened a code block
  // that never closed, so the spoiler's last words and the rest of the
  // review were drawn in the clear inside it.
  const source =
    "||Plot twist:\n```\nboss = Aerith\n```\nShe dies.||\n\nRest of the review with **bold**.";
  for (const render of [renderReview, renderShowcase]) {
    const html = render(source);
    assert.equal(html.match(/data-spoiler="hidden"/g)?.length, 3, source);
    // No code block anywhere, and no tag drawn as text.
    assert.doesNotMatch(html, /<pre\b/, source);
    assert.doesNotMatch(html, /&lt;\/?spoiler/, source);
    assert.doesNotMatch(uncovered(html), /Plot|Aerith|dies|```/, source);
    // The code line is covered as code, so the reveal still reads as code.
    assert.match(
      html,
      /data-spoiler="hidden"[^>]*><code>boss = Aerith<\/code><\/span>/,
      source,
    );
    assert.match(
      html,
      /<p>Rest of the review with <strong>bold<\/strong>\.<\/p>/,
      source,
    );
  }
  // A fence outside any spoiler is still a code block, pipes and all, and
  // the spoilers around it are covered as before.
  const outside = renderReview(
    "||um||\n\n```\ncódigo || aqui\n```\n\n||dois|| e depois.",
  );
  assert.match(outside, /<pre><code>código \|\| aqui\n<\/code><\/pre>/);
  assert.equal(outside.match(/data-spoiler="hidden"/g)?.length, 2);
  assert.match(outside, /data-spoiler-group="1"[^>]*>dois<\/span> e depois\./);
});

test("a spoiler inside a quote stays in the quote, with no marker in its words", () => {
  // The quote's markers on a spoiler's later lines went inside the cover:
  // the reveal showed "> more secret".
  const source = "> quote ||secret\n> more secret||";
  for (const render of [renderReview, renderShowcase]) {
    const html = render(source);
    assert.match(
      html,
      /^<div[^>]*><blockquote>\s*<p>quote <span[^>]*data-spoiler="hidden"[^>]*>secret<\/span><br\/>\s*<span[^>]*data-spoiler="hidden"[^>]*>more secret<\/span><\/p>\s*<\/blockquote><\/div>$/,
      source,
    );
    // What a mark holds is what its reveal shows: no `>` in it.
    assert.doesNotMatch(html, /&gt;/, source);
    assert.doesNotMatch(uncovered(html), /secret/, source);
  }
  // A deeper marker is a word of the spoiler, not a quote of its own.
  const deeper = renderReview("> quote ||secret\n> > deeper secret||");
  assert.equal(deeper.match(/<blockquote>/g)?.length, 1);
  assert.match(deeper, /data-spoiler="hidden"[^>]*>&gt; deeper secret<\/span>/);
  assert.doesNotMatch(uncovered(deeper), /secret/);
});

test("the marks of one spoiler are revealed together, and no other", () => {
  const marks = (revealed: string[]) =>
    renderToStaticMarkup(
      createElement(
        SpoilerGroupContext.Provider,
        { value: { revealed: new Set(revealed), reveal: () => {} } },
        createElement(SpoilerMark, { lang: "pt-BR", group: "0" }, "um"),
        createElement(SpoilerMark, { lang: "pt-BR", group: "0" }, "dois"),
        createElement(SpoilerMark, { lang: "pt-BR", group: "1" }, "outro"),
      ),
    );
  assert.equal(marks([]).match(/data-spoiler="hidden"/g)?.length, 3);
  const first = marks(["0"]);
  assert.match(first, /data-spoiler="revealed"[^>]*>um</);
  assert.match(first, /data-spoiler="revealed"[^>]*>dois</);
  assert.match(first, /data-spoiler="hidden"[^>]*>outro</);
  // Outside a text's scope (a comment), a mark is revealed on its own.
  assert.match(
    renderToStaticMarkup(
      createElement(SpoilerMark, { lang: "pt-BR", group: "0" }, "só"),
    ),
    /data-spoiler="hidden"(?![^>]*data-spoiler-group)[^>]*>só</,
  );
});

test("review markdown renders safe images and spoiler images", () => {
  const html = renderReview(
    '![cover](https://example.com/cover.jpg)\n\n<spoilerimg src="https://example.com/ending.jpg" alt="ending" />',
  );

  assert.match(html, /src="https:\/\/example\.com\/cover\.jpg"/);
  assert.match(html, /src="https:\/\/example\.com\/ending\.jpg"/);
  // The spoiler image is the shared veil: blurred under the "Spoiler" pill,
  // a button named for revealing a picture, kept from the context menu's
  // "Ver imagem" while covered.
  assert.match(
    html,
    /<span role="button" tabindex="0" data-ui="true" data-spoiler="hidden" data-spoilers="true" aria-label="Revelar imagem com spoiler"[^>]*><img src="https:\/\/example\.com\/ending\.jpg"[^>]*class="[^"]*blur-xl[^"]*"/,
  );
  assert.match(html, /data-veil="spoiler"/);
  assert.match(html, /loading="lazy"/);
  // What follows a spoiler image is still there: `<spoilerimg />` is not a
  // void element, and the parser used to fold the rest of the text into it.
  const after = renderReview(
    '<spoilerimg src="https://example.com/a.jpg" alt="a" />\n\nTexto depois.\n\n<spoilerimg src="https://example.com/b.jpg" alt="b" /> e mais.',
  );
  assert.match(after, /<p>Texto depois\.<\/p>/);
  assert.match(after, /src="https:\/\/example\.com\/b\.jpg"/);
  assert.match(after, /<\/span> e mais\./);
});

test("review markdown strips showcase-only embeds and unsafe media", () => {
  const html = renderReview(
    '!game(celeste)\n\n<img src="javascript:alert(1)" alt="unsafe" />\n\nhttps://youtube.com/watch?v=dQw4w9WgXcQ',
  );

  assert.doesNotMatch(html, /class="md-gc/);
  assert.doesNotMatch(html, /javascript:/);
  assert.doesNotMatch(html, /<iframe/);
  assert.match(html, /!game\(celeste\)/);
});

test("showcase center preserves theme images and centered copy in one block", () => {
  const html = renderShowcase(`<center>
<dark><img src="https://example.com/dark.gif" alt="dark" /></dark>
<light><img src="https://example.com/light.gif" alt="light" /></light>
Texto centralizado
</center>`);

  assert.match(html, /class="md-center"/);
  assert.match(html, /class="md-dark-only"/);
  assert.match(html, /class="md-light-only"/);
  assert.match(html, /Texto centralizado/);
});
