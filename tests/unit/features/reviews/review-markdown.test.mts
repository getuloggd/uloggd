import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { spoilerRanges } from "@/shared/text/markdown/spoiler-syntax";
import {
  SpoilerGroupContext,
  SpoilerMark,
} from "@/components/shared/spoiler-mark";
import { RichText } from "@/components/shared/rich-text/rich-text";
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

// What a reader can read before revealing anything: every covered mark taken
// out with all it holds (tags, code, pictures), then the tags themselves.
function readable(html: string) {
  let text = html;
  let start: number;
  while ((start = text.search(/<span[^>]*data-spoiler="hidden"/)) >= 0) {
    const spans = /<(\/?)span\b[^>]*>/g;
    spans.lastIndex = start;
    let depth = 0;
    let end = text.length;
    for (let tag; (tag = spans.exec(text));) {
      depth += tag[1] ? -1 : 1;
      if (depth === 0) {
        end = spans.lastIndex;
        break;
      }
    }
    text = text.slice(0, start) + text.slice(end);
  }
  return text.replace(/<[^>]*>/g, "");
}

test("HTML inside a spoiler stays under the mark, and outside it renders as before", () => {
  // A tag that opens a block, a table cell or a list item, or that closes
  // something opened before the spoiler, ended the mark there: the rest of
  // the spoiler was drawn after it, in the clear.
  const samples = [
    "Antes ||um <div>segredo</div> oculto|| depois.",
    "Antes ||um <p>segredo</p> oculto|| depois.",
    "Antes ||<details><summary>segredo</summary>oculto</details>|| depois.",
    "Antes ||<center>segredo</center> oculto|| depois.",
    "Antes ||<table><tr><td>segredo</td></tr></table> oculto|| depois.",
    "Antes ||<ul><li>segredo</li></ul> oculto|| depois.",
    "Antes ||<h2>segredo</h2> oculto|| depois.",
    "Antes ||<textarea>segredo</textarea> oculto|| depois.",
    "Antes ||um <em>segredo\noculto</em>|| depois.",
    "Antes ||segredo </spoiler> oculto|| depois.",
    "Antes <em>já ||segredo</em> oculto|| depois.",
    "Antes *já ||segredo</em> oculto||* depois.",
    '[Antes ||segredo <a href="https://x.com">oculto</a>||](https://y.com) depois.',
    '<a href="https://y.com">Antes ||segredo [oculto](https://x.com)||</a> depois.',
    "<div>\n||segredo <p>oculto</p>||\n</div>\n\nAntes e depois.",
  ];
  for (const render of [renderReview, renderShowcase])
    for (const source of samples) {
      const html = render(source);
      assert.match(html, /data-spoiler="hidden"/, source);
      assert.doesNotMatch(readable(html), /segredo|oculto/, source);
      assert.match(readable(html), /Antes[\s\S]*depois\./, source);
    }
  // A block tag reads as it was typed once revealed; inline HTML that closes
  // on its line is still HTML under the mark.
  assert.match(
    renderReview("Antes ||um <div>segredo</div> oculto|| depois."),
    /data-spoiler="hidden"[^>]*>um &lt;div&gt;segredo&lt;\/div&gt; oculto<\/span> depois\./,
  );
  const inline = renderReview(
    'Antes ||um <strong>segredo</strong> e <img src="https://e.com/a.png" alt="oculto"> fim|| depois.',
  );
  assert.match(
    inline,
    /data-spoiler="hidden"[^>]*>um <strong>segredo<\/strong> e <img src="https:\/\/e\.com\/a\.png" alt="oculto"[^>]*\/> fim<\/span> depois\./,
  );
  // The rest of the phrasing a showcase allows, void tags included.
  assert.match(
    renderShowcase(
      'Antes ||um <ruby>segredo<rt>oculto</rt></ruby> e <input type="checkbox" disabled> fim|| depois.',
    ),
    /data-spoiler="hidden"[^>]*>um <ruby>segredo<rt>oculto<\/rt><\/ruby> e <input type="checkbox" disabled=""\/> fim<\/span> depois\./,
  );
  // A comment ends nothing: the page still drops it, under the mark.
  assert.match(
    renderReview("Antes ||um <!-- nota --> segredo|| depois."),
    /data-spoiler="hidden"[^>]*>um {2}segredo<\/span> depois\./,
  );
  // The same HTML outside a spoiler is untouched.
  const outside = renderShowcase(
    "<details><summary>Título</summary>Corpo</details>\n\nUm <em>dois</em> <div>três</div>",
  );
  assert.match(
    outside,
    /<details class="md-details"><summary class="md-summary">Título<\/summary>Corpo<\/details>/,
  );
  assert.match(outside, /Um <em>dois<\/em>/);
  assert.match(outside, /<div>três<\/div>/);
  assert.doesNotMatch(outside, /&lt;|data-spoiler/);
  // In a comment (the comment dialect) HTML and an unclosed backtick are
  // words, under the mark like any other.
  const comment = renderToStaticMarkup(
    createElement(RichText, {
      text: "Antes ||um <div>segredo</div> `oculto|| depois.",
      dialect: "comment",
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(readable(comment), /segredo|oculto/);
  assert.match(readable(comment), /Antes[\s\S]*depois\./);
});

test("code is read as the page reads it, and a spoiler's tags never show in it", () => {
  // A code span that opens before a spoiler and closes inside it, over a
  // line break, is code on the page: its pipes are code, and the editor and
  // the page agree there is no spoiler.
  const straddle = "Antes `código\n||segredo` oculto|| depois.";
  for (const render of [renderReview, renderShowcase]) {
    const html = render(straddle);
    assert.doesNotMatch(html, /data-spoiler|&lt;\/?spoiler/);
    assert.match(html, /<code>código \|\|segredo<\/code> oculto\|\| depois\./);
  }
  assert.deepEqual(spoilerRanges(straddle), []);
  // A span over two lines inside a spoiler is one covered span.
  assert.match(
    renderReview("Antes ||um `segredo\noculto` fim|| depois."),
    /data-spoiler="hidden"[^>]*>um <code>segredo oculto<\/code> fim<\/span> depois\./,
  );
  // A mention in code over two lines is code, and an escaped backtick opens
  // no code, so the spoiler after it is covered.
  assert.match(renderReview("`a\n@bruna`"), /<code>a @bruna<\/code>/);
  assert.doesNotMatch(
    readable(renderReview("Antes \\`||segredo||` depois.")),
    /segredo/,
  );
  // Code the shield does not read as code (a block indented by four spaces,
  // a tilde fence, backticks that pair otherwise once a list item breaks the
  // paragraph) gives the tags back: the words are covered inside the code.
  const unseen = [
    "Antes\n\n    ||segredo||\n\ndepois.",
    "Antes\n\n~~~\n||segredo||\n~~~\n\ndepois.",
    "Antes `p\n- `a ||segredo `c` oculto|| depois.",
  ];
  for (const render of [renderReview, renderShowcase])
    for (const source of unseen) {
      const html = render(source);
      assert.doesNotMatch(html, /&lt;\/?spoiler/, source);
      assert.doesNotMatch(readable(html), /segredo|oculto/, source);
      assert.match(readable(html), /Antes[\s\S]*depois\./, source);
    }
  // Code that only shows a tag keeps it, inside a spoiler and out.
  const example = renderReview(
    'Use `</spoiler>` e ||um `<spoiler group="1">` e `</spoiler>` segredo|| depois.',
  );
  assert.match(example, /Use <code>&lt;\/spoiler&gt;<\/code> e /);
  assert.match(
    example,
    /data-spoiler="hidden"[^>]*>um <code>&lt;spoiler group=&quot;1&quot;&gt;<\/code> e <code>&lt;\/spoiler&gt;<\/code> segredo<\/span> depois\./,
  );
});

test("emphasis, a link or a table cell across a spoiler's edge is covered on both sides", () => {
  // Markdown put the spoiler's two tags at different depths, and the parser
  // closed the mark where the emphasis or the link ended.
  const samples = [
    "Antes *já ||segredo* oculto|| depois.",
    "Antes **já ||segredo** oculto|| depois.",
    "Antes ~~já ||segredo~~ oculto|| depois.",
    "Antes [já ||segredo](https://x.com) oculto|| depois.",
    "Antes ||segredo *oculto|| já* depois.",
  ];
  for (const render of [renderReview, renderShowcase])
    for (const source of samples) {
      const html = render(source);
      assert.doesNotMatch(readable(html), /segredo|oculto/, source);
      assert.match(readable(html), /Antes[\s\S]*depois\./, source);
      // The pieces are one spoiler: revealing one reveals the others.
      assert.deepEqual(
        [...new Set(html.match(/data-spoiler-group="\d+"/g))],
        ['data-spoiler-group="0"'],
        source,
      );
    }
  assert.match(
    renderShowcase(
      "| a | b |\n|---|---|\n| Antes ||segredo | oculto|| depois |",
    ),
    /<td>Antes <span[^>]*data-spoiler="hidden"[^>]*>segredo<\/span><\/td><td><span[^>]*data-spoiler="hidden"[^>]*>oculto<\/span> depois<\/td>/,
  );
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

test("a colon inside a line stays text, and the block alerts still render", () => {
  // remark-directive read `:word` as an inline directive: the word after the
  // colon was lost and the paragraph split around an empty block.
  const samples: [string, RegExp][] = [
    ["Final:Aerith morre", /<p>Final:Aerith morre<\/p>/],
    ["hora 10:30", /<p>hora 10:30<\/p>/],
    ["Veja:guia[aqui]{.x}", /<p>Veja:guia\[aqui\]\{\.x\}<\/p>/],
    ["http://x", /<p><a href="http:\/\/x"[^>]*>http:\/\/x<\/a><\/p>/],
  ];
  for (const render of [renderReview, renderShowcase])
    for (const [source, expected] of samples) {
      const html = render(source);
      assert.match(html, expected, source);
      assert.equal(html.match(/<p>/g)?.length, 1, source);
      assert.doesNotMatch(html, /<div>/, source);
    }
  // The block forms are untouched: a showcase draws its alert box, and a
  // review, which has no alerts, keeps the words.
  const container = ":::info\nTexto do alerta\n:::";
  assert.match(
    renderShowcase(container),
    /<div class="md-alert" data-tone="info">[\s\S]*<p>Texto do alerta<\/p><\/div><\/div>/,
  );
  assert.match(
    renderShowcase("::warning[Cuidado]"),
    /<div class="md-alert" data-tone="warning">[\s\S]*<div>Cuidado<\/div><\/div>/,
  );
  const review = renderReview(container);
  assert.doesNotMatch(review, /md-alert|:::/);
  assert.match(review, /<p>Texto do alerta<\/p>/);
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
