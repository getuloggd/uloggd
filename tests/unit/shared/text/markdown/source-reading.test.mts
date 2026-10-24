import assert from "node:assert/strict";
import test from "node:test";
import * as commonmark from "micromark-core-commonmark";
import {
  DIALECT_NAMES,
  DIALECTS,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import {
  readSource,
  readsSpoilers,
  sourceReader,
  writesFormat,
  type InlineLook,
  type LineLook,
  type SourceReading,
} from "@/shared/text/markdown/source-reading";

/**
 * The compact field's live formatting (docs/architecture/rich-text.md,
 * section 3, "Compact field", the owner's decision of 2026-10-24): the text
 * is read as the dialect's page reads it, every construct the reading
 * accepts is drawn, its markers kept and dimmed, and what the dialect does
 * not read stays plain text.
 */

/** The dialects a compact field can hold. */
const FIELD_DIALECTS = DIALECT_NAMES.filter(
  (name) => name !== "review" && name !== "showcase",
);

type Expect = Array<[string, InlineLook] | [`line ${number}`, LineLook]>;

/**
 * Every construct a field's reading can accept, with a text that uses it
 * and how it must be drawn: `[characters, look]` (some run of exactly those
 * characters has the look) or `[line n, look]`. The same table is in
 * docs/architecture/rich-text.md, section 3. A construct with no row fails
 * the test below, so a dialect cannot gain one the field leaves undrawn.
 */
const CONSTRUCTS: Record<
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
  htmlText: {
    sample: "um <b>dois</b>",
    expect: [
      ["<b>", "marker"],
      ["</b>", "marker"],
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
  table: {
    sample: "| a | b |\n| - | :-: |\n| 1 | 2 |",
    expect: [
      ["|", "marker"],
      ["| - | :-: |", "marker"],
      ["line 0", "tableHead"],
      ["line 0", "table"],
      ["line 2", "table"],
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
  gfmFootnoteDefinition: {
    sample: "[^1]: nota",
    expect: [["[^1]:", "marker"]],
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

/** The note's reading: CommonMark, GitHub's syntax, the block directives. */
const NOTE_CONSTRUCTS = [
  "attention",
  "autolink",
  "blockQuote",
  "characterEscape",
  "characterReference",
  "codeFenced",
  "codeIndented",
  "codeText",
  "content",
  "definition",
  "directiveContainer",
  "directiveLeaf",
  "emailAutolink",
  "gfmFootnoteCall",
  "gfmFootnoteDefinition",
  "gfmPotentialFootnoteCall",
  "hardBreakEscape",
  "headingAtx",
  "htmlFlow",
  "htmlText",
  "labelEnd",
  "labelStartImage",
  "labelStartLink",
  "lineEnding",
  "list",
  "protocolAutolink",
  "setextUnderline",
  "strikethrough",
  "table",
  "tasklistCheck",
  "thematicBreak",
  "wwwAutolink",
];

type Construct = {
  name?: string;
  tokenize?: { name: string };
  partial?: boolean;
};

/** A construct's name: its own, or its tokenizer's (the directives'). */
const constructName = (construct: Construct) =>
  construct.name ??
  (construct.tokenize?.name ?? "").replace(/^tokenize(.)/, (_, first: string) =>
    first.toLowerCase(),
  );

/**
 * What a dialect's reading accepts: CommonMark's constructs and those its
 * extensions add, less those it switches off.
 */
function acceptedConstructs(dialect: DialectName) {
  const reader = sourceReader(dialect);
  const extensions = (reader.data("micromarkExtensions" as never) ??
    []) as unknown as Array<Record<string, unknown>>;
  const names = new Set<string>();
  for (const construct of Object.values(commonmark) as Construct[])
    if (construct.tokenize && !construct.partial)
      names.add(constructName(construct));
  const disabled = new Set<string>();
  for (const extension of extensions) {
    for (const [field, map] of Object.entries(extension)) {
      if (field === "disable") {
        for (const name of (map as { null?: string[] }).null ?? [])
          disabled.add(name);
        continue;
      }
      if (
        ![
          "document",
          "contentInitial",
          "flowInitial",
          "flow",
          "string",
          "text",
        ].includes(field)
      )
        continue;
      for (const value of Object.values(map as Record<string, unknown>))
        for (const construct of [value].flat() as Construct[])
          if (construct?.tokenize && !construct.partial)
            names.add(constructName(construct));
    }
  }
  return [...names].filter((name) => !disabled.has(name)).sort();
}

function drawn(reading: SourceReading, chars: string, look: string) {
  if (chars.startsWith("line ")) {
    const line = Number(chars.slice(5));
    return Boolean(reading.lines.get(line)?.has(look as LineLook));
  }
  return reading.marks.some(
    (mark) =>
      mark.look === look && reading.text.slice(mark.from, mark.to) === chars,
  );
}

test("every construct a field's reading accepts has its row in the table", () => {
  for (const dialect of FIELD_DIALECTS) {
    const missing = acceptedConstructs(dialect).filter(
      (name) => !(name in CONSTRUCTS),
    );
    assert.deepEqual(
      missing,
      [],
      `${dialect} reads ${missing.join(", ")}, which the field does not draw`,
    );
  }
});

test("each dialect reads what it says it reads", () => {
  // The compact dialects read what `dialects.ts` leaves on; the note reads
  // as its page (the review renderer) does, GitHub's syntax and the
  // directives included.
  assert.deepEqual(acceptedConstructs("comment"), [
    "attention",
    "characterEscape",
    "characterReference",
    "codeFenced",
    "codeText",
    "content",
    "hardBreakEscape",
    "labelEnd",
    "lineEnding",
    "list",
  ]);
  assert.deepEqual(
    acceptedConstructs("caption"),
    acceptedConstructs("comment"),
  );
  assert.deepEqual(acceptedConstructs("bio"), [
    "attention",
    "characterEscape",
    "characterReference",
    "content",
    "hardBreakEscape",
    "labelEnd",
    "lineEnding",
  ]);
  assert.deepEqual(acceptedConstructs("thought"), acceptedConstructs("bio"));
  assert.deepEqual(acceptedConstructs("note"), NOTE_CONSTRUCTS);
});

test("every construct is drawn with its markers kept, where its dialect reads it", () => {
  for (const dialect of FIELD_DIALECTS) {
    const accepted = new Set(acceptedConstructs(dialect));
    for (const [name, { sample, expect }] of Object.entries(CONSTRUCTS)) {
      const reading = readSource(sample, dialect);
      // The end of a link draws nothing without a link's start.
      const linkable =
        accepted.has("labelStartLink") || accepted.has("labelStartImage");
      if (!accepted.has(name) || (name === "labelEnd" && !linkable)) continue;
      for (const [chars, look] of expect)
        assert.ok(
          drawn(reading, chars, look),
          `${dialect}, ${name}: ${JSON.stringify(chars)} should be ${look} in ${JSON.stringify(sample)}`,
        );
    }
  }
});

test("a construct the dialect does not read stays plain text", () => {
  for (const dialect of FIELD_DIALECTS) {
    const accepted = new Set(acceptedConstructs(dialect));
    for (const [name, row] of Object.entries(CONSTRUCTS)) {
      if (accepted.has(name)) continue;
      const reading = readSource(row.sample, dialect);
      for (const [chars, look] of row.own ?? row.expect)
        assert.ok(
          !drawn(reading, chars, look),
          `${dialect} should leave ${name} plain: ${JSON.stringify(row.sample)}`,
        );
    }
  }
  // As the page shows them: a comment's `# `, `> `, links and HTML are its
  // text, and a bio's lists and code too.
  for (const text of [
    "# título",
    "> citação",
    "[a](https://b.com)",
    "<b>x</b>",
  ])
    assert.deepEqual(readSource(text, "comment").marks, [], text);
  for (const text of ["- item", "`código`", "```\nbloco\n```", "1. um"]) {
    const reading = readSource(text, "bio");
    assert.deepEqual([reading.marks, [...reading.lines]], [[], []], text);
  }
});

/** The runs of one look, as their characters. */
const runs = (text: string, dialect: DialectName, look: InlineLook) =>
  readSource(text, dialect)
    .marks.filter((mark) => mark.look === look)
    .map((mark) => text.slice(mark.from, mark.to));

test("spoilers: the bars dimmed, what they cover on the band, as the page finds them", () => {
  const text = "||a **b** c||";
  assert.deepEqual(runs(text, "comment", "spoiler"), ["a **b** c"]);
  assert.deepEqual(runs(text, "comment", "spoilerOpen"), ["||"]);
  assert.deepEqual(runs(text, "comment", "spoilerClose"), ["||"]);
  // Bold inside the spoiler, its markers dimmed.
  assert.deepEqual(runs(text, "comment", "strong"), ["b"]);
  assert.deepEqual(runs(text, "comment", "marker"), ["**", "**"]);
  // Pipes in code are code, not a spoiler (the case 0139 fixed in titles).
  const code = "use `||` para spoiler: ||o chefe morre||";
  assert.deepEqual(runs(code, "comment", "spoiler"), ["o chefe morre"]);
  assert.deepEqual(runs(code, "comment", "code"), ["||"]);
  // Where the page draws no spoilers, the bars are text.
  for (const dialect of FIELD_DIALECTS)
    assert.equal(
      runs("||x||", dialect, "spoiler").length > 0,
      readsSpoilers(dialect),
      dialect,
    );
  assert.equal(readsSpoilers("caption"), false);
  assert.equal(readsSpoilers("note"), true);
});

test("code keeps its characters: no bold, no mention, no emoji inside it", () => {
  const text = "`**x** @ana 😀` e\n```\n**y** @bia\n```";
  assert.deepEqual(runs(text, "comment", "strong"), []);
  assert.deepEqual(runs(text, "comment", "mention"), []);
  assert.deepEqual(readSource(text, "comment").emoji, []);
  assert.deepEqual(runs(text, "comment", "code"), ["**x** @ana 😀"]);
});

test("an unclosed marker formats nothing", () => {
  for (const text of ["**forte", "*leve", "`código", "||segredo", "~~x"])
    for (const dialect of ["comment", "note"] as const) {
      const reading = readSource(text, dialect);
      assert.deepEqual(reading.marks, [], `${dialect}: ${text}`);
    }
});

test("a fence draws its lines as one block, its fences and language kept", () => {
  const text = "antes\n```ts\nconst a = 1;\nconst b = 2;\n```\ndepois";
  const reading = readSource(text, "comment");
  assert.deepEqual(
    [...reading.lines].map(([line, looks]) => [line, [...looks].sort()]),
    [
      [1, ["code", "codeStart"]],
      [2, ["code"]],
      [3, ["code"]],
      [4, ["code", "codeEnd"]],
    ],
  );
  assert.deepEqual(runs(text, "comment", "marker"), ["```ts", "```"]);
  const [block] = reading.codeBlocks;
  assert.equal(block.language, "ts");
  assert.equal(block.closingLine, 4);
  assert.deepEqual(
    block.lines.map(
      (line) => line && text.slice(line.from, line.from + line.text.length),
    ),
    ["const a = 1;", "const b = 2;"],
  );
  // A fence left open runs to the end, as the page draws it.
  const open = readSource("```\num\ndois", "comment");
  assert.deepEqual([...open.lines.keys()], [0, 1, 2]);
  assert.equal(open.codeBlocks[0].closingLine, null);
  // A fence in a quote: its lines' code past the markers.
  const quoted = readSource("> ```\n> a = 1\n> ```", "note");
  assert.deepEqual(quoted.codeBlocks[0].lines, [{ from: 8, text: "a = 1" }]);
});

test("mentions are drawn where the grammar accepts them, and only there", () => {
  const mentions = (text: string, dialect: DialectName = "comment") =>
    runs(text, dialect, "mention");
  assert.deepEqual(mentions("oi @ana e @bia_s"), ["@ana", "@bia_s"]);
  // Three to thirty-two characters, starting and ending with a letter or a
  // digit, no double underscore, not after a word, an address or a slash.
  assert.deepEqual(mentions("@ab"), []);
  assert.deepEqual(mentions(`@${"a".repeat(32)}`), [`@${"a".repeat(32)}`]);
  assert.deepEqual(mentions(`@${"a".repeat(33)}`), []);
  assert.deepEqual(mentions("@ana_"), []);
  assert.deepEqual(mentions("@a__b"), []);
  assert.deepEqual(mentions("ana@exemplo.com"), []);
  assert.deepEqual(mentions("x.com/@ana"), []);
  assert.deepEqual(mentions("@ana."), ["@ana"]);
  assert.deepEqual(mentions("😀@ana"), ["@ana"]);
  // In bold, in a spoiler, in a note; never in code.
  assert.deepEqual(mentions("**@ana** ||@bia||"), ["@ana", "@bia"]);
  assert.deepEqual(mentions("> @ana `@bia`", "note"), ["@ana"]);
  assert.deepEqual(mentions("@ana", "thought"), ["@ana"]);
});

test("emoji are found outside code, a family whole", () => {
  const family = "\u{1F468}‍\u{1F469}‍\u{1F467}";
  const reading = readSource(`oi 😀 ${family} \`🎮\``, "comment");
  assert.deepEqual(
    reading.emoji.map(({ from, to }) => reading.text.slice(from, to)),
    ["😀", family],
  );
  assert.ok(
    reading.emoji.every(({ src }) => src.includes("twemoji") || src.length > 0),
  );
});

test("a list item knows its marker, its prefix and where its words start", () => {
  const reading = readSource("- um\n  1. dois\n> - [ ] três", "note");
  assert.deepEqual(
    reading.listItems.map(({ prefix, bullet, task, contentFrom, from }) => ({
      prefix,
      bullet,
      task,
      words: reading.text.slice(
        contentFrom,
        reading.text.indexOf("\n", from) === -1
          ? undefined
          : reading.text.indexOf("\n", from),
      ),
    })),
    [
      { prefix: "", bullet: "-", task: false, words: "um" },
      { prefix: "  ", bullet: "1.", task: false, words: "dois" },
      { prefix: "> ", bullet: "-", task: true, words: "três" },
    ],
  );
});

test("the shortcuts write only what the page reads", () => {
  assert.equal(writesFormat("comment", "strong"), true);
  assert.equal(writesFormat("comment", "code"), true);
  assert.equal(writesFormat("comment", "strike"), false);
  assert.equal(writesFormat("bio", "code"), false);
  assert.equal(writesFormat("thought", "emphasis"), true);
  assert.equal(writesFormat("note", "strike"), true);
  assert.equal(writesFormat("caption", "spoiler"), false);
  assert.equal(DIALECTS.note.renderer, "review");
});
