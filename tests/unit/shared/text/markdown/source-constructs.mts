import type {
  InlineLook,
  LineLook,
} from "@/shared/text/markdown/source-reading";

/**
 * The constructs a source field's reading can accept (the compact field's
 * and the long editors'), each with a text that uses it and how the field
 * draws it (docs/architecture/rich-text.md, section 3, "Compact field").
 * `source-reading.test.mts` checks each row against the dialects that read
 * the construct, and fails when a dialect reads one with no row;
 * `source-reading-parity.test.mts` draws every sample through the page
 * too, in every dialect. What only some renderers draw is the second
 * table, `RENDERER_CONSTRUCTS`.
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
  // Two tildes: the compact dialects read no single one (owner decision,
  // 2026-10-24), the full renderers read both (`compact-strike.test.mts`).
  strikethrough: {
    sample: "~~riscado~~ e mais",
    expect: [
      ["~~", "marker"],
      ["riscado", "strike"],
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

/** A full renderer: the review's (the note and the review) or the showcase's. */
export type FullRenderer = "review" | "showcase";

const SPOILER_PICTURE =
  '<spoilerimg src="https://example.com/a.png" alt="capa" />';

/**
 * What a full renderer draws on top of the constructs above (the owner's
 * decision of 2026-10-24 on the long editors, docs/architecture/rich-text.md):
 * each with a text that uses it, the renderers whose page draws it, and how
 * the field draws it there. Wherever else, `own` (or `expect`) must not be
 * drawn. `source-reading.test.mts` checks each row in every dialect, and
 * the parity test draws each sample through the page too; the looks it
 * cannot see (a ticked item, a callout's edge and tone, a region, a
 * disclosure, a heading's level) are held here alone.
 */
export const RENDERER_CONSTRUCTS: Record<
  string,
  {
    sample: string;
    renderers: FullRenderer[];
    expect: Expect;
    own?: Expect;
  }
> = {
  // Every full page sizes a heading by its level, the author's `<h4>`
  // included where its sanitizer keeps it.
  headingLevels: {
    sample: "# Um\n\n### Três\n\nDois\n---\n\n<h4>quatro</h4>",
    renderers: ["review", "showcase"],
    expect: [
      ["line 0", "h1"],
      ["line 2", "h3"],
      ["line 4", "h2"],
      ["line 5", "h2"],
      ["line 7", "h4"],
    ],
  },
  // A spoiler picture is covered on the page: its tag sits on the band.
  spoilerPicture: {
    sample: SPOILER_PICTURE,
    renderers: ["review", "showcase"],
    expect: [
      [SPOILER_PICTURE, "marker"],
      [SPOILER_PICTURE, "spoiler"],
    ],
    own: [[SPOILER_PICTURE, "spoiler"]],
  },
  // The showcase's sanitizer keeps more of the author's HTML than the
  // review's, which drops these tags and keeps their words plain.
  authorHtml: {
    sample: "um <b>dois</b>, <i>três</i> e <strike>quatro</strike>",
    renderers: ["showcase"],
    expect: [
      ["<b>", "marker"],
      ["dois", "strong"],
      ["três", "emphasis"],
      ["quatro", "strike"],
    ],
    own: [
      ["dois", "strong"],
      ["três", "emphasis"],
      ["quatro", "strike"],
    ],
  },
  gameShortcode: {
    sample:
      "!game(celeste) e !game:mini(hades) e !game:grid(a, b+) e !game:grid-auto(c, d)",
    renderers: ["showcase"],
    expect: [
      ["!game(", "marker"],
      ["celeste", "game"],
      [")", "marker"],
      ["!game:mini(", "marker"],
      ["hades", "game"],
      ["!game:grid(", "marker"],
      ["a, b+", "game"],
      ["!game:grid-auto(", "marker"],
      ["c, d", "game"],
    ],
    own: [
      ["celeste", "game"],
      ["hades", "game"],
      ["a, b+", "game"],
      ["c, d", "game"],
    ],
  },
  // The elements the shortcodes become, typed as such.
  gameTag: {
    sample:
      '<game-card slug="celeste"></game-card> e <game-grid slugs="a, b+"></game-grid>',
    renderers: ["showcase"],
    expect: [
      ['<game-card slug="', "marker"],
      ["celeste", "game"],
      ['">', "marker"],
      ["</game-card>", "marker"],
      ['<game-grid slugs="', "marker"],
      ["a, b+", "game"],
    ],
    own: [
      ["celeste", "game"],
      ["a, b+", "game"],
    ],
  },
  // The showcase mutes and strikes a ticked item; the review drops its box.
  taskDone: {
    sample: "- [x] platinar\n- [ ] zerar",
    renderers: ["showcase"],
    expect: [
      ["[x]", "marker"],
      ["platinar", "done"],
    ],
    own: [["platinar", "done"]],
  },
  // Each callout in its type's tone, an unknown type neutral, as the
  // page's box; the review drops the box and keeps the words.
  callout: {
    sample: ":::warning\ncuidado\n:::\n\n::tip[Dica]\n\n:::outro\nx\n:::",
    renderers: ["showcase"],
    expect: [
      ["line 0", "callout"],
      ["line 0", "toneWarning"],
      ["line 1", "toneWarning"],
      ["line 2", "callout"],
      ["line 4", "callout"],
      ["line 4", "toneSuccess"],
      ["line 7", "toneNeutral"],
    ],
  },
  // A region's lines, from its opening tag to its closing one, in a block
  // or inside a paragraph.
  region: {
    sample: "<center>\n\n**Bem-vindo**\n\n</center>\n\n<dark>escuro</dark>",
    renderers: ["showcase"],
    expect: [
      ["<center>", "marker"],
      ["</center>", "marker"],
      ["Bem-vindo", "strong"],
      ["line 0", "region"],
      ["line 2", "region"],
      ["line 4", "region"],
      ["line 6", "region"],
    ],
    own: [
      ["line 2", "region"],
      ["line 6", "region"],
    ],
  },
  // A disclosure's lines, its title semibold as `.md-summary` draws it.
  details: {
    sample: "<details>\n<summary>Mais</summary>\n\nTexto.\n\n</details>",
    renderers: ["showcase"],
    expect: [
      ["line 0", "details"],
      ["line 3", "details"],
      ["line 5", "details"],
      ["Mais", "strong"],
    ],
    own: [
      ["line 3", "details"],
      ["Mais", "strong"],
    ],
  },
};

/** Each renderer construct's sample text, by construct. */
export const RENDERER_SAMPLES: Readonly<Record<string, string>> =
  Object.fromEntries(
    Object.entries(RENDERER_CONSTRUCTS).map(([name, { sample }]) => [
      name,
      sample,
    ]),
  );
