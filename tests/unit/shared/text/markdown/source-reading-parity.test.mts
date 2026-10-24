import assert from "node:assert/strict";
import test from "node:test";
import {
  readText,
  sanitized,
  type HastNode,
} from "@/shared/text/markdown/codec/reading";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import {
  readSource,
  sourceReader,
} from "@/shared/text/markdown/source-reading";
import { RICH_TEXT_CORPUS } from "./corpus.mts";
import { CONSTRUCT_SAMPLES, RENDERER_SAMPLES } from "./source-constructs.mts";

/**
 * The source field draws what the page draws (docs/architecture/rich-text.md,
 * section 3, "Compact field"): each text is read by the field
 * (`readSource`) and by the page's own steps (`readText`, then its
 * sanitizer), and the two must show the same characters with the same
 * looks. The field's markers are its syntax, which the page does not show;
 * whitespace aside, what is left of the field's text is the page's text,
 * each character bold, italic, struck, code, in a code block, covered,
 * a mention, a link, a heading, a quote, a table cell or a game on both or
 * on neither.
 *
 * The texts are the corpus in every dialect (the compact field's and the
 * long editors'), a sample of every construct the tables in
 * `source-constructs.mts` name (so a dialect that gains a construct the
 * field draws otherwise than its page fails here), and the cases the
 * review and the edge probes of 2026-10-24 found apart.
 */

const FIELD_DIALECTS: DialectName[] = [
  "comment",
  "caption",
  "bio",
  "thought",
  "note",
  "review",
  "showcase",
];

type Look =
  | "strong"
  | "em"
  | "strike"
  | "code"
  | "block"
  | "spoiler"
  | "mention"
  | "link"
  | "heading"
  | "quote"
  | "table"
  | "game";
type Cell = { character: string; at?: number; looks: Set<Look> };

/**
 * The page's characters and their looks, from its sanitized tree. A
 * Markdown picture (`![capa](...)`) shows its description in the field, so
 * it counts here; a picture written as HTML is its tag in the field, and
 * its description is the picture's alone. A showcase game is drawn from
 * its element's attribute (`markdown-content.tsx`), which the field shows
 * as typed, and nothing it holds is drawn; under a spoiler it is covered.
 */
function pageCells(tree: HastNode, text: string) {
  const cells: Cell[] = [];
  const push = (value: string, looks: Set<Look>) => {
    for (const character of value.split(""))
      cells.push({ character, looks: new Set(looks) });
  };
  const walk = (node: HastNode, looks: Set<Look>, inPre: boolean) => {
    if (node.type === "text") return push(node.value ?? "", looks);
    if (node.type !== "element" && node.type !== "root") return;
    const tag = node.tagName ?? "";
    const next = new Set(looks);
    if (tag === "game-card" || tag === "game-grid") {
      // One a spoiler covers is the band until it is revealed, and the
      // field draws it so (a chip's fill cannot stand on the band).
      if (!looks.has("spoiler")) next.add("game");
      const slugs = tag === "game-card" ? "slug" : "slugs";
      return push(String(node.properties?.[slugs] ?? ""), next);
    }
    if (tag === "strong" || tag === "b" || tag === "summary")
      next.add("strong");
    if (tag === "em" || tag === "i") next.add("em");
    if (tag === "del" || tag === "s" || tag === "strike") next.add("strike");
    if (tag === "code" && !inPre) next.add("code");
    if (tag === "pre") next.add("block");
    if (tag === "spoiler") next.add("spoiler");
    if (tag === "a") next.add("link");
    if (/^h[1-6]$/.test(tag)) next.add("heading");
    if (tag === "blockquote") next.add("quote");
    if (tag === "table") next.add("table");
    if (tag === "mention") {
      // Drawn as `@name`.
      next.add("mention");
      push("@", next);
    }
    if (tag === "img") {
      const alt = String(node.properties?.alt ?? "");
      next.add("link");
      if (text.includes(`![${alt}]`)) push(alt, next);
      return;
    }
    for (const child of node.children ?? [])
      walk(child, next, inPre || tag === "pre");
  };
  walk(tree, new Set(), false);
  return cells;
}

// What the field shows dimmed, as syntax the page does not show.
const HIDDEN = new Set([
  "marker",
  "codeOpen",
  "codeClose",
  "spoilerOpen",
  "spoilerClose",
  "url",
]);
const INLINE: Record<string, Look> = {
  strong: "strong",
  emphasis: "em",
  strike: "strike",
  code: "code",
  spoiler: "spoiler",
  mention: "mention",
  link: "link",
  game: "game",
};
const REFERENCE =
  /^&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});$/;

/** The field's characters as the page would show them, with their looks. */
function fieldCells(text: string, dialect: DialectName) {
  const reading = readSource(text, dialect);
  const looks = Array.from({ length: text.length }, () => new Set<Look>());
  const hidden = new Array<boolean>(text.length).fill(false);
  // A reference is dimmed in the field and its character on the page.
  const references = new Map<number, [number, string]>();
  for (const { from, to, look } of reading.marks) {
    for (let at = from; at < to; at++)
      if (HIDDEN.has(look)) hidden[at] = true;
      else if (INLINE[look]) looks[at].add(INLINE[look]);
    const raw = text.slice(from, to);
    if (look === "marker" && REFERENCE.test(raw)) {
      type Parsed = { value?: string; children?: Parsed[] };
      const words = (node: Parsed): string =>
        node.value ?? (node.children ?? []).map(words).join("");
      const tree = sourceReader(dialect).parse(raw) as unknown as Parsed;
      references.set(from, [to, words(tree)]);
    }
  }
  for (const [line, set] of reading.lines) {
    const start = reading.lineStarts[line];
    const end =
      line + 1 < reading.lineStarts.length
        ? reading.lineStarts[line + 1] - 1
        : text.length;
    for (let at = start; at < end; at++) {
      if (set.has("code")) looks[at].add("block");
      if (set.has("heading")) looks[at].add("heading");
      if (set.has("quote")) looks[at].add("quote");
      if (set.has("table")) looks[at].add("table");
    }
  }
  const cells: Cell[] = [];
  for (let at = 0; at < text.length; at++) {
    const reference = references.get(at);
    if (reference) {
      for (const character of reference[1].split(""))
        cells.push({ character, at, looks: new Set(looks[at]) });
      at = reference[0] - 1;
      continue;
    }
    if (!hidden[at]) cells.push({ character: text[at], at, looks: looks[at] });
  }
  return cells;
}

const shown = (looks: Set<Look>) => [...looks].sort().join("+") || "plain";

/** Where the field and the page part, or null where they agree. */
function difference(text: string, dialect: DialectName) {
  const page = pageCells(
    sanitized(readText(text, dialect).tree, dialect),
    text,
  ).filter((cell) => cell.character.trim());
  const field = fieldCells(text, dialect).filter((cell) =>
    cell.character.trim(),
  );
  const pageText = page.map((cell) => cell.character).join("");
  const fieldText = field.map((cell) => cell.character).join("");
  if (pageText !== fieldText)
    return `the page shows ${JSON.stringify(pageText)}, the field ${JSON.stringify(fieldText)}`;
  const apart = field
    .map((cell, index) =>
      shown(cell.looks) === shown(page[index].looks)
        ? null
        : `${JSON.stringify(cell.character)} at ${cell.at}: field ${shown(cell.looks)}, page ${shown(page[index].looks)}`,
    )
    .filter(Boolean);
  return apart.length ? apart.slice(0, 4).join("; ") : null;
}

/**
 * The texts the review and the edge probe found the field and the page
 * reading apart (each fixed since), and their neighbours.
 */
const FOUND_APART = [
  // A line inside a spoiler starts with the spoiler's tag on the page, so
  // it starts no list item, heading, quote, fence or table.
  "Antes ||Plot:\n- Aerith dies|| depois.",
  "||Plot twist:\n```\nboss = Aerith\n```\nShe dies.||",
  "||Plot twist:\n```js\nboss = Aerith\n```\nShe dies.||",
  "||Intro\n# heading||",
  "||Intro\n> quoted secret||",
  "||a\n- b||",
  "||a\n1. b||",
  "- ||a\n- b||",
  "x ||a\n  - b||",
  "||\n```\nx\n```\n||",
  "||a\n| b | c |\n|---|---|\n| 1 | 2 |||",
  "||a\n~~~\nx\n~~~\nb||",
  "> ||q\n> r||",
  "> quote ||secret\n> > deeper secret||",
  // Bars in code the shield does not know (tildes, an open fence, a fence
  // in a list item) are a spoiler, covered in the code on both.
  "~~~js\nif (a || b || c) {}\n~~~",
  "```js\nif (a || b || c) {}",
  "- ```\n  ||x||\n- y ||z||",
  "```a\nb```\n||x||",
  // Mentions as the page finds them: in the words of a compact text, in
  // the text of a note.
  "@ana\\_bob",
  "x\\@ana",
  "a&#95;@ana",
  "&#64;ana",
  "\\@ana e \\\\@bia",
  // A note: no table, the author's HTML its page keeps, a closing fence
  // indented as code, a row with more cells than its head.
  "| a | b |\n|---|---|\n| 1 | 2 |",
  "| a | b |\n|---|:-:|\n| `|` | **c** |",
  "| a |\n|---|\n| \\| |",
  "Um <strong>dois</strong>, <em>três</em>, <del>quatro</del>, <code>cinco</code> e <b>seis</b>",
  "<spoiler>x</spoiler> e <spoiler>nunca fecha",
  "Bom jogo <spoiler/>Aerith morre",
  "<h2>título</h2>\n\n<blockquote>citação</blockquote>",
  "Antes ||um <div>segredo</div> e <em>um</em> oculto|| depois.",
  "<!-- nota\n\nTexto",
  "[^1]: ninguém chama esta nota",
  "::tip[Dica rápida]",
  ":::warning ||\nAerith morre\n||\n:::",
  "| a | b |\n|---|---|\n| ||segredo|| | c |",
  "```\n    ```",
  "&#x1F600; &#128512;",
  // The showcase, before its field drew what its page does (the probe of
  // 2026-10-24 found 36 texts apart, the corpus's among them): the author's
  // HTML its sanitizer keeps, the game shortcodes and their elements, a
  // disclosure's title.
  "um <strong>dois</strong> e <em>tres</em> e <b>quatro</b>",
  "<details>\n<summary>Mais</summary>\n\nTexto *x*.\n\n</details>",
  "<center>\n\n**Bem-vindo**\n\n</center>",
  "!game(celeste) e !game:grid(a, b+)",
  "<i>leve</i>, <s>riscado</s> e <strike>antigo</strike>",
  '<game-card slug="celeste" variant="mini"></game-card> e <game-grid slugs=\'a, b\'></game-grid>',
  "**!game(a_b_)** e [!game(c)](https://x.y) e ||!game(d)||",
  "<spoiler>!game(s)</spoiler> e !game(t)",
  "- [x] platinar\n- [ ] zerar",
];

/**
 * Where the page itself is wrong, in code the field does not share: the
 * field draws what the text means, and the fix is named. The last test
 * fails once a fault is mended, so the entry goes.
 */
const PAGE_FAULTS: Array<{
  dialects: DialectName[];
  text: string;
  why: string;
}> = [
  ...["\\||x||", "||x\\||", "||a\\\nb||", "**||a\\||**"].map((text) => ({
    dialects: ["comment", "note", "review", "showcase"] as DialectName[],
    text,
    why: "spoiler-syntax.ts writes a spoiler's tag right after the author's backslash (`wrapSpoiler`, `coverSpoilers`), which escapes the tag: the page prints `<spoiler ...>` and the words in the clear",
  })),
  ...["~~~\n@ana\n~~~", "    @ana"].map((text) => ({
    dialects: ["note", "review", "showcase"] as DialectName[],
    text,
    why: "`processContent` writes `<mention>` into code the shield's pattern does not know (tildes, an indent), and the page prints the tags in the code",
  })),
  ...["~~~\n!game(celeste)\n~~~", "    !game(celeste)"].map((text) => ({
    dialects: ["showcase"] as DialectName[],
    text,
    why: "`processContent` writes a game's element into code the shield's pattern does not know (tildes, an indent), and the page prints the tags in the code",
  })),
];

const faulty = (dialect: DialectName, text: string) =>
  PAGE_FAULTS.some(
    (fault) => fault.text === text && fault.dialects.includes(dialect),
  );

/**
 * What the page writes that the text does not hold: a full page's
 * footnotes (the note's, the review's, the showcase's) gathered at its end
 * under a heading the page writes, with a link back.
 */
const generated = (dialect: DialectName, text: string) =>
  DIALECTS[dialect].renderer !== "compact" &&
  /\[\^[^\]\s]+\](?!:)/.test(text) &&
  /^\[\^[^\]\s]+\]:/m.test(text);

/** Each text in each dialect, once; a thought holds one line. */
function cases() {
  const texts = [
    ...RICH_TEXT_CORPUS.map((entry) => entry.text),
    ...Object.values(CONSTRUCT_SAMPLES),
    ...Object.values(RENDERER_SAMPLES),
    ...FOUND_APART,
  ];
  const seen = new Set<string>();
  const all: Array<[DialectName, string]> = [];
  for (const dialect of FIELD_DIALECTS)
    for (const each of texts) {
      const text = DIALECTS[dialect].multiline
        ? each
        : each.replace(/\r\n?|\n/g, " ");
      const key = `${dialect}\u0000${text}`;
      if (seen.has(key) || faulty(dialect, text) || generated(dialect, text))
        continue;
      seen.add(key);
      all.push([dialect, text]);
    }
  return all;
}

test("the field shows each text as its page does, in every dialect", () => {
  const apart: string[] = [];
  for (const [dialect, text] of cases()) {
    const found = difference(text, dialect);
    if (found) apart.push(`${dialect} ${JSON.stringify(text)}: ${found}`);
  }
  assert.deepEqual(apart, []);
});

test("each page fault set aside above is still the page's", () => {
  for (const { dialects, text, why } of PAGE_FAULTS)
    for (const dialect of dialects)
      assert.ok(
        difference(text, dialect),
        `${dialect} ${JSON.stringify(text)} reads alike now (${why}): take it out of PAGE_FAULTS`,
      );
});
