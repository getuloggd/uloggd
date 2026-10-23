import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getSchema } from "@tiptap/core";
import { Node, type Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { spoilerBarred } from "@/components/shared/rich-text/extensions/spoiler";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import {
  DIALECT_NAMES,
  DIALECTS,
  dialectHas,
  measureText,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { canonical } from "@/shared/text/markdown/codec/canonical";
import {
  markdownLength,
  parseMarkdown,
  saveMarkdown,
  serializeMarkdown,
  type RichDoc,
  type RichNode,
} from "@/shared/text/markdown/codec/markdown-codec";
import { parseText } from "@/shared/text/markdown/codec/parse";
import { drawnKey } from "@/shared/text/markdown/codec/piece";
import { parsedOriginal } from "@/shared/text/markdown/codec/serialize";
import {
  readText,
  sanitized,
  type HastNode,
} from "@/shared/text/markdown/codec/reading";
import { RICH_TEXT_CORPUS } from "./corpus.mts";
import { random, randomDocument } from "./rich-text-fuzz.mts";

/**
 * The rich text codec (docs/architecture/rich-text.md, section 2, "Tests"):
 * 1 lossless, 2 edit-equivalence, 3 spoiler safety, 4 the schema, 5 the
 * dialect guard and 6 the fuzz, over `RICH_TEXT_CORPUS` read in every
 * dialect (each text's own, and the others, where most of it is source).
 */

const schemas = new Map<DialectName, Schema>();
const schemaOf = (dialect: DialectName) => {
  let schema = schemas.get(dialect);
  if (!schema)
    schemas.set(dialect, (schema = getSchema(extensionsFor(dialect))));
  return schema;
};

const parses = new Map<string, RichDoc>();
/** A corpus text parsed once per dialect for the tests below. */
function parsed(text: string, dialect: DialectName) {
  const key = `${dialect}\u0000${text}`;
  let doc = parses.get(key);
  if (!doc) {
    parses.set(key, (doc = parseMarkdown(text, dialect)));
    // Read by the codec's steps, not kept whole by its fallback.
    assert.ok(
      !parsedOriginal(text, dialect).failed,
      `${dialect}: ${JSON.stringify(text)}`,
    );
  }
  return doc;
}

const texts = [...new Set(RICH_TEXT_CORPUS.map((entry) => entry.text))];

const VARIANT = { review: "review", showcase: "showcase", note: "review" };

/**
 * How the page draws a text: `MarkdownContent` for the dialects it draws
 * (spoiler groups numbered by where each first appears, as a text read in
 * pieces numbers them from zero), and the compact reading's tree for the
 * others (`RichText`, phase 2, has no component yet).
 */
function drawn(text: string, dialect: DialectName) {
  if (DIALECTS[dialect].renderer === "compact") return drawnKey(text, dialect);
  const numbers = new Map<string, number>();
  return renderToStaticMarkup(
    createElement(MarkdownContent, {
      content: text,
      lang: "pt-BR",
      variant: VARIANT[dialect as keyof typeof VARIANT] as "review",
    }),
  ).replace(/data-spoiler-group="([^"]*)"/g, (_, group: string) => {
    if (!numbers.has(group)) numbers.set(group, numbers.size);
    return `data-spoiler-group="${numbers.get(group)}"`;
  });
}

const fresh = (doc: RichDoc, dialect: DialectName) =>
  serializeMarkdown(doc, dialect, undefined, { reuse: "none" });

test("1. lossless: every corpus text comes back byte for byte, in every dialect", () => {
  for (const dialect of DIALECT_NAMES)
    for (const text of texts) {
      const doc = parsed(text, dialect);
      // Untouched, the document is the original.
      assert.equal(serializeMarkdown(doc, dialect, text), text, dialect);
      // Block by block, each block its original slice.
      assert.equal(
        serializeMarkdown(doc, dialect, text, { reuse: "blocks" }),
        text,
        `${dialect}: ${JSON.stringify(text)}`,
      );
    }
});

test("2. edit-equivalence: written fresh, a text draws, parses and writes the same", () => {
  for (const entry of RICH_TEXT_CORPUS) {
    const doc = parsed(entry.text, entry.dialect);
    const y = fresh(doc, entry.dialect);
    const label = `${entry.dialect}: ${JSON.stringify(entry.text)}`;
    assert.equal(
      drawn(y, entry.dialect),
      drawn(entry.text, entry.dialect),
      label,
    );
    const again = parseMarkdown(y, entry.dialect);
    assert.equal(
      canonical(again.content, "renumber"),
      canonical(doc.content, "renumber"),
      label,
    );
    assert.equal(fresh(again, entry.dialect), y, label);
  }
  // In the other dialects, the page's tree (the full renderers draw from
  // it) is the comparison.
  for (const dialect of DIALECT_NAMES)
    for (const text of texts) {
      const doc = parsed(text, dialect);
      const y = fresh(doc, dialect);
      const label = `${dialect}: ${JSON.stringify(text)}`;
      assert.equal(drawnKey(y, dialect), drawnKey(text, dialect), label);
      const again = parseMarkdown(y, dialect);
      assert.equal(
        canonical(again.content, "renumber"),
        canonical(doc.content, "renumber"),
        label,
      );
      assert.equal(fresh(again, dialect), y, label);
    }
});

const LETTERS = /[\p{L}\p{N}]/gu;

/**
 * The letters and digits a drawn text covers, in reading order: what a
 * reader cannot read before revealing it.
 */
function coveredLetters(text: string, dialect: DialectName) {
  let letters = "";
  const walk = (node: HastNode, covered: boolean) => {
    if (node.type === "text" && covered)
      letters += ((node.value ?? "").match(LETTERS) ?? []).join("");
    for (const child of node.children ?? [])
      walk(child, covered || node.tagName === "spoiler");
  };
  walk(sanitized(readText(text, dialect).tree, dialect), false);
  return letters;
}

/** Whether `some` is in `all` in the same order, other letters between. */
function within(some: string, all: string) {
  let at = 0;
  for (const letter of some) {
    at = all.indexOf(letter, at);
    if (at < 0) return false;
    at += letter.length;
  }
  return true;
}

test("3. spoiler safety: written fresh, a text covers everything it covered", () => {
  for (const dialect of DIALECT_NAMES)
    for (const text of texts) {
      const covered = coveredLetters(text, dialect);
      if (!covered) continue;
      const y = fresh(parsed(text, dialect), dialect);
      assert.ok(
        within(covered, coveredLetters(y, dialect)),
        `${dialect}: ${JSON.stringify(text)}`,
      );
    }
});

/** Every attribute the JSON gives a node or a mark is one the schema has. */
function attributesKnown(node: RichNode, schema: Schema, path: string) {
  for (const name of Object.keys(node.attrs ?? {}))
    assert.ok(
      name in (schema.nodes[node.type].spec.attrs ?? {}),
      `${path}: ${node.type}.${name}`,
    );
  for (const mark of node.marks ?? [])
    for (const name of Object.keys(mark.attrs ?? {}))
      assert.ok(
        name in (schema.marks[mark.type].spec.attrs ?? {}),
        `${path}: ${mark.type}.${name}`,
      );
  for (const child of node.content ?? []) attributesKnown(child, schema, path);
}

test("4. every parsed document is valid in its dialect's schema", () => {
  for (const dialect of DIALECT_NAMES) {
    const schema = schemaOf(dialect);
    for (const text of texts) {
      const doc = parsed(text, dialect);
      const label = `${dialect}: ${JSON.stringify(text)}`;
      assert.doesNotThrow(() => Node.fromJSON(schema, doc).check(), label);
      attributesKnown(doc as RichNode, schema, label);
    }
  }
});

/** The node and mark types a document uses. */
function typesOf(node: RichNode, found = new Set<string>()) {
  found.add(node.type);
  for (const mark of node.marks ?? []) found.add(mark.type);
  for (const child of node.content ?? []) typesOf(child, found);
  return found;
}

const sourcesOf = (doc: RichDoc) =>
  doc.content
    .filter((block) => block.type === "sourceBlock")
    .map((block) => block.attrs?.source);

test("5. dialect guard: what a dialect has no node for comes back byte for byte", () => {
  // Constructs a full renderer reads, with the dialects that have no node
  // for them: there, each is a source atom holding exactly its text.
  const outside: Array<[string, readonly DialectName[]]> = [
    ["| a | b |\n|---|---|\n| 1 | 2 |", ["review", "showcase", "note"]],
    ["<div>raw</div>", ["review", "showcase", "note"]],
    ["<!-- nota -->", ["review", "showcase", "note"]],
    ["Texto <kbd>Ctrl</kbd> aqui", ["review", "showcase", "note"]],
    ["Texto[^1]\n\n[^1]: nota", ["review", "showcase", "note"]],
    ["# Título", ["note"]],
    ["> citação", ["note"]],
    ["[link](https://example.com)", ["note"]],
    ["![capa](https://example.com/a.png)", ["note"]],
    ["~~riscado~~", ["note"]],
    ["---", ["review", "note"]],
    ["- [ ] tarefa\n- [x] feita", ["review", "note"]],
    [":::info\nCaixa\n:::", ["review", "note"]],
    [
      "<details>\n<summary>Mais</summary>\n\nCorpo\n\n</details>",
      ["review", "note"],
    ],
    ["<center>\n\nNo meio\n\n</center>", ["review", "note"]],
    ['<img src="https://example.com/a.png" alt="a" width="320" />', ["review"]],
  ];
  for (const [text, dialects] of outside)
    for (const dialect of dialects) {
      const doc = parseMarkdown(text, dialect);
      const label = `${dialect}: ${JSON.stringify(text)}`;
      assert.ok(sourcesOf(doc).length, label);
      for (const source of sourcesOf(doc))
        assert.ok(text.includes(String(source)), label);
      assert.equal(fresh(doc, dialect), text, label);
    }
  // A compact dialect does not read them at all: they stay its text.
  const text = [
    "# Título",
    "> citação",
    "[link](https://example.com)",
    "![capa](https://example.com/a.png)",
    "<b>negrito</b> e <!-- nota -->",
    "~~riscado~~ e | a | b |",
    "Título\n===",
    "    recuado",
    "https://example.com e <https://example.com>",
  ];
  const compact: DialectName[] = ["comment", "caption", "bio"];
  for (const dialect of compact)
    for (const one of text) {
      const doc = parseMarkdown(one, dialect);
      const label = `${dialect}: ${JSON.stringify(one)}`;
      assert.deepEqual(sourcesOf(doc), [], label);
      for (const type of typesOf(doc as RichNode))
        assert.ok(
          ["doc", "text"].includes(type) || dialectHas(dialect, type as never),
          `${label}: ${type}`,
        );
      assert.equal(fresh(doc, dialect), one.trim(), label);
    }
  // And what the bio and the thought leave out of the comment set.
  for (const dialect of ["bio", "thought"] as const)
    for (const one of ["- item", "1. item", "`código`", "||segredo||"]) {
      const doc = parseMarkdown(one, dialect);
      assert.deepEqual(sourcesOf(doc), [], `${dialect}: ${one}`);
      assert.equal(fresh(doc, dialect), one, `${dialect}: ${one}`);
    }
  // Every parsed document holds only its dialect's nodes and marks.
  for (const dialect of DIALECT_NAMES)
    for (const one of texts)
      for (const type of typesOf(parsed(one, dialect) as RichNode))
        assert.ok(
          ["doc", "text"].includes(type) || dialectHas(dialect, type as never),
          `${dialect}: ${type}`,
        );
});

/**
 * The letters and digits a document covers with spoiler marks, in reading
 * order (a game shortcode is drawn as its card, without letters).
 */
function markedLetters(node: RichNode, dialect: DialectName): string {
  const covered = node.marks?.some((mark) => mark.type === "spoiler");
  let text = "";
  if (covered && node.type === "text") text = node.text ?? "";
  if (covered && node.type === "mention")
    text = String(node.attrs?.username ?? "");
  if (dialect === "showcase")
    text = text.replace(/!game(?::[\w-]+)?\([^)\n]*\)/g, " ");
  return (
    (text.match(LETTERS) ?? []).join("") +
    (node.content ?? []).map((child) => markedLetters(child, dialect)).join("")
  );
}

// 100 documents per dialect by default (a few seconds); the plan's 10,000
// with `RICH_TEXT_FUZZ=10000`.
const FUZZ = Number(process.env.RICH_TEXT_FUZZ) || 100 * DIALECT_NAMES.length;

test(`6. fuzz: ${FUZZ} random documents pass the whole-document check`, () => {
  const next = random(20261022);
  for (let count = 0; count < FUZZ; count++) {
    const dialect = DIALECT_NAMES[count % DIALECT_NAMES.length];
    const doc = randomDocument(next, dialect);
    const label = `${dialect} #${count}: ${JSON.stringify(doc)}`;
    // Built from the schema's own operations: valid in it.
    Node.fromJSON(schemaOf(dialect), doc).check();
    const saved = saveMarkdown(doc, dialect, undefined, { report: false });
    assert.ok(saved.ok, label);
    // What the editor covers, the page covers.
    assert.ok(
      within(
        markedLetters(doc as RichNode, dialect),
        coveredLetters(saved.text, dialect),
      ),
      label,
    );
  }
});

test("an edited block is written fresh and every other block stays as it was", () => {
  const original = RICH_TEXT_CORPUS.find((entry) =>
    entry.text.startsWith("# Minha vitrine"),
  )!.text;
  const doc = parseMarkdown(original, "showcase");
  const edited = structuredClone(doc);
  const block = edited.content.find(
    (one) => one.content?.[0]?.text === "Quatro quebras acima viram espaço.",
  )!;
  block.content![0].text = "Quatro quebras acima, e mais nada.";
  assert.equal(
    serializeMarkdown(edited, "showcase", original),
    original.replace(
      "Quatro quebras acima viram espaço.",
      "Quatro quebras acima, e mais nada.",
    ),
  );
  // Without ids, a document that still reads as the original is it.
  assert.equal(
    serializeMarkdown(
      parseMarkdown(original, "showcase", { ids: false }),
      "showcase",
      original,
    ),
    original,
  );
  assert.ok(
    parseMarkdown(original, "showcase", { ids: false }).content.every(
      (one) => one.attrs?.srcId === undefined,
    ),
  );
});

test("the editor's own ProseMirror nodes serialize as their JSON does", () => {
  const original = "Um **texto** com @ana.\n\n- item\n- ||segredo||\n\nFim.";
  const schema = schemaOf("review");
  const json = parseMarkdown(original, "review");
  const doc = Node.fromJSON(schema, json);
  assert.equal(serializeMarkdown(doc, "review", original), original);
  // An edit as ProseMirror makes one: a new last paragraph, the other
  // blocks the same nodes.
  const typed = doc.copy(
    doc.content.replaceChild(
      doc.childCount - 1,
      schema.nodes.paragraph.create(null, schema.text("Fim de *verdade*.")),
    ),
  );
  assert.equal(typed.child(0), doc.child(0));
  const written = serializeMarkdown(typed, "review", original);
  assert.equal(
    written,
    "Um **texto** com @ana.\n\n- item\n- ||segredo||\n\nFim de \\*verdade\\*.",
  );
  // The same again (the unchanged blocks come from the cache).
  assert.equal(serializeMarkdown(typed, "review", original), written);
  assert.equal(
    markdownLength(typed, "review", original),
    measureText("review", written),
  );
});

test("a save the codec cannot write is refused and reported without the text", () => {
  const events: Array<{ message: string }> = [];
  const globals = globalThis as Record<string, unknown>;
  const window = {
    dispatchEvent: (event: { message: string }) => events.push(event),
  };
  class ErrorEvent {
    message: string;
    constructor(_type: string, init: { message: string }) {
      this.message = init.message;
    }
  }
  globals.window = window;
  globals.ErrorEvent = ErrorEvent;
  try {
    // A source atom moved into a quote: the quote's text then reads as one
    // atom, not as a quote holding one.
    const doc: RichDoc = {
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            { type: "sourceBlock", attrs: { source: "<div>segredo</div>" } },
          ],
        },
      ],
    };
    const saved = saveMarkdown(doc, "review");
    assert.equal(saved.ok, false);
    assert.equal(events.length, 1);
    assert.match(events[0].message, /blockquote/);
    assert.doesNotMatch(events[0].message, /segredo/);
    // Unreported when asked.
    saveMarkdown(doc, "review", undefined, { report: false });
    assert.equal(events.length, 1);
  } finally {
    delete globals.window;
    delete globals.ErrorEvent;
  }
});

const BOM = String.fromCharCode(0xfeff);
const NBSP = String.fromCharCode(0xa0);

test("a piece that draws nothing is a source atom holding it", () => {
  for (const text of [
    "|| ||",
    "||\n||",
    "<!--",
    "<!DOCTYPE html>",
    "<?php x",
    "<![CDATA[x",
  ])
    for (const dialect of ["review", "showcase", "note"] as const)
      assert.deepEqual(
        sourcesOf(parseMarkdown(text, dialect)),
        [text],
        `${dialect}: ${JSON.stringify(text)}`,
      );
  assert.deepEqual(sourcesOf(parseMarkdown("|| ||", "comment")), ["|| ||"]);
  // A line of no-break spaces at either end draws nothing there.
  assert.deepEqual(sourcesOf(parseMarkdown(`a\n\n${NBSP}`, "review")), [NBSP]);
  assert.deepEqual(sourcesOf(parseMarkdown(`${NBSP}\n\na`, "review")), [NBSP]);
});

test("a byte order mark that opens a text stays, and an edit loses no character", () => {
  const text = `${BOM}um\n\ndois\n\ntrês.`;
  for (const dialect of DIALECT_NAMES.filter(
    (name) => DIALECTS[name].multiline,
  )) {
    const doc = parseMarkdown(text, dialect);
    assert.deepEqual(
      doc.content.map((block) => block.content?.[0]?.text),
      ["um", "dois", "três."],
      dialect,
    );
    const added = structuredClone(doc);
    added.content.push({
      type: "paragraph",
      content: [{ type: "text", text: "novo" }],
    });
    assert.deepEqual(
      saveMarkdown(added, dialect, text, { report: false }),
      { ok: true, text: `${text}\n\nnovo` },
      dialect,
    );
    const first = structuredClone(doc);
    first.content[0].content![0].text = "UM";
    assert.deepEqual(
      saveMarkdown(first, dialect, text, { report: false }),
      { ok: true, text: `${BOM}UM\n\ndois\n\ntrês.` },
      dialect,
    );
  }
  // A second one is the text's own: read alone it would be lost, so the
  // piece it opens stays as source, and a block after it still saves.
  const twice = `${BOM}${BOM}a`;
  const doc = parseMarkdown(twice, "review");
  assert.deepEqual(sourcesOf(doc), [`${BOM}a`]);
  doc.content.push({
    type: "paragraph",
    content: [{ type: "text", text: "novo" }],
  });
  assert.deepEqual(saveMarkdown(doc, "review", twice, { report: false }), {
    ok: true,
    text: `${twice}\n\nnovo`,
  });
});

test("a parse that fails keeps the whole text as one source atom, reported without it", () => {
  const events: Array<{ message: string }> = [];
  const globals = globalThis as Record<string, unknown>;
  globals.window = {
    dispatchEvent: (event: { message: string }) => events.push(event),
  };
  globals.ErrorEvent = class {
    message: string;
    constructor(_type: string, init: { message: string }) {
      this.message = init.message;
    }
  };
  try {
    // A dialect the steps cannot read stands in for a text they fail on
    // (the corpus has none: `parsed` checks every one of them).
    const result = parseText("um <b>segredo</b>", "nenhum" as DialectName, {
      validate: true,
    });
    assert.equal(result.failed, true);
    assert.deepEqual(result.doc.content, [
      {
        type: "sourceBlock",
        attrs: { source: "um <b>segredo</b>", srcId: "0.0" },
      },
    ]);
    assert.equal(events.length, 1);
    assert.match(events[0].message, /parse failed \(nenhum\)/);
    assert.doesNotMatch(events[0].message, /segredo/);
  } finally {
    delete globals.window;
    delete globals.ErrorEvent;
  }
});

test("the document parseMarkdown gives is the caller's to change", () => {
  // It comes from the cache the first serialize reads: a copy, so a change
  // to it never reaches the original's parse.
  const text = "Um **texto**.\n\nOutro.";
  const doc = parseMarkdown(text, "review");
  doc.content[0].content![0].text = "Mudado ";
  assert.equal(
    parseMarkdown(text, "review").content[0].content![0].text,
    "Um ",
  );
  assert.equal(
    serializeMarkdown(parseMarkdown(text, "review"), "review", text),
    text,
  );
});

test("a spoiler is refused over code it could never be saved in", () => {
  for (const dialect of ["review", "comment"] as const) {
    const schema = schemaOf(dialect);
    const barred = (text: string, from: number, to: number, type: string) => {
      const doc = schema.nodeFromJSON({
        type: "doc",
        content: [{ type, content: [{ type: "text", text }] }],
      });
      const selection = TextSelection.create(doc, 1 + from, 1 + to);
      return spoilerBarred(
        EditorState.create({ schema, doc, selection }),
        schema.marks.spoiler,
      );
    };
    const label = (text: string) => `${dialect}: ${JSON.stringify(text)}`;
    // The page would read the code's own bars, or the bars against a line
    // break, as other spoilers: the save could never pass.
    for (const [text, from, to] of [
      ["if (a || b) {}", 0, 14],
      ["if (a || b) {}", 10, 14],
      ["a\n", 0, 2],
    ] as const)
      assert.equal(barred(text, from, to, "codeBlock"), true, label(text));
    // Other code and every paragraph can be covered, a blank line inside
    // the covered run included (`~~~\n||a\n\nb||\n~~~`).
    for (const [text, from, to] of [
      ["a | b", 0, 5],
      ["ls | grep x", 0, 11],
      ["boss = Aerith", 7, 13],
      ["a\n\nb", 0, 4],
    ] as const)
      assert.equal(barred(text, from, to, "codeBlock"), false, label(text));
    assert.equal(barred("a || b", 0, 6, "paragraph"), false, dialect);
  }
});
