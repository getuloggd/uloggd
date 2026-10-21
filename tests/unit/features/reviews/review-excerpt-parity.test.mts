import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import {
  reviewExcerpt,
  reviewPlainText,
} from "@/features/reviews/review-excerpt.ts";

/**
 * Whatever the review's page covers, its card and its description never
 * show. The card's words (`reviewExcerpt`) and the description's
 * (`reviewPlainText`) are read from the same Markdown by a lighter reader
 * than the page's; the page is the authority on what a spoiler is. So each
 * input is rendered as the page renders it (`MarkdownContent`, the review
 * variant), the words inside its covered marks are collected, and none of
 * them may appear in the clear on the card or in the description, unless the
 * page also shows that word in the clear somewhere else.
 *
 * The fixed inputs are the shapes that leaked (a hand-typed `<spoiler>`, a
 * directive's fence carrying the pipes) and their neighbours; the loop after
 * them builds more from the same pieces, from a fixed seed, so it is the same
 * inputs on every run.
 */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function decode(html: string) {
  return html.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) =>
    name[0] === "#"
      ? String.fromCodePoint(
          name[1].toLowerCase() === "x"
            ? parseInt(name.slice(2), 16)
            : Number(name.slice(1)),
        )
      : (ENTITIES[name] ?? whole),
  );
}

const words = (text: string) =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) as string[]);

/** The page's covered words and the words it shows in the clear. */
function pageWords(markdown: string) {
  const html = renderToStaticMarkup(
    createElement(MarkdownContent, {
      content: markdown,
      lang: "pt-BR",
      variant: "review",
    }),
  );
  let clear = "";
  let covered = "";
  let at = 0;
  const opener = /<(\w+)\b[^>]*\bdata-spoiler="hidden"[^>]*>/g;
  for (;;) {
    opener.lastIndex = at;
    const open = opener.exec(html);
    if (!open) break;
    clear += html.slice(at, open.index);
    // The mark's own end: its tag's next close at the same depth.
    const name = open[1];
    const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, "g");
    tags.lastIndex = open.index + open[0].length;
    let depth = 1;
    let end = html.length;
    for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
      depth += tag[1] ? -1 : 1;
      if (depth === 0) {
        end = tag.index;
        at = tag.index + tag[0].length;
        break;
      }
    }
    if (depth !== 0) at = html.length;
    covered += " " + html.slice(open.index + open[0].length, end);
  }
  clear += html.slice(at);
  const text = (fragment: string) =>
    decode(fragment.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  return { covered: words(text(covered)), clear: words(text(clear)) };
}

function assertNoLeak(markdown: string) {
  const page = pageWords(markdown);
  const secrets = [...page.covered].filter((word) => !page.clear.has(word));
  const card = words(
    reviewExcerpt(markdown, Number.POSITIVE_INFINITY)
      .filter((part) => !part.spoiler)
      .map((part) => part.text)
      .join(" "),
  );
  const description = words(reviewPlainText(markdown));
  for (const secret of secrets) {
    assert.ok(
      !card.has(secret),
      `the card shows "${secret}" from ${JSON.stringify(markdown)}`,
    );
    assert.ok(
      !description.has(secret),
      `the description shows "${secret}" from ${JSON.stringify(markdown)}`,
    );
  }
  return secrets.length;
}

const FIXED = [
  // A hand-typed tag, which the review schema keeps and the page covers.
  "Bom jogo <spoiler>Aerith morre</spoiler> fim",
  "Bom jogo <SPOILER>Aerith morre</SPOILER> fim",
  'Bom jogo <Spoiler group="7">Aerith morre</Spoiler> fim',
  "Bom jogo <spoiler>Aerith morre e nunca fecha",
  "Bom jogo <spoiler>Aerith morre\n\nOutro parágrafo segredo2",
  "Bom jogo <spoiler>fora <spoiler>dentro</spoiler> depois</spoiler> fim",
  "Bom jogo <spoiler/>Aerith morre",
  "Bom jogo <spoiler>Aerith **morre** [no lago](https://x.y)</spoiler> fim",
  "<spoiler>\nAerith morre\n</spoiler>",
  "Abre </spoiler> fecha <spoiler>segredo3</spoiler>",
  "- item <spoiler>segredo4</spoiler>\n- outro",
  "# Título <spoiler>segredo5</spoiler>",
  "> citação <spoiler>segredo6</spoiler>",
  // A directive's fence that carries the pipes.
  "Bom jogo\n:::warning ||\nAerith morre\n||\n:::",
  "Bom jogo ||Aerith morre\n:::||",
  ":::info\n||segredo7|| e depois\n:::\nfim ||segredo8||",
  "||um\n:::\ndois|| três ||segredo9||",
  // Pipes across lines, in lists, quotes and headings.
  "Antes ||primeiro segredo10\n\nsegundo segredo11|| depois.",
  "Antes ||Plot:\n- Aerith dies|| depois.",
  "Antes ||Intro\n> quoted secret12|| depois.",
  "Antes ||Intro\n# heading secret13|| depois.",
  "1. um ||segredo14||\n2. dois",
  // Code: pipes in code are code, a spoiler's code is covered.
  "Use `a || b` e ||segredo15|| no fim",
  "||segredo16 `código`|| fim",
  "```\n|| não é spoiler ||\n```\ndepois ||segredo17||",
  "``a || b`` ||segredo18||",
  // Escaped pipes and stray pipes.
  "Isto \\|\\| não é ||segredo19||",
  "|||segredo20||| fim",
  "a | b || segredo21 || c",
  "| a | b |\n|---|---|\n| ||segredo22|| | c |",
  // Links and HTML around spoilers.
  "[link ||segredo23|| aqui](https://x.y) fim",
  "<b>negrito ||segredo24||</b> fim",
  "<div>\n||segredo25||\n</div>",
  "texto <!-- ||oculto|| --> e ||segredo26||",
  "<details><summary>abre</summary>||segredo27||</details>",
  "Mention @ana e ||segredo28 @bia||",
  "![capa](https://x.png) ||segredo29|| !game:mini(zelda)",
  '<spoilerimg src="https://x.png" alt="segredo30" /> e ||segredo31||',
];

test("the card and the description never show what the page covers", () => {
  let checked = 0;
  for (const markdown of FIXED) checked += assertNoLeak(markdown);
  // The inputs do cover words: a check over nothing would pass by itself.
  assert.ok(checked > FIXED.length, String(checked));
});

/** A small seeded generator (mulberry32), so the loop is the same every run. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  " ",
  " ",
  "\n",
  "\n\n",
  "||",
  "||",
  "|",
  "\\|",
  "<spoiler>",
  "</spoiler>",
  "<SPOILER>",
  "<spoiler/>",
  ":::warning",
  ":::",
  "`",
  "```\n",
  "**",
  "_",
  "# ",
  "- ",
  "> ",
  "1. ",
  "---",
  "[",
  "](https://x.y)",
  "<b>",
  "</b>",
  "<div>",
  "</div>",
  "<!--",
  "-->",
  "@ana",
  "palavra",
  "jogo",
];

test("nor for inputs built from the same pieces", () => {
  const random = seeded(20261020);
  let checked = 0;
  for (let round = 0; round < 400; round++) {
    let markdown = "";
    const count = 4 + Math.floor(random() * 14);
    for (let piece = 0; piece < count; piece++)
      markdown +=
        random() < 0.3
          ? `zq${round}x${piece}`
          : PIECES[Math.floor(random() * PIECES.length)];
    checked += assertNoLeak(markdown);
  }
  assert.ok(checked > 0);
});
