import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import remarkParse from "remark-parse";
import { unified } from "unified";
import {
  positionOf,
  sourceDocument,
  sourceJSON,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import { SourceFormatting } from "@/components/shared/rich-text/extensions/source-formatting";
import { SourceShortcuts } from "@/components/shared/rich-text/extensions/source-shortcuts";
import {
  RichText,
  type CompactDialectName,
} from "@/components/shared/rich-text/rich-text";
import { remarkCompactSyntax } from "@/shared/text/markdown/compact-syntax";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import {
  readSource,
  writesFormat,
} from "@/shared/text/markdown/source-reading";

/**
 * Strikethrough in the compact dialects (owner decision, 2026-10-24): a
 * comment, a caption, a bio and a thought read `~~words~~` as Discord does,
 * with GitHub's strikethrough syntax alone. Two tildes only; nothing else of
 * GFM comes with it; code keeps its tildes. The page, the plain text and the
 * field read it alike.
 */

const COMPACT: readonly CompactDialectName[] = [
  "comment",
  "caption",
  "bio",
  "thought",
];
/** The compact dialects that read code: the bio and the thought do not. */
const WITH_CODE: readonly CompactDialectName[] = ["comment", "caption"];

/** The text as its page draws it, the renderer's classes left out. */
const draw = (text: string, dialect: CompactDialectName) =>
  renderToStaticMarkup(
    createElement(RichText, { text, dialect, lang: "pt-BR" }),
  ).replace(/^<div[^>]*>|<\/div>$/g, "");

/** The runs of one look the field draws, as their characters. */
const runs = (text: string, dialect: DialectName, look: string) =>
  readSource(text, dialect)
    .marks.filter((mark) => mark.look === look)
    .map((mark) => text.slice(mark.from, mark.to));

/** The node types the compact syntax reads in a text. */
function nodeTypes(text: string, dialect: CompactDialectName) {
  const types = new Set<string>();
  const walk = (node: { type: string; children?: unknown[] }) => {
    types.add(node.type);
    for (const child of node.children ?? []) walk(child as typeof node);
  };
  walk(
    unified()
      .use(remarkParse)
      .use(remarkCompactSyntax, dialect)
      .parse(text) as never,
  );
  return types;
}

test("the page draws `~~words~~` struck in every compact dialect", () => {
  for (const dialect of COMPACT) {
    assert.equal(
      draw("um ~~riscado~~ aqui", dialect),
      "<p>um <del>riscado</del> aqui</p>",
      dialect,
    );
    // What a struck run holds keeps its own look.
    assert.equal(
      draw("~~a **b** @ana~~", dialect),
      '<p><del>a <strong>b</strong> <a class="user-mention" href="/pt-BR/u/ana">@ana</a></del></p>',
      dialect,
    );
  }
});

test("two tildes only: one tilde, an unclosed pair and a lone run stay text", () => {
  for (const dialect of COMPACT)
    for (const text of ["~um~", "~~aberto", "fechado~~", "a ~~ b ~~ c"]) {
      const drawn = draw(text, dialect);
      assert.doesNotMatch(drawn, /<del>/, `${dialect}: ${text}`);
      assert.deepEqual(
        readSource(text, dialect).marks,
        [],
        `${dialect}: ${text}`,
      );
    }
  // The full renderers read GitHub's syntax whole, one tilde included, and
  // the field with them, its tilde dimmed: they are not changed here.
  for (const dialect of ["note", "review", "showcase"] as const) {
    assert.deepEqual(runs("~um~", dialect, "strike"), ["um"], dialect);
    assert.deepEqual(runs("~um~", dialect, "marker"), ["~", "~"], dialect);
  }
});

test("code keeps its tildes, where the dialect reads code", () => {
  for (const dialect of WITH_CODE) {
    assert.equal(
      draw("use `~~x~~` aqui", dialect),
      "<p>use <code>~~x~~</code> aqui</p>",
      dialect,
    );
    for (const text of ["```\n~~x~~\n```", "~~~\n~~x~~\n~~~"]) {
      const drawn = draw(text, dialect);
      assert.doesNotMatch(drawn, /<del>/, `${dialect}: ${text}`);
      assert.match(drawn, /~~x~~/, `${dialect}: ${text}`);
      assert.deepEqual(
        runs(text, dialect, "strike"),
        [],
        `${dialect}: ${text}`,
      );
    }
    assert.deepEqual(runs("use `~~x~~` aqui", dialect, "strike"), [], dialect);
  }
  // The bio and the thought read no code: their backticks are text, and
  // the page and the field strike what the tildes hold all the same.
  for (const dialect of ["bio", "thought"] as const) {
    assert.equal(draw("`~~x~~`", dialect), "<p>`<del>x</del>`</p>", dialect);
    assert.deepEqual(runs("`~~x~~`", dialect, "strike"), ["x"], dialect);
  }
});

test("only the strikethrough joins: no table, address, footnote or task list", () => {
  for (const dialect of COMPACT) {
    assert.ok(nodeTypes("~~x~~", dialect).has("delete"), dialect);
    for (const text of [
      "| a | b |\n| - | - |\n| 1 | 2 |",
      "veja www.uloggd.com e https://uloggd.com",
      "nota[^1]\n\n[^1]: aqui",
      "- [x] feito",
    ]) {
      const types = nodeTypes(text, dialect);
      for (const type of [
        "table",
        "link",
        "footnoteReference",
        "footnoteDefinition",
        "delete",
      ])
        assert.ok(!types.has(type), `${dialect} reads a ${type}: ${text}`);
    }
    // The flag that says GFM is read whole stays off.
    assert.equal(DIALECTS[dialect].gfm, false, dialect);
  }
  // A list item keeps its box as text: no task list.
  assert.equal(
    draw("- [x] feito", "comment"),
    "<ul>\n<li>[x] feito</li>\n</ul>",
  );
});

test("the plain text keeps a struck run's words, without the tildes", () => {
  for (const dialect of COMPACT) {
    assert.equal(
      markdownPlainText("um ~~riscado~~ aqui", dialect),
      "um riscado aqui",
      dialect,
    );
    assert.equal(markdownPlainText("~um~", dialect), "~um~", dialect);
  }
  assert.equal(
    markdownPlainText("use `~~x~~` aqui", "comment"),
    "use ~~x~~ aqui",
  );
});

test("the field draws the strike as the page does: the words struck, the tildes dimmed", () => {
  for (const dialect of COMPACT) {
    const text = "um ~~riscado~~ aqui";
    assert.deepEqual(runs(text, dialect, "strike"), ["riscado"], dialect);
    assert.deepEqual(runs(text, dialect, "marker"), ["~~", "~~"], dialect);
    assert.deepEqual(
      readSource(text, dialect).spans.map((span) => [
        span.format,
        text.slice(span.from, span.to),
        text.slice(span.innerFrom, span.innerTo),
      ]),
      [["strike", "~~riscado~~", "riscado"]],
      dialect,
    );
    // Inside a spoiler too, where the dialect has spoilers.
    if (dialect === "comment") {
      assert.deepEqual(runs("||~~x~~||", dialect, "strike"), ["x"]);
      assert.deepEqual(runs("||~~x~~||", dialect, "spoiler"), ["~~x~~"]);
    }
    assert.equal(writesFormat(dialect, "strike"), true, dialect);
  }
});

/** Ctrl+Shift+X (Cmd on a Mac), as ProseMirror hands it to the keymaps. */
function pressStrike(editor: Editor) {
  const mac = /Mac|iP(hone|[oa]d)/.test(globalThis.navigator?.platform ?? "");
  const event = {
    key: "X",
    keyCode: 88,
    shiftKey: true,
    altKey: false,
    ctrlKey: !mac,
    metaKey: mac,
    preventDefault: () => {},
  } as unknown as KeyboardEvent;
  return editor.state.plugins.some(
    (plugin) =>
      plugin.props.handleKeyDown?.call(plugin, editor.view, event) === true,
  );
}

test("Ctrl+Shift+X writes the tildes in a comment, and takes them away", () => {
  // No document in Node: the editor runs headless, on its state alone,
  // which a headless editor makes without the plugins a mounted one has.
  const editor = new Editor({
    element: null,
    extensions: [
      ...sourceDocument(true),
      SourceFormatting.configure({ dialect: "comment" }),
      SourceShortcuts.configure({ dialect: "comment" }),
    ],
    content: sourceJSON("um riscado"),
  });
  try {
    editor.view.updateState(
      editor.state.reconfigure({ plugins: editor.extensionManager.plugins }),
    );
    editor.commands.setTextSelection({
      from: positionOf(editor.state.doc, 3),
      to: positionOf(editor.state.doc, 10),
    });
    assert.equal(pressStrike(editor), true);
    assert.equal(sourceText(editor.state.doc), "um ~~riscado~~");
    assert.equal(pressStrike(editor), true);
    assert.equal(sourceText(editor.state.doc), "um riscado");
  } finally {
    editor.destroy();
  }
});
