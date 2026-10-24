import type {
  InlineLook,
  LineLook,
} from "@/shared/text/markdown/source-reading";

/**
 * The constructs a compact field's reading can accept, each with a text
 * that uses it and how the field draws it (docs/architecture/rich-text.md,
 * section 3, "Compact field"). `source-reading.test.mts` checks each row
 * against the dialects that read the construct, and fails when a dialect
 * reads one with no row; `source-reading-parity.test.mts` draws every
 * sample through the page too, in every dialect.
 */

export type Expect = Array<[string, InlineLook] | [`line ${number}`, LineLook]>;

/**
 * Every construct a field's reading can accept, with a text that uses it
 * and how it must be drawn: `[characters, look]` (some run of exactly those
 * characters has the look) or `[line n, look]`. The same table is in
 * docs/architecture/rich-text.md, section 3. A construct with no row fails
 * `source-reading.test.mts`, so a dialect cannot gain one the field leaves
 * undrawn.
 */
export const CONSTRUCTS: Record<
  string,
  {
    sample: string;
    expect: Expect;
    /** What only this construct draws, when the sample needs others too. */
    own?: Expect;
  }
> = {
  attention: {
    sample: "**forte** e *leve* e _também_",
    expect: [
      ["**", "marker"],
      ["forte", "strong"],
      ["*", "marker"],
      ["leve", "emphasis"],
      ["_", "marker"],
      ["também", "emphasis"],
    ],
  },
  codeText: {
    sample: "use `x = 1` aqui",
    expect: [
      ["`", "codeOpen"],
      ["x = 1", "code"],
      ["`", "codeClose"],
    ],
  },
  codeFenced: {
    sample: "```js\nconst a = 1;\n```",
    expect: [
      ["```js", "marker"],
      ["```", "marker"],
      ["line 0", "codeStart"],
      ["line 1", "code"],
      ["line 2", "codeEnd"],
    ],
  },
  codeIndented: {
    sample: "texto\n\n    código",
    expect: [["line 2", "code"]],
  },
  list: {
    sample: "- um\n- dois\n\n1. primeiro\n2) segundo",
    expect: [
      ["-", "marker"],
      ["1.", "marker"],
      ["2)", "marker"],
    ],
  },
  headingAtx: {
    sample: "## Título ##",
    expect: [
      ["##", "marker"],
      ["line 0", "heading"],
    ],
  },
  setextUnderline: {
    sample: "Título\n===",
    expect: [
      ["===", "marker"],
      ["line 0", "heading"],
      ["line 1", "heading"],
    ],
  },
  blockQuote: {
    sample: "> citação\n> > dentro",
    expect: [
      ["> ", "marker"],
      ["> > ", "marker"],
      ["line 0", "quote"],
      ["line 1", "quote"],
    ],
  },
  thematicBreak: {
    sample: "antes\n\n---\n\ndepois",
    expect: [["---", "marker"]],
  },
  htmlFlow: {
    sample: "<div>\nbloco\n</div>",
    expect: [
      ["<div>", "marker"],
      ["</div>", "marker"],
    ],
  },
  // A tag the note's page keeps draws what it holds; one it drops (`b`)
  // leaves its words plain.
  htmlText: {
    sample: "um <b>dois</b> <strong>três</strong>",
    expect: [
      ["<b>", "marker"],
      ["</b>", "marker"],
      ["<strong>", "marker"],
      ["três", "strong"],
    ],
  },
  labelStartLink: {
    sample: "[site](https://example.com)",
    expect: [
      ["[", "marker"],
      ["site", "link"],
      ["](", "marker"],
      ["https://example.com", "url"],
      [")", "marker"],
    ],
  },
  labelStartImage: {
    sample: "![capa](https://example.com/a.png)",
    expect: [
      ["![", "marker"],
      ["capa", "link"],
      ["https://example.com/a.png", "url"],
    ],
  },
  // The end of a link or an image: drawn with them (above), and nothing
  // where their starts are switched off.
  labelEnd: {
    sample: "[site](https://example.com)",
    expect: [["](", "marker"]],
  },
  autolink: {
    sample: "<https://example.com>",
    expect: [
      ["<", "marker"],
      ["https://example.com", "link"],
      [">", "marker"],
    ],
  },
  definition: {
    sample: "[r]: https://example.com",
    expect: [["[r]: https://example.com", "marker"]],
  },
  characterEscape: {
    sample: "\\*sem itálico\\*",
    expect: [["\\", "marker"]],
  },
  characterReference: {
    sample: "a &amp; b",
    expect: [["&amp;", "marker"]],
  },
  hardBreakEscape: {
    sample: "linha\\\noutra",
    expect: [["\\", "marker"]],
  },
  // A paragraph's text and a line break: the text as written, a line of
  // its own; nothing to draw.
  content: { sample: "um parágrafo", expect: [] },
  lineEnding: { sample: "um\ndois", expect: [] },
  strikethrough: {
    sample: "~~riscado~~ e ~um~",
    expect: [
      ["~~", "marker"],
      ["riscado", "strike"],
      ["~", "marker"],
      ["um", "strike"],
    ],
  },
  // The note's page keeps no table (the review renderer's sanitizer drops
  // its tags and keeps the words), so only the pipes and the row under the
  // head are the table's; `source-reading.test.mts` draws the table's lines
  // where the page keeps one.
  table: {
    sample: "| a | b |\n| - | :-: |\n| 1 | 2 |",
    expect: [
      ["|", "marker"],
      ["| - | :-: |", "marker"],
    ],
  },
  tasklistCheck: {
    sample: "- [ ] zerar\n- [x] platinar",
    expect: [
      ["-", "marker"],
      ["[ ]", "marker"],
      ["[x]", "marker"],
    ],
    own: [
      ["[ ]", "marker"],
      ["[x]", "marker"],
    ],
  },
  wwwAutolink: {
    sample: "veja www.example.com",
    expect: [["www.example.com", "link"]],
  },
  protocolAutolink: {
    sample: "veja https://example.com",
    expect: [["https://example.com", "link"]],
  },
  emailAutolink: {
    sample: "escreva para ana@example.com",
    expect: [["ana@example.com", "link"]],
  },
  gfmFootnoteCall: {
    sample: "texto[^1]\n\n[^1]: nota",
    expect: [
      ["[^", "marker"],
      ["1", "link"],
    ],
  },
  gfmPotentialFootnoteCall: {
    sample: "texto[^1]\n\n[^1]: nota",
    expect: [["1", "link"]],
  },
  // A note a call names: its label dimmed. One no call names is not drawn
  // on the page, and is dimmed whole.
  gfmFootnoteDefinition: {
    sample: "texto[^1]\n\n[^1]: nota\n\n[^2]: sozinha",
    expect: [
      ["[^1]:", "marker"],
      ["[^2]: sozinha", "marker"],
    ],
    own: [["[^1]:", "marker"]],
  },
  directiveContainer: {
    sample: ":::info\ncaixa\n:::",
    expect: [
      [":::info", "marker"],
      [":::", "marker"],
    ],
  },
  directiveLeaf: {
    sample: "::info",
    expect: [["::info", "marker"]],
  },
};

/** Each construct's sample text, by construct. */
export const CONSTRUCT_SAMPLES: Readonly<Record<string, string>> =
  Object.fromEntries(
    Object.entries(CONSTRUCTS).map(([name, { sample }]) => [name, sample]),
  );
