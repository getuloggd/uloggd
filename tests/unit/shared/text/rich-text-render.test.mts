import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RichText,
  type CompactDialectName,
} from "@/components/shared/rich-text/rich-text";

/**
 * `RichText`, the compact texts' renderer (docs/architecture/rich-text.md,
 * section 6): a comment draws bold, italic, code, lists, spoilers, mentions
 * and emoji, and never more; nothing an author types becomes HTML of its
 * own; and it draws on the server, where a code block is plain.
 */

const COMPACT: readonly CompactDialectName[] = [
  "comment",
  "caption",
  "bio",
  "thought",
];

const draw = (
  text: string,
  dialect: CompactDialectName = "comment",
  lang: "pt-BR" | "en" | "es" = "pt-BR",
) => renderToStaticMarkup(createElement(RichText, { text, dialect, lang }));

/**
 * The drawing without its classes and its element's hook (held on its own
 * below): the elements and their words.
 */
const bare = (html: string) =>
  html
    .replace(/ class="[^"]*"/g, "")
    .replace(/^<div data-rich-text="">/, "<div>");

/** The text as React writes it into the page: `<`, `>`, `&`, `"` escaped. */
const escaped = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Every element drawn, with its attributes. */
function elements(html: string) {
  return [...html.matchAll(/<([a-z][a-z0-9-]*)((?:\s[^>]*?)?)\/?>/g)].map(
    ([, tag, rest]) => ({
      tag,
      attributes: Object.fromEntries(
        [...rest.matchAll(/([a-zA-Z-:]+)(?:="([^"]*)")?/g)].map(
          ([, name, value]) => [name, value ?? ""],
        ),
      ),
    }),
  );
}

test("a comment draws bold, italic, code, lists, spoilers, mentions and emoji", () => {
  assert.equal(
    bare(draw("**negrito** *itálico* _também_ `código`")),
    "<div><p><strong>negrito</strong> <em>itálico</em> <em>também</em> <code>código</code></p></div>",
  );
  assert.equal(
    bare(draw("- um\n- dois")),
    "<div><ul>\n<li>um</li>\n<li>dois</li>\n</ul></div>",
  );
  assert.equal(
    bare(draw("3. três\n4. quatro")),
    '<div><ol start="3">\n<li>três</li>\n<li>quatro</li>\n</ol></div>',
  );
  assert.equal(
    bare(draw("```\nfor (a < b) {}\n```")),
    "<div><pre><code>for (a &lt; b) {}\n</code></pre></div>",
  );
  assert.match(
    draw("Valeu @Ana_Silva!"),
    /<p>Valeu <a class="user-mention" href="\/pt-BR\/u\/ana_silva">@Ana_Silva<\/a>!<\/p>/,
  );
  assert.match(
    draw("bom 😀"),
    /<p>bom <img class="twemoji" src="https:\/\/cdn\.jsdelivr\.net\/gh\/jdecked\/twemoji@[^"]+\/1f600\.svg" alt="😀"/,
  );
  assert.match(draw("||x||"), /data-spoiler="hidden"[^>]*>x<\/span>/);
  assert.match(draw("||x||", "comment", "en"), /aria-label="Reveal spoiler"/);
  assert.match(draw("||x||", "comment", "es"), /aria-label="Revelar spoiler"/);
});

test("lines and blank lines keep the spacing they were written with", () => {
  // A line break is a break; a blank line a new paragraph; each further
  // blank line a spacer between them, as the full renderers count.
  assert.equal(bare(draw("a\nb")), "<div><p>a<br/>\nb</p></div>");
  assert.equal(bare(draw("a\n\nb")), "<div><p>a</p>\n<p>b</p></div>");
  assert.equal(
    bare(draw("a\n\n\n\nb")),
    "<div><p>a</p>\n<br/>\n<br/>\n<p>b</p></div>",
  );
  // Nothing at the ends, and nothing at all for an empty text.
  assert.equal(bare(draw("\n\n\na\n\n\n")), "<div><p>a</p></div>");
  assert.equal(draw("  \n "), "");
  // Blocks a line apart, a spacer one more line, never a first block.
  const html = draw("a\n\nb");
  assert.ok(
    html.includes("[&amp;&gt;:not(br):not(:first-child)]:mt-[1lh]"),
    html,
  );
});

test("one spoiler over two paragraphs is revealed as one", () => {
  const html = draw("antes ||um\n\ndois|| depois");
  const groups = [...html.matchAll(/data-spoiler-group="([^"]+)"/g)].map(
    ([, group]) => group,
  );
  assert.equal(groups.length, 2);
  assert.equal(new Set(groups).size, 1);
  assert.match(html, /<p>antes <span[^>]*>um<\/span><\/p>/);
  assert.match(html, /<p><span[^>]*>dois<\/span> depois<\/p>/);
});

test("the moderation console shows a spoiler with its mark", async () => {
  // Evidence is labelled rather than hidden: the covered words can be what
  // was reported, so they are drawn revealed, the trace still on them.
  const html = renderToStaticMarkup(
    createElement(RichText, {
      text: "o fim: ||o chefe\n\nmorre|| mesmo",
      dialect: "comment",
      lang: "pt-BR",
      showSpoilers: true,
    }),
  );
  assert.match(html, /<span[^>]*data-spoiler="revealed"[^>]*>o chefe<\/span>/);
  assert.match(html, /<span[^>]*data-spoiler="revealed"[^>]*>morre<\/span>/);
  assert.doesNotMatch(html, /role="button"|data-spoiler="hidden"|Revelar/);
  // Everywhere else a spoiler waits behind its cover.
  assert.match(draw("||x||"), /data-spoiler="hidden"/);
  // Every comment the console draws is drawn that way.
  for (const file of [
    "src/features/moderation/components/account-panel.tsx",
    "src/features/moderation/components/moderation-dialogs.tsx",
    "src/features/moderation/components/report-target.tsx",
  ]) {
    const source = await readFile(path.join(process.cwd(), file), "utf8");
    const drawn = [...source.matchAll(/<RichText\b[^>]*?\/>/gs)];
    assert.ok(drawn.length > 0, file);
    for (const [element] of drawn)
      assert.match(element, /\bshowSpoilers\b/, `${file}: ${element}`);
  }
});

test("never more than the dialect: everything else comes back as its text", () => {
  // One line each: the paragraph holds the text exactly.
  const lines = [
    "# título",
    "## outro",
    "> citação",
    "![capa](https://x.com/capa.png)",
    "[link](https://x.com)",
    "<b>x</b>",
    "<https://x.com>",
    "https://x.com/sem-link",
    "---",
    "***",
    "<div>bloco</div>",
  ];
  for (const dialect of COMPACT)
    for (const text of lines)
      assert.equal(
        bare(draw(text, dialect)),
        `<div><p>${escaped(text)}</p></div>`,
        `${dialect}: ${text}`,
      );
  for (const dialect of COMPACT) {
    // A setext heading is a line and its underline.
    assert.equal(
      bare(draw("Título\n===", dialect)),
      "<div><p>Título<br/>\n===</p></div>",
    );
    // A table is its lines.
    assert.equal(
      bare(draw("| a | b |\n| - | - |\n| 1 | 2 |", dialect)),
      "<div><p>| a | b |<br/>\n| - | - |<br/>\n| 1 | 2 |</p></div>",
    );
    // An indented block is a paragraph, not code.
    assert.equal(
      bare(draw("texto\n\n    recuado", dialect)),
      "<div><p>texto</p>\n<p>recuado</p></div>",
    );
    // A reference definition is its text, and nothing links to it.
    assert.doesNotMatch(draw("[a]\n\n[a]: https://x.com", dialect), /<a /);
  }
  // Spoilers, lists and code are the comment's: a caption has no spoiler,
  // and the bio and the thought hold only bold, italic and mentions.
  assert.match(draw("||x||", "comment"), /data-spoiler="hidden"/);
  for (const dialect of ["caption", "bio", "thought"] as const)
    assert.equal(bare(draw("||x||", dialect)), "<div><p>||x||</p></div>");
  for (const dialect of ["bio", "thought"] as const) {
    assert.equal(bare(draw("- item", dialect)), "<div><p>- item</p></div>");
    assert.equal(bare(draw("`x`", dialect)), "<div><p>`x`</p></div>");
  }
});

test("nothing an author types becomes markup of its own", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    "[x](javascript:alert(1))",
    "[x](JaVaScRiPt:alert(1) 'título')",
    "<javascript:alert(1)>",
    "javascript:alert(1)",
    "![x](javascript:alert(1))",
    '<iframe src="https://evil.example"></iframe>',
    "<svg onload=alert(1)></svg>",
    "<details open ontoggle=alert(1)>x</details>",
    "<style>*{display:none}</style>",
    "<<script>script>alert(1)<</script>/script>",
    "<!-- --><script>alert(1)</script>",
    "&lt;script&gt;alert(1)&lt;/script&gt;",
    "&#60;script&#62;alert(1)&#60;/script&#62;",
    "\\<script>alert(1)\\</script>",
    "||<img src=x onerror=alert(1)>||",
    "||</spoiler><script>alert(1)</script>||",
    '<spoiler group="x" onclick="alert(1)">x</spoiler>',
    "<mention>ana</mention>",
    "```\n</code></pre><script>alert(1)</script>\n```",
    "`</code><script>alert(1)</script>`",
    '```js" onmouseover="alert(1)\nx\n```',
    '- <a href="javascript:alert(1)">x</a>',
    "**<img src=x onerror=alert(1)>**",
    "@ana<script>alert(1)</script>",
    "[a]: javascript:alert(1)\n\n[a]",
  ];
  const allowed: Record<string, readonly string[]> = {
    // The text's own element, with its hook (only there, below).
    div: ["class", "data-rich-text"],
    p: [],
    br: [],
    strong: [],
    em: [],
    code: ["class"],
    pre: ["class"],
    ul: [],
    ol: ["start"],
    li: [],
    // The spoiler mark.
    span: [
      "role",
      "tabindex",
      "data-ui",
      "data-spoiler",
      "aria-label",
      "data-spoiler-group",
      "class",
    ],
    // A mention.
    a: ["class", "href"],
    // An emoji.
    img: ["class", "src", "alt", "draggable", "loading", "decoding"],
  };
  for (const dialect of COMPACT)
    for (const text of attacks) {
      const html = draw(text, dialect);
      assert.equal(
        html.match(/data-rich-text/g)?.length ?? 0,
        html ? 1 : 0,
        `${dialect}: ${text}`,
      );
      for (const { tag, attributes } of elements(html)) {
        const label = `${dialect}: ${text} drew <${tag}>`;
        assert.ok(tag in allowed, label);
        for (const name of Object.keys(attributes))
          assert.ok(allowed[tag].includes(name), `${label} with ${name}`);
        if (tag === "a") {
          assert.equal(attributes.class, "user-mention", label);
          assert.match(attributes.href, /^\/pt-BR\/u\/[a-z0-9_]+$/, label);
        }
        if (tag === "img") {
          assert.equal(attributes.class, "twemoji", label);
          assert.match(
            attributes.src,
            /^https:\/\/cdn\.jsdelivr\.net\/gh\/jdecked\/twemoji@/,
            label,
          );
        }
        if (tag === "code" && attributes.class !== undefined)
          assert.match(attributes.class, /^language-[\w#+.-]+$/, label);
      }
    }
  // What the author wrote is still there, as text.
  assert.match(
    draw("<script>alert(1)</script>"),
    /&lt;script&gt;alert\(1\)&lt;\/script&gt;/,
  );
  assert.match(
    draw("[x](javascript:alert(1))"),
    /\[x\]\(javascript:alert\(1\)\)/,
  );
});

test("its element carries the hook the older stylesheets scope with", () => {
  // A page's rules for the plain text (`white-space: pre-line`, a margin on
  // every paragraph) skip what is inside `[data-rich-text]`.
  for (const dialect of COMPACT)
    assert.match(
      draw("**oi**\n\ntudo bem", dialect),
      /^<div data-rich-text="" class="[^"]*"><p>/,
      dialect,
    );
  // A caller's attributes stay, and cannot take the hook away.
  const withContext = {
    text: "oi",
    dialect: "bio" as const,
    lang: "pt-BR" as const,
    "data-context-text": "oi",
  };
  assert.match(
    renderToStaticMarkup(createElement(RichText, withContext)),
    /^<div data-context-text="oi" data-rich-text="" class="/,
  );
});

test("a spoiler over code is covered in its code block, as on a review", () => {
  // Bars in a fence of tildes (how the full editor covers a code block) or
  // in a fence left open: the code block drew its code's text alone, the
  // covered words in the clear and the bars gone (`if (a  b  c) {}`).
  for (const text of [
    "~~~js\nif (a || b || c) {}\n~~~",
    "```js\nif (a || b || c) {}",
    "Antes\n\n~~~\n||segredo||\n~~~\n\ndepois.",
  ]) {
    const html = draw(text);
    assert.match(
      html,
      /<pre class="[^"]*"><code[^>]*>[^]*<span role="button"[^>]*data-spoiler="hidden"/,
      text,
    );
  }
  // Code with no spoiler is the plain block it was.
  assert.doesNotMatch(draw("~~~\nif (a | b) {}\n~~~"), /data-spoiler/);
});

test("it draws on the server, a code block as plain monospace", async () => {
  assert.equal(typeof window, "undefined");
  // A known language keeps its name for the client, which colours it; the
  // server draws the code alone.
  const html = draw("```ts\nconst a: number = 1;\n```");
  assert.match(
    html,
    /<pre class="[^"]*"><code class="language-ts">const a: number = 1;\n<\/code><\/pre>/,
  );
  assert.doesNotMatch(html, /<span class="hljs-/);
  const source = await readFile(
    path.join(process.cwd(), "src/components/shared/rich-text/rich-text.tsx"),
    "utf8",
  );
  // A server component: no client directive and no hooks of its own.
  assert.doesNotMatch(source, /^\s*["']use client["']/m);
  assert.doesNotMatch(source, /\buse[A-Z]\w*\(/);
  // The highlighter is loaded by the client's code block, on demand only.
  const block = await readFile(
    path.join(process.cwd(), "src/components/shared/rich-text/code-block.tsx"),
    "utf8",
  );
  assert.match(block, /^"use client";/);
  assert.match(block, /import\("@\/shared\/text\/markdown\/highlight"\)/);
  // Nor for a block drawn with a spoiler over its code.
  assert.match(block, /if \(!language \|\| drawn\) return;/);
  assert.doesNotMatch(block, /^import[^;]*["']lowlight["']/m);
  assert.doesNotMatch(block, /^import[^;]*highlight["'];/m);
});
