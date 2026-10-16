import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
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

test("a spoiler across a blank line leaves no paragraph uncovered", () => {
  for (const render of [renderReview, renderShowcase]) {
    const html = render(
      "Antes ||primeiro segredo\n\nsegundo segredo\n\n\n\nterceiro segredo|| depois.",
    );
    // Every paragraph of the spoiler is its own covered mark.
    assert.equal(html.match(/data-spoiler="hidden"/g)?.length, 3);
    // Take the covered marks out and nothing of the spoiler is left.
    const uncovered = html.replace(
      /<span[^>]*data-spoiler="hidden"[^>]*>[^<]*<\/span>/g,
      "",
    );
    assert.doesNotMatch(uncovered, /segredo/);
    assert.match(uncovered, /Antes/);
    assert.match(uncovered, /depois\./);
  }
});

test("a spoiler over two lines stays one mark, and code is left alone", () => {
  const twoLines = renderReview("||linha um\nlinha dois||");
  assert.equal(twoLines.match(/data-spoiler="hidden"/g)?.length, 1);
  assert.match(
    twoLines,
    /data-spoiler="hidden"[^>]*>linha um<br\/>\s*linha dois<\/span>/,
  );
  // Pipes in code are code, in a span and in a fence.
  const code = renderReview("Use `||x||` e\n\n```\n||y||\n```");
  assert.doesNotMatch(code, /data-spoiler/);
  assert.match(code, /<code>\|\|x\|\|<\/code>/);
  assert.match(code, /\|\|y\|\|/);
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
