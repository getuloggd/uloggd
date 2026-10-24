import assert from "node:assert/strict";
import test from "node:test";
import * as commonmark from "micromark-core-commonmark";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import {
  CALLOUT_TONES,
  calloutType,
} from "@/shared/text/markdown/block-directives";
import {
  DIALECT_NAMES,
  DIALECTS,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { GAME_SHORTCODES } from "@/shared/text/markdown/game-shortcodes";
import {
  processContent,
  reviewSanitizeSchema,
  sanitizeSchema,
} from "@/shared/text/markdown/pipeline";
import {
  NOTE_HTML_INLINE,
  NOTE_HTML_LINES,
  NOTE_HTML_PLAIN,
  SHOWCASE_HTML_INLINE,
  SHOWCASE_HTML_LINES,
  SHOWCASE_HTML_PLAIN,
  readSource,
  readsSpoilers,
  sourceReader,
  writesFormat,
  type InlineLook,
  type LineLook,
  type SourceReading,
} from "@/shared/text/markdown/source-reading";
import { CONSTRUCTS, RENDERER_CONSTRUCTS } from "./source-constructs.mts";

/**
 * The source editors' live formatting (docs/architecture/rich-text.md,
 * section 3, "Compact field", the owner's decisions of 2026-10-24): the
 * text is read as the dialect's page reads it, every construct the reading
 * accepts is drawn, its markers kept and dimmed, and what the dialect does
 * not read stays plain text.
 */

/** The dialects a compact field can hold. */
const FIELD_DIALECTS = DIALECT_NAMES.filter(
  (name) => name !== "review" && name !== "showcase",
);
/** The dialects only the long editor holds. */
const FULL_DIALECTS: DialectName[] = ["review", "showcase"];
const ALL_DIALECTS = [...FIELD_DIALECTS, ...FULL_DIALECTS];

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
  for (const dialect of ALL_DIALECTS) {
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
  // The compact dialects read what `dialects.ts` leaves on, and GitHub's
  // strikethrough alone (owner decision, 2026-10-24); the note reads as its
  // page (the review renderer) does, GitHub's syntax and the directives
  // included.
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
    "strikethrough",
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
    "strikethrough",
  ]);
  assert.deepEqual(acceptedConstructs("thought"), acceptedConstructs("bio"));
  assert.deepEqual(acceptedConstructs("note"), NOTE_CONSTRUCTS);
  // The review and the showcase are read with the note's reader: their
  // pages read the same Markdown, and part only in what they draw.
  for (const dialect of FULL_DIALECTS)
    assert.deepEqual(acceptedConstructs(dialect), NOTE_CONSTRUCTS, dialect);
});

test("every construct is drawn with its markers kept, where its dialect reads it", () => {
  for (const dialect of ALL_DIALECTS) {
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
  for (const dialect of ALL_DIALECTS) {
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
  for (const dialect of ALL_DIALECTS)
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
  assert.equal(writesFormat("comment", "strike"), true);
  assert.equal(writesFormat("thought", "strike"), true);
  assert.equal(writesFormat("bio", "code"), false);
  assert.equal(writesFormat("thought", "emphasis"), true);
  assert.equal(writesFormat("note", "strike"), true);
  assert.equal(writesFormat("caption", "spoiler"), false);
  assert.equal(DIALECTS.note.renderer, "review");
});

/** Each line's looks, as `[line, looks]`. */
const lineLooks = (reading: SourceReading) =>
  [...reading.lines].map(([line, looks]) => [line, [...looks].sort()]);

test("a line inside a spoiler starts no block: the page starts it with the spoiler's tag", () => {
  for (const dialect of ["comment", "note"] as const) {
    // A list item: no marker dimmed, no item for Enter to continue, the
    // dash covered with the words.
    for (const text of [
      "Antes ||Plot:\n- Aerith dies|| depois.",
      "||a\n1. b||",
      "x ||a\n  - b||",
    ]) {
      const reading = readSource(text, dialect);
      assert.deepEqual(reading.listItems, [], `${dialect}: ${text}`);
      assert.deepEqual(
        runs(text, dialect, "marker"),
        [],
        `${dialect}: ${text}`,
      );
    }
    assert.deepEqual(
      runs("Antes ||Plot:\n- Aerith dies|| depois.", dialect, "spoiler"),
      ["Plot:", "- Aerith dies"],
    );
    // The item the spoiler opens in is an item; the next line is not.
    const item = readSource("- ||a\n- b||", dialect);
    assert.equal(item.listItems.length, 1, dialect);
    // A fence inside a spoiler is code spans on the page: here one span,
    // no code band, its language with the fence.
    const fence = "||Plot twist:\n```js\nboss = Aerith\n```\nShe dies.||";
    const fenced = readSource(fence, dialect);
    assert.deepEqual(lineLooks(fenced), [], dialect);
    assert.deepEqual(fenced.codeBlocks, [], dialect);
    assert.deepEqual(runs(fence, dialect, "codeOpen"), ["```js"]);
    assert.deepEqual(runs(fence, dialect, "code"), ["\nboss = Aerith\n"]);
    assert.deepEqual(runs(fence, dialect, "spoiler"), [
      "Plot twist:",
      "```js",
      "boss = Aerith",
      "```",
      "She dies.",
    ]);
  }
  // A note's heading, quote and table inside a spoiler are its words.
  for (const text of [
    "||Intro\n# heading||",
    "||Intro\n> quoted secret||",
    "||a\n| b | c |\n|---|---|\n| 1 | 2 |||",
  ]) {
    const reading = readSource(text, "note");
    assert.deepEqual(lineLooks(reading), [], text);
    assert.deepEqual(runs(text, "note", "marker"), [], text);
  }
  // The quote markers the spoiler opened in stay outside its band, as the
  // page keeps them before the tag.
  assert.deepEqual(runs("> ||q\n> r||", "comment", "spoiler"), ["q", "r"]);
  assert.deepEqual(runs("> ||q\n> r||", "note", "spoiler"), ["q", "r"]);
  assert.deepEqual(
    runs("> quote ||secret\n> > deeper secret||", "note", "spoiler"),
    ["secret", "> deeper secret"],
  );
});

test("bars in code the shield does not know are a spoiler, on the page and in the field", () => {
  // A fence of tildes (how the full editor covers a code block), a fence
  // still open, a fence in a list item that never closes: the page finds
  // spoilers before Markdown, with the shield's pattern, and covers these
  // inside the code (the comment's code block too, since 2026-10-24). The
  // field draws the band where the page will cover; a backtick fence that
  // closes keeps its bars.
  for (const dialect of ["comment", "note"] as const) {
    assert.deepEqual(
      runs("~~~js\nif (a || b || c) {}\n~~~", dialect, "spoiler"),
      [" b "],
    );
    assert.deepEqual(runs("```js\nif (a || b || c) {}", dialect, "spoiler"), [
      " b ",
    ]);
    assert.deepEqual(
      runs("```js\nif (a || b || c) {}\n```", dialect, "spoiler"),
      [],
    );
  }
});

test("a mention is found where the page finds it: in a compact text's words, in a note's text", () => {
  const mentions = (text: string, dialect: DialectName = "comment") =>
    runs(text, dialect, "mention");
  // An escape or a reference is its character in the words.
  assert.deepEqual(mentions("@ana\\_bob"), ["@ana\\_bob"]);
  assert.deepEqual(mentions("&#64;ana"), ["&#64;ana"]);
  assert.deepEqual(mentions("x\\@ana"), []);
  assert.deepEqual(mentions("a&#95;@ana"), []);
  for (const dialect of ["caption", "bio", "thought"] as const)
    assert.deepEqual(mentions("oi &#64;ana", dialect), ["&#64;ana"], dialect);
  // A note's page reads the text itself: an escaped `@` is an `@`, and
  // code of any kind holds no mention.
  assert.deepEqual(mentions("\\@ana e \\\\@bia", "note"), ["@bia"]);
  assert.deepEqual(mentions("~~~\n@ana\n~~~", "note"), []);
  assert.deepEqual(mentions("    @ana", "note"), []);
});

test("a note draws its author's HTML as the page keeps it", () => {
  // The three lists name every tag the review renderer's sanitizer keeps,
  // and only those: a tag the schema gains must be drawn or named here.
  const kept = new Set(reviewSanitizeSchema.tagNames);
  const named = [
    ...Object.keys(NOTE_HTML_INLINE),
    ...Object.keys(NOTE_HTML_LINES),
    ...NOTE_HTML_PLAIN,
  ];
  assert.deepEqual([...new Set(named)].sort(), [...kept].sort());
  for (const [tag, look] of Object.entries(NOTE_HTML_INLINE)) {
    const text = `a <${tag}>dentro</${tag}> b`;
    assert.deepEqual(runs(text, "note", look), ["dentro"], tag);
    assert.deepEqual(
      runs(text, "note", "marker"),
      [`<${tag}>`, `</${tag}>`],
      tag,
    );
    // In a compact text the author's HTML is text.
    assert.deepEqual(readSource(text, "comment").marks, [], tag);
  }
  for (const [tag, look] of Object.entries(NOTE_HTML_LINES)) {
    const reading = readSource(`<${tag}>dentro</${tag}>`, "note");
    assert.ok(reading.lines.get(0)?.has(look), tag);
  }
  // A tag the page drops leaves its words plain.
  assert.deepEqual(
    readSource("<b>x</b>", "note").marks.map((mark) => mark.look),
    ["marker", "marker"],
  );
});

test("a showcase draws its author's HTML as its page keeps it", () => {
  // The three lists name every tag the showcase's sanitizer keeps, and
  // only those, as the note's do for the review's sanitizer.
  const kept = new Set(sanitizeSchema.tagNames);
  const named = [
    ...Object.keys(SHOWCASE_HTML_INLINE),
    ...Object.keys(SHOWCASE_HTML_LINES),
    ...SHOWCASE_HTML_PLAIN,
  ];
  assert.equal(named.length, new Set(named).size, "a tag named twice");
  assert.deepEqual([...new Set(named)].sort(), [...kept].sort());
  for (const [tag, look] of Object.entries(SHOWCASE_HTML_INLINE)) {
    const text = `a <${tag}>dentro</${tag}> b`;
    assert.deepEqual(runs(text, "showcase", look), ["dentro"], tag);
    assert.deepEqual(
      runs(text, "showcase", "marker"),
      [`<${tag}>`, `</${tag}>`],
      tag,
    );
  }
  for (const [tag, look] of Object.entries(SHOWCASE_HTML_LINES)) {
    const reading = readSource(`<${tag}>\ndentro\n</${tag}>`, "showcase");
    for (const line of [0, 1, 2])
      assert.ok(reading.lines.get(line)?.has(look), `${tag}, line ${line}`);
  }
  // A plain tag is dimmed and its words left as they are.
  for (const tag of SHOWCASE_HTML_PLAIN) {
    if (tag === "game-card" || tag === "game-grid") continue;
    const reading = readSource(`a <${tag}>dentro</${tag}> b`, "showcase");
    assert.deepEqual(
      reading.marks.map((mark) => mark.look),
      tag === "spoilerimg"
        ? ["marker", "spoiler", "marker", "spoiler"]
        : ["marker", "marker"],
      tag,
    );
    assert.equal(reading.lines.size, 0, tag);
  }
  // A name an object inherits is no tag of the lists.
  for (const dialect of ["note", "showcase"] as const)
    assert.deepEqual(
      readSource("a <constructor>b</constructor> <toString>c", dialect)
        .marks.filter((mark) => mark.look !== "marker")
        .map((mark) => mark.look),
      [],
      dialect,
    );
});

test("a heading's level is its look's, in every full dialect", () => {
  for (const dialect of ["note", ...FULL_DIALECTS] as DialectName[]) {
    const reading = readSource(
      "# a\n\n## b\n\n### c\n\n#### d\n\n##### e\n\n###### f\n\ng\n=\n\nh\n-\n\n<h3>i</h3>",
      dialect,
    );
    assert.deepEqual(
      lineLooks(reading).sort(
        (one, other) => (one[0] as number) - (other[0] as number),
      ),
      [
        [0, ["h1", "heading"]],
        [2, ["h2", "heading"]],
        [4, ["h3", "heading"]],
        [6, ["h4", "heading"]],
        [8, ["h5", "heading"]],
        [10, ["h6", "heading"]],
        [12, ["h1", "heading"]],
        [13, ["h1", "heading"]],
        [15, ["h2", "heading"]],
        [16, ["h2", "heading"]],
        [18, ["h3", "heading"]],
      ],
      dialect,
    );
  }
});

test("what only some renderers draw is drawn where their page draws it, and nowhere else", () => {
  for (const dialect of ALL_DIALECTS) {
    const { renderer } = DIALECTS[dialect];
    for (const [name, row] of Object.entries(RENDERER_CONSTRUCTS)) {
      const reading = readSource(row.sample, dialect);
      const draws = (row.renderers as string[]).includes(renderer);
      for (const [chars, look] of draws ? row.expect : (row.own ?? row.expect))
        assert.equal(
          drawn(reading, chars, look),
          draws,
          `${dialect}, ${name}: ${JSON.stringify(chars)} should ${draws ? "" : "not "}be ${look} in ${JSON.stringify(row.sample)}`,
        );
    }
  }
  // A ticked item only: the open one and a list that is no checklist keep
  // their words as they are.
  assert.deepEqual(runs("- [x] a\n- [ ] b\n- c", "showcase", "done"), ["a"]);
});

test("the game shortcodes are found where the page makes them its elements", () => {
  const slugsOf = (text: string) =>
    readSource(text, "showcase").games.map(({ kind, slugsFrom, slugsTo }) => [
      kind,
      text.slice(slugsFrom, slugsTo),
    ]);
  // Each of the page's patterns, as the page applies them.
  const text =
    "!game(celeste) !game:mini(hades) !game:grid(a, b+) !game:grid-auto(c, d)";
  assert.deepEqual(slugsOf(text), [
    ["card", "celeste"],
    ["mini", "hades"],
    ["grid", "a, b+"],
    ["grid-auto", "c, d"],
  ]);
  assert.equal(
    processContent(text, "showcase"),
    [
      '<game-card slug="celeste"></game-card>',
      '<game-card slug="hades" variant="mini"></game-card>',
      '<game-grid slugs="a, b+"></game-grid>',
      '<game-grid slugs="c, d" auto="true"></game-grid>',
    ].join(" "),
  );
  assert.deepEqual(
    GAME_SHORTCODES.map(({ kind }) => kind),
    ["mini", "grid-auto", "grid", "card"],
  );
  // The page leaves code alone: a code span or a backtick fence keeps the
  // shortcode as typed, and so does the field.
  for (const code of ["`!game(x)`", "```\n!game(x)\n```"]) {
    assert.deepEqual(slugsOf(code), [], code);
    assert.ok(processContent(code, "showcase").includes("!game(x)"), code);
  }
  // Code the shield does not know is code in the field; the page writes
  // the element into it (`PAGE_FAULTS` in the parity test).
  assert.deepEqual(slugsOf("~~~\n!game(x)\n~~~"), []);
  assert.deepEqual(slugsOf("    !game(x)"), []);
  // Nothing inside a shortcode is Markdown, and it stands in its sentence
  // as a tag does: bold around it, a link's words, a spoiler.
  assert.deepEqual(slugsOf("**!game(a_b_)** [!game(c)](https://x.y)"), [
    ["card", "a_b_"],
    ["card", "c"],
  ]);
  assert.deepEqual(runs("**!game(a_b_)**", "showcase", "emphasis"), []);
  assert.deepEqual(runs("**!game(a_b_)**", "showcase", "strong"), [
    "!game(a_b_)",
  ]);
  assert.deepEqual(runs("||!game(s)||", "showcase", "spoiler"), ["!game(s)"]);
  // A covered game is covered on the page: its slugs stay on the band, with
  // no chip's fill over it, and the field still knows it.
  for (const covered of [
    "||!game(s)||",
    "<spoiler>!game(s)</spoiler>",
    '||<game-card slug="s"></game-card>||',
  ])
    assert.deepEqual(runs(covered, "showcase", "game"), [], covered);
  assert.deepEqual(slugsOf("||!game(s)|| !game(t)"), [
    ["card", "s"],
    ["card", "t"],
  ]);
  assert.deepEqual(runs("||!game(s)|| !game(t)", "showcase", "game"), ["t"]);
  // A pattern that holds another's element is a page fault (the page nests
  // the elements into broken markup): the field keeps the one the page made
  // first, and never two that overlap.
  assert.deepEqual(slugsOf("!game(a !game:mini(b) c)"), [["mini", "b"]]);
  // A tilde fence holding one keeps its code as typed, for the highlighter.
  const fenced = readSource("~~~js\nconst a = '!game(x)';\n~~~", "showcase");
  assert.deepEqual(fenced.codeBlocks[0].lines, [
    { from: 6, text: "const a = '!game(x)';" },
  ]);
  // Only the showcase's page knows them.
  for (const dialect of DIALECT_NAMES)
    if (dialect !== "showcase")
      assert.deepEqual(readSource(text, dialect).games, [], dialect);
});

test("a callout's tone is the page's, for every type", () => {
  const toneOf = (type: string) => {
    const markup = renderToStaticMarkup(
      createElement(MarkdownContent, {
        content: `:::${type}\nx\n:::`,
        variant: "showcase",
        lang: "pt-BR",
      }),
    );
    return /data-tone="([^"]+)"/.exec(markup)?.[1];
  };
  const LOOKS: Record<string, LineLook> = {
    info: "toneInfo",
    success: "toneSuccess",
    warning: "toneWarning",
    danger: "toneDanger",
    neutral: "toneNeutral",
  };
  // Every type the page knows, an unknown one, and a name an object
  // inherits, which the page once read from the prototype.
  for (const type of [...Object.keys(CALLOUT_TONES), "outro", "constructor"]) {
    const tone = CALLOUT_TONES[calloutType(type)];
    assert.equal(toneOf(type), tone, type);
    const reading = readSource(`:::${type}\nx\n:::`, "showcase");
    for (const line of [0, 1, 2])
      assert.deepEqual(
        [...(reading.lines.get(line) ?? [])].sort(),
        ["callout", LOOKS[tone]].sort(),
        `${type}, line ${line}`,
      );
  }
  assert.equal(calloutType("outro"), "neutral");
  assert.equal(calloutType("constructor"), "neutral");
});

test("a line takes one box's edge: its innermost, and a quote's over any", () => {
  const looksOf = (text: string) =>
    lineLooks(readSource(text, "showcase")).sort(
      ([one], [other]) => Number(one) - Number(other),
    );
  // A callout inside a region keeps its tone; the region's edge is on its
  // own lines only.
  assert.deepEqual(looksOf("<center>\n\n:::info\nx\n:::\n\n</center>"), [
    [0, ["region"]],
    [1, ["region"]],
    [2, ["callout", "toneInfo"]],
    [3, ["callout", "toneInfo"]],
    [4, ["callout", "toneInfo"]],
    [5, ["region"]],
    [6, ["region"]],
  ]);
  // A disclosure inside a region, a callout inside a disclosure.
  assert.deepEqual(
    looksOf(
      "<center>\n\n<details>\n<summary>S</summary>\n\nz\n\n</details>\n\n</center>",
    ),
    [
      [0, ["region"]],
      [1, ["region"]],
      [2, ["details"]],
      [3, ["details"]],
      [4, ["details"]],
      [5, ["details"]],
      [6, ["details"]],
      [7, ["details"]],
      [8, ["region"]],
      [9, ["region"]],
    ],
  );
  assert.deepEqual(
    looksOf(
      "<details>\n<summary>S</summary>\n\n:::danger\ny\n:::\n\n</details>",
    )[4],
    [4, ["callout", "toneDanger"]],
  );
  // A quote keeps its edge, whichever holds the other, as Enter reads it.
  assert.deepEqual(looksOf(":::tip\n> q\n:::"), [
    [0, ["callout", "toneSuccess"]],
    [1, ["quote"]],
    [2, ["callout", "toneSuccess"]],
  ]);
  for (const text of ["> :::info\n> x\n> :::", "> <center>\n> x\n> </center>"])
    assert.deepEqual(
      looksOf(text),
      [0, 1, 2].map((line) => [line, ["quote"]]),
      text,
    );
  // A heading inside a box keeps its own look beside the box's edge.
  assert.deepEqual(looksOf(":::info\n# T\n:::")[1], [
    1,
    ["callout", "h1", "heading", "toneInfo"],
  ]);
});

test("a link knows its words and its address, for the link form", () => {
  const text =
    '[site](https://a.com "título") e <https://b.com> e www.c.com e [x](<d e>) e [vazio]() e ![capa](https://i.png) e [r][r]\n\n[r]: https://r.com';
  for (const dialect of ["note", ...FULL_DIALECTS] as DialectName[]) {
    const reading = readSource(text, dialect);
    assert.deepEqual(
      reading.links.map(({ from, to, wordsFrom, wordsTo, urlFrom, urlTo }) => ({
        link: text.slice(from, to),
        words: wordsFrom === null ? null : text.slice(wordsFrom, wordsTo!),
        url: text.slice(urlFrom, urlTo),
      })),
      [
        {
          link: '[site](https://a.com "título")',
          words: "site",
          url: "https://a.com",
        },
        { link: "<https://b.com>", words: null, url: "https://b.com" },
        { link: "www.c.com", words: null, url: "www.c.com" },
        { link: "[x](<d e>)", words: "x", url: "d e" },
        { link: "[vazio]()", words: "vazio", url: "" },
      ],
      dialect,
    );
  }
  // In a spoiler, its offsets are the text's.
  const covered = "||a\n[b](https://c.d)||";
  const [link] = readSource(covered, "review").links;
  assert.equal(covered.slice(link.urlFrom, link.urlTo), "https://c.d");
  // A compact page draws no link.
  assert.deepEqual(readSource("[a](https://b.c)", "comment").links, []);
});

test("a table is drawn as one only where its page keeps a table", () => {
  const text = "| a | b |\n|---|---|\n| 1 | 2 |";
  // The note's and the review's page keep none; the showcase's keeps one.
  for (const dialect of ["note", ...FULL_DIALECTS] as DialectName[]) {
    const schema =
      DIALECTS[dialect].renderer === "showcase"
        ? sanitizeSchema
        : reviewSanitizeSchema;
    assert.equal(
      readSource(text, dialect).lines.size > 0,
      schema.tagNames.includes("table"),
      `the ${dialect}'s page and field must agree on tables`,
    );
  }
  // The cells' words stay plain; the pipes and the row under the head are
  // syntax. A cell past the head's is not drawn on the page: syntax too.
  const extra = "| a | b |\n|---|:-:|\n| `|` | **c** |";
  assert.deepEqual(runs(extra, "note", "strong"), []);
  assert.ok(runs(extra, "note", "marker").includes("| **c** |"));
});

test("a fence closes only where the page closes it", () => {
  // Four spaces past the fence's indent, a line of backticks is code.
  const indented = readSource("```\n    ```", "note");
  assert.equal(indented.codeBlocks[0].closingLine, null);
  assert.deepEqual(runs("```\n    ```", "note", "marker"), ["```"]);
  // A fence with no code, and one in a list item, close.
  assert.equal(readSource("```\n```", "comment").codeBlocks[0].closingLine, 1);
  assert.equal(
    readSource("- ```\n  x\n  ```", "comment").codeBlocks[0].closingLine,
    2,
  );
  assert.equal(
    readSource("10. a\n    ```\n    x\n    ```", "note").codeBlocks[0]
      .closingLine,
    3,
  );
});
