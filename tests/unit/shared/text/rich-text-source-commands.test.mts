import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Editor, getSchema } from "@tiptap/core";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import {
  offsetOf,
  positionOf,
  sourceDocument,
  sourceJSON,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  SourceFormatting,
  sourceFormattingPlugin,
} from "@/components/shared/rich-text/extensions/source-formatting";
import { SourceToolShortcuts } from "@/components/shared/rich-text/extensions/source-tool-shortcuts";
import {
  activeTools,
  gameAt,
  gameEditKind,
  headingLevelAt,
  indentLines,
  insertBlock,
  linkAt,
  replaceGame,
  replaceLink,
  setHeading,
  takesSeveralGames,
  toggleCodeFence,
  toggleLines,
  toolEdit,
  toolSource,
  typeMention,
  unlink,
  wrapLines,
  writeInline,
  type LineFormat,
  type ToolValues,
} from "@/components/shared/rich-text/source-commands";
import {
  toolbarFor,
  toolsOf,
  type RichTool,
} from "@/components/shared/rich-text/toolbar-tools";
import type { UiLang } from "@/shared/i18n/ui-text";
import type { DialectName } from "@/shared/text/markdown/dialects";
import { readSource } from "@/shared/text/markdown/source-reading";

/** Written by its code, so this file holds none. */
const LONG_DASH = String.fromCharCode(0x2014);

/**
 * The long editor's toolbar as edits of the stored text
 * (docs/architecture/rich-text.md, section 3, "Full editor", and the
 * owner's decision of 2026-10-24): every tool writes its Markdown, or takes
 * it away, as a person would type it, checked tool by tool against the
 * Markdown editor's text table (CodeMirror, which wrote the review and the
 * showcase before), with the changes the decision made named where they
 * differ.
 *
 * The texts mark the selection: `‸` is the caret, `⟦` and `⟧` the start and
 * the end of a selection.
 */

const CARET = "‸";
const OPEN = "⟦";
const CLOSE = "⟧";

const schema = getSchema(sourceDocument(true));

/** A text with its marks as the text and the selection's offsets. */
function marked(source: string) {
  let text = "";
  let from = -1;
  let to = -1;
  for (const character of source) {
    if (character === CARET) from = to = text.length;
    else if (character === OPEN) from = text.length;
    else if (character === CLOSE) to = text.length;
    else text += character;
  }
  if (from === -1) from = to = text.length;
  return { text, from, to };
}

/** The editor's state over a marked text, read as the dialect's page. */
function at(dialect: DialectName, source: string) {
  const { text, from, to } = marked(source);
  const state = EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [sourceFormattingPlugin(dialect)],
  });
  return state.apply(
    state.tr.setSelection(
      TextSelection.create(
        state.doc,
        positionOf(state.doc, from),
        positionOf(state.doc, to),
      ),
    ),
  );
}

/** A state's text with its selection marked. */
function shown(state: EditorState) {
  const text = sourceText(state.doc);
  const from = offsetOf(state.doc, state.selection.from);
  const to = offsetOf(state.doc, state.selection.to);
  if (from === to) return text.slice(0, from) + CARET + text.slice(from);
  return (
    text.slice(0, from) + OPEN + text.slice(from, to) + CLOSE + text.slice(to)
  );
}

/** What an edit leaves, marked; it must be an edit. */
function after(state: EditorState, tr: Transaction | null) {
  assert.ok(tr, `an edit of ${JSON.stringify(shown(state))}`);
  // And the document holds lines of text only: no line break inside one.
  const next = state.apply(tr);
  next.doc.forEach((line) => assert.ok(!line.textContent.includes("\n")));
  return shown(next);
}

const COVER = "https://example.com/capa.png";

/** What each form tool's form (or the game picker) gives. */
const VALUES: Partial<Record<RichTool, ToolValues>> = {
  link: { url: "example.com" },
  image: { url: COVER },
  imagesize: { url: COVER, text: "capa", width: "400" },
  spoilerimage: { url: COVER, text: "capa", width: "400" },
  youtube: { url: "https://youtu.be/dQw4w9WgXcQ" },
  game: { games: [{ slug: "e2e-game-1", favorite: false }] },
  gamemini: { games: [{ slug: "e2e-game-1", favorite: false }] },
  gamegrid: {
    games: [
      { slug: "e2e-game-1", favorite: false },
      { slug: "e2e-game-2", favorite: true },
    ],
  },
  gamegridauto: {
    games: [
      { slug: "e2e-game-1", favorite: false },
      { slug: "e2e-game-2", favorite: true },
    ],
  },
};

const WORDS = "uma ⟦palavra⟧ aqui";

/**
 * Each tool in an empty field, and with a word selected in a line, in
 * Portuguese. Where it differs from the Markdown editor's table
 * (`inventory-codemirror.md` 1.4), the comment says what changed.
 */
const EXPECTED: Record<
  RichTool,
  {
    empty: string;
    selected: string;
    review?: { empty: string; selected: string };
  }
> = {
  // Changed: with nothing selected, an empty pair with the caret inside
  // (Discord's way, the compact field's `toggleFormat`), not `**texto**`.
  bold: { empty: "**‸**", selected: "uma **⟦palavra⟧** aqui" },
  italic: { empty: "*‸*", selected: "uma *⟦palavra⟧* aqui" },
  strikethrough: { empty: "~~‸~~", selected: "uma ~~⟦palavra⟧~~ aqui" },
  code: { empty: "`‸`", selected: "uma `⟦palavra⟧` aqui" },
  spoiler: { empty: "||‸||", selected: "uma ||⟦palavra⟧|| aqui" },
  // Changed: the address from the link form (`https://` added), not the
  // literal `[texto](https://)`; with no words, the address alone.
  link: {
    empty: "https://example.com‸",
    selected: "uma [palavra](https://example.com)‸ aqui",
  },
  // Changed: the address from the form, the selection the description.
  image: {
    empty: `![](${COVER})‸`,
    selected: `uma ![palavra](${COVER})‸ aqui`,
  },
  // Changed: the description and the width from the form, never the
  // Portuguese `descrição` in every language.
  imagesize: {
    empty: `<img src="${COVER}" alt="capa" width="400" />‸`,
    selected: `uma palavra aqui\n\n<img src="${COVER}" alt="capa" width="400" />‸`,
  },
  // As before: a width only where the page keeps one (not the review).
  spoilerimage: {
    empty: `<spoilerimg src="${COVER}" alt="capa" width="400" />‸`,
    selected: `uma palavra aqui\n\n<spoilerimg src="${COVER}" alt="capa" width="400" />‸`,
    review: {
      empty: `<spoilerimg src="${COVER}" alt="capa" />‸`,
      selected: `uma palavra aqui\n\n<spoilerimg src="${COVER}" alt="capa" />‸`,
    },
  },
  // Changed: the form's address, not `watch?v=VIDEO_ID`.
  youtube: {
    empty: "https://youtu.be/dQw4w9WgXcQ‸",
    selected: "uma palavra aqui\n\nhttps://youtu.be/dQw4w9WgXcQ‸",
  },
  // Changed: every line selected, and taken away again (below).
  ul: { empty: "- ‸", selected: "- uma ⟦palavra⟧ aqui" },
  ol: { empty: "1. ‸", selected: "1. uma ⟦palavra⟧ aqui" },
  checklist: { empty: "- [ ] ‸", selected: "- [ ] uma ⟦palavra⟧ aqui" },
  quote: { empty: "> ‸", selected: "> uma ⟦palavra⟧ aqui" },
  // Changed: the `@` opens the people list; a selection stays as the name.
  mention: { empty: "@‸", selected: "uma @palavra‸ aqui" },
  // Changed: a block goes after the line, apart from it, never splitting
  // it; on an empty line, there.
  hr: { empty: "---‸", selected: "uma palavra aqui\n\n---‸" },
  // Changed: the selected lines (or the caret's) are fenced.
  codeblock: {
    empty: "```\n⟦código aqui⟧\n```",
    selected: "```\numa ⟦palavra⟧ aqui\n```",
  },
  // Changed: the words in the reader's language (they were Portuguese).
  table: {
    empty: "| ⟦Coluna 1⟧ | Coluna 2 |\n| --- | --- |\n| dado | dado |",
    selected:
      "uma palavra aqui\n\n| ⟦Coluna 1⟧ | Coluna 2 |\n| --- | --- |\n| dado | dado |",
  },
  // Changed: the selected lines go inside it.
  alert: {
    empty: ":::info\n⟦Texto do alerta⟧\n:::",
    selected: ":::info\numa ⟦palavra⟧ aqui\n:::",
  },
  details: {
    empty:
      "<details>\n<summary>⟦Título da seção⟧</summary>\n\ntexto\n\n</details>",
    selected:
      "uma palavra aqui\n\n<details>\n<summary>⟦Título da seção⟧</summary>\n\ntexto\n\n</details>",
  },
  center: {
    empty: "<center>\n\n⟦texto⟧\n\n</center>",
    selected: "<center>\n\numa ⟦palavra⟧ aqui\n\n</center>",
  },
  desktop: {
    empty: "<desktop>\n\n⟦texto⟧\n\n</desktop>",
    selected: "<desktop>\n\numa ⟦palavra⟧ aqui\n\n</desktop>",
  },
  mobile: {
    empty: "<mobile>\n\n⟦texto⟧\n\n</mobile>",
    selected: "<mobile>\n\numa ⟦palavra⟧ aqui\n\n</mobile>",
  },
  lang: {
    empty:
      "<pt>\n\n⟦Texto em português⟧\n\n</pt>\n\n<en>\n\nEnglish text\n\n</en>\n\n<es>\n\nTexto en español\n\n</es>",
    selected:
      "uma palavra aqui\n\n<pt>\n\n⟦Texto em português⟧\n\n</pt>\n\n<en>\n\nEnglish text\n\n</en>\n\n<es>\n\nTexto en español\n\n</es>",
  },
  theme: {
    empty:
      "<dark>\n\n⟦Aparece no tema escuro⟧\n\n</dark>\n\n<light>\n\nAparece no tema claro\n\n</light>",
    selected:
      "uma palavra aqui\n\n<dark>\n\n⟦Aparece no tema escuro⟧\n\n</dark>\n\n<light>\n\nAparece no tema claro\n\n</light>",
  },
  // Changed: the games from the catalogue search, not a literal `slug`.
  game: {
    empty: "!game(e2e-game-1)‸",
    selected: "uma !game(e2e-game-1)‸ aqui",
  },
  gamemini: {
    empty: "!game:mini(e2e-game-1)‸",
    selected: "uma !game:mini(e2e-game-1)‸ aqui",
  },
  gamegrid: {
    empty: "!game:grid(e2e-game-1, e2e-game-2+)‸",
    selected: "uma !game:grid(e2e-game-1, e2e-game-2+)‸ aqui",
  },
  gamegridauto: {
    empty: "!game:grid-auto(e2e-game-1, e2e-game-2+)‸",
    selected: "uma !game:grid-auto(e2e-game-1, e2e-game-2+)‸ aqui",
  },
};

const DIALECTS_WITH_A_BAR: DialectName[] = ["review", "showcase"];

const edit = (
  dialect: DialectName,
  source: string,
  tool: RichTool,
  lang: UiLang = "pt-BR",
) => {
  const state = at(dialect, source);
  return after(
    state,
    toolEdit(state, tool, { lang, dialect, values: VALUES[tool] }),
  );
};

test("every tool of the review's and the showcase's bar writes its Markdown, with nothing selected and over a selection", () => {
  for (const dialect of DIALECTS_WITH_A_BAR) {
    const tools = toolsOf(toolbarFor(dialect));
    assert.ok(tools.length >= (dialect === "review" ? 12 : 29), dialect);
    for (const tool of tools) {
      const expected =
        (dialect === "review" && EXPECTED[tool].review) || EXPECTED[tool];
      assert.equal(
        edit(dialect, "", tool),
        expected.empty,
        `${dialect} ${tool}`,
      );
      assert.equal(
        edit(dialect, WORDS, tool),
        expected.selected,
        `${dialect} ${tool} over a selection`,
      );
    }
  }
});

test("the words to type over are in the reader's language", () => {
  const words = (tool: RichTool, lang: UiLang) =>
    toolSource(tool, lang, {}, "showcase")?.text;
  assert.equal(words("codeblock", "en"), "```\ncode here\n```");
  assert.equal(words("codeblock", "es"), "```\ncódigo aquí\n```");
  assert.equal(
    words("table", "en"),
    "| Column 1 | Column 2 |\n| --- | --- |\n| data | data |",
  );
  assert.equal(
    words("table", "es"),
    "| Columna 1 | Columna 2 |\n| --- | --- |\n| dato | dato |",
  );
  assert.equal(words("alert", "es"), ":::info\nTexto del aviso\n:::");
  assert.equal(
    words("details", "en"),
    "<details>\n<summary>Section title</summary>\n\ntext\n\n</details>",
  );
  assert.equal(words("center", "en"), "<center>\n\ntext\n\n</center>");
  assert.equal(
    words("theme", "es"),
    "<dark>\n\nAparece en el tema oscuro\n\n</dark>\n\n<light>\n\nAparece en el tema claro\n\n</light>",
  );
  // Each language's block holds its own words; the reader's are selected.
  assert.equal(
    edit("showcase", "", "lang", "en"),
    "<pt>\n\nTexto em português\n\n</pt>\n\n<en>\n\n⟦English text⟧\n\n</en>\n\n<es>\n\nTexto en español\n\n</es>",
  );
  assert.equal(
    edit("showcase", "", "codeblock", "en"),
    "```\n⟦code here⟧\n```",
  );
});

test("a form's values are written so the page reads them back", () => {
  const source = (
    tool: RichTool,
    values: ToolValues,
    dialect: DialectName = "showcase",
  ) => toolSource(tool, "pt-BR", values, dialect)?.text;
  // Nothing to write without an address or a game.
  for (const tool of [
    "link",
    "image",
    "imagesize",
    "spoilerimage",
    "youtube",
  ] as const)
    assert.equal(source(tool, {}), undefined, tool);
  assert.equal(source("game", { games: [] }), undefined);
  // A parenthesis or a space would end the address early.
  assert.equal(
    source("link", {
      url: "pt.wikipedia.org/wiki/Zelda_(série)",
      text: "Zelda",
    }),
    "[Zelda](<https://pt.wikipedia.org/wiki/Zelda_(série)>)",
  );
  assert.equal(
    source("image", { url: "https://example.com/a b.png", text: "a" }),
    "![a](https://example.com/a%20b.png)",
  );
  // An address alone that is not a web one is linked by its brackets.
  assert.equal(
    source("link", { url: "mailto:ana@example.com" }),
    "<mailto:ana@example.com>",
  );
  // The HTML tags hold their values quoted, and no width the form left out.
  assert.equal(
    source("imagesize", { url: `${COVER}?a=1&b=2`, text: 'a "b"' }),
    `<img src="${COVER}?a=1&amp;b=2" alt="a &quot;b&quot;" />`,
  );
  assert.equal(
    source("spoilerimage", { url: COVER, width: "400" }, "review"),
    `<spoilerimg src="${COVER}" />`,
  );
  // A link's words from the selection leave the spaces at its edges.
  const state = at("showcase", "ver⟦ o site ⟧já");
  assert.equal(
    after(
      state,
      toolEdit(state, "link", {
        lang: "pt-BR",
        dialect: "showcase",
        values: { url: "https://example.com" },
      }),
    ),
    "ver [o site](https://example.com)‸ já",
  );
  // An address alone touching a word goes in angle brackets: bare, the
  // page would not link it, or would take the word into it.
  const linked = (source: string) => {
    const state = at("showcase", source);
    return after(
      state,
      toolEdit(state, "link", {
        lang: "pt-BR",
        dialect: "showcase",
        values: { url: "example.com" },
      }),
    );
  };
  assert.equal(linked("ver‸"), "ver<https://example.com>‸");
  assert.equal(linked("ver ‸já"), "ver <https://example.com>‸já");
  assert.equal(linked("ver ‸"), "ver https://example.com‸");
  assert.equal(linked("ver\n‸\njá"), "ver\nhttps://example.com‸\njá");
});

const lines = (
  format: LineFormat,
  source: string,
  dialect: DialectName = "showcase",
) => {
  const state = at(dialect, source);
  return after(state, toggleLines(state, format));
};

test("a list or a quote goes on every line selected with words, and comes off when they all have it", () => {
  assert.equal(
    lines("bullet", "⟦um\n\ndois\n```\ncódigo\n```⟧"),
    "- ⟦um\n\n- dois\n```\ncódigo\n```⟧",
  );
  assert.equal(lines("bullet", "- ⟦um\n- dois⟧"), "⟦um\ndois⟧");
  assert.equal(
    lines("ordered", "⟦um\ndois\ntrês⟧"),
    "1. ⟦um\n2. dois\n3. três⟧",
  );
  assert.equal(lines("ordered", "1. ⟦um\n2. dois⟧"), "⟦um\ndois⟧");
  assert.equal(lines("task", "⟦um\ndois⟧"), "- [ ] ⟦um\n- [ ] dois⟧");
  assert.equal(lines("quote", "⟦um\ndois⟧"), "> ⟦um\n> dois⟧");
  assert.equal(lines("quote", "> ⟦um\n> dois⟧"), "⟦um\ndois⟧");
  // A line already of the kind keeps its marker while the others gain one
  // (a line right under an item, with no blank line, is that item's).
  assert.equal(lines("bullet", "* ⟦um\n\ndois⟧"), "* ⟦um\n\n- dois⟧");
  assert.equal(lines("bullet", "* ⟦um\ndois⟧"), "⟦um\ndois⟧");
  // On a blank line, the marker to type after.
  assert.equal(lines("bullet", "um\n‸"), "um\n- ‸");
  assert.equal(lines("ordered", "‸"), "1. ‸");
  // The caret stays in its words.
  assert.equal(lines("bullet", "um do‸is"), "- um do‸is");
  assert.equal(lines("bullet", "- um do‸is"), "um do‸is");
  // Code is left alone, and code alone is nothing to do.
  const state = at("showcase", "```\ncó‸digo\n```");
  assert.equal(toggleLines(state, "bullet"), null);
  assert.equal(toggleLines(at("showcase", "um\n⟦\n⟧dois"), "quote"), null);
});

test("a list of another kind changes its marker and keeps its spacing", () => {
  assert.equal(lines("ordered", "- ⟦um\n- dois⟧"), "1. ⟦um\n2. dois⟧");
  assert.equal(lines("bullet", "1. ⟦um\n2) dois⟧"), "- ⟦um\n- dois⟧");
  assert.equal(lines("ordered", "-   um‸"), "1.   um‸");
  assert.equal(lines("task", "* um‸"), "* [ ] um‸");
  assert.equal(lines("task", "1. um‸"), "- [ ] um‸");
  assert.equal(lines("bullet", "* [ ] um‸"), "* um‸");
  assert.equal(lines("task", "- [x] feito‸"), "feito‸");
  // A box with nothing after it yet (GFM reads it as a bullet's words) is
  // a checklist item being written: pressed again, it comes off.
  assert.equal(lines("task", "- [ ] ‸"), "‸");
  assert.equal(lines("bullet", "- [ ] ‸"), "- ‸");
  assert.equal(lines("ordered", "- [x]‸"), "1. ‸");
  // A numbered list is numbered from 1 on each level of indent.
  assert.equal(
    lines("ordered", "⟦- a\n  - b\n  - c\n- d⟧"),
    "⟦1. a\n  1. b\n  2. c\n2. d⟧",
  );
  // A line of an item after its first goes with its item.
  assert.equal(
    lines("bullet", "⟦- um\n  mais\n\noutro⟧"),
    "⟦- um\n  mais\n\n- outro⟧",
  );
  assert.equal(lines("bullet", "⟦- um\n  mais⟧"), "⟦um\n  mais⟧");
});

test("a quote taken away goes from the whole paragraph, a lazy line included", () => {
  assert.equal(lines("quote", "> um\n> do‸is\n> três"), "um\ndo‸is\ntrês");
  assert.equal(lines("quote", "> u‸m\ndois"), "u‸m\ndois");
  // Another paragraph of the quote keeps it.
  assert.equal(lines("quote", "> u‸m\n>\n> dois"), "u‸m\n>\n> dois");
  // In the review, as in the showcase.
  assert.equal(lines("quote", "> um\n> do‸is", "review"), "um\ndo‸is");
});

const heading = (level: number, source: string) => {
  const state = at("showcase", source);
  return after(state, setHeading(state, level));
};

test("the heading menu writes, changes and takes away the level of the caret's line", () => {
  assert.equal(heading(2, "Título‸"), "## Título‸");
  assert.equal(heading(3, "## Tí‸tulo"), "### Tí‸tulo");
  assert.equal(heading(2, "## Título‸"), "Título‸");
  assert.equal(heading(0, "## Título ##‸"), "Título‸");
  assert.equal(heading(3, "‸"), "### ‸");
  assert.equal(heading(1, "> citação‸"), "> # citação‸");
  assert.equal(heading(2, "- item‸"), "- ## item‸");
  // The first line of a selection only.
  assert.equal(heading(1, "⟦um\ndois⟧"), "# ⟦um\ndois⟧");
  // An underlined heading takes the `#`, its lines joined, or loses its line.
  assert.equal(heading(3, "Títu‸lo\n==="), "### Títu‸lo");
  assert.equal(heading(2, "Um\nTítu‸lo\n==="), "## Um Títu‸lo");
  assert.equal(heading(2, "Título\n---‸"), "Título‸");
  assert.equal(heading(1, "Título‸\n===\n\ndepois"), "Título‸\n\ndepois");
  // Nothing in code, or when a paragraph is asked for one.
  assert.equal(setHeading(at("showcase", "```\nx‸\n```"), 2), null);
  assert.equal(setHeading(at("showcase", "texto‸"), 0), null);
});

test("the heading level and the pressed tools are read from a reading", () => {
  const text = [
    "# um",
    "",
    "dois",
    "---",
    "",
    "> ### três",
    "",
    "**negrito** e `código` e ||segredo|| e ~~não~~ e *isso*",
    "- item",
    "  mais",
    "1. primeiro",
    "- [ ] tarefa",
    "> citação",
    "```",
    "bloco",
    "```",
  ].join("\n");
  const reading = readSource(text, "showcase");
  const offset = (words: string, past = 1) => text.indexOf(words) + past;
  assert.equal(headingLevelAt(reading, offset("# um")), 1);
  assert.equal(headingLevelAt(reading, offset("dois")), 2);
  assert.equal(headingLevelAt(reading, offset("---")), 2);
  assert.equal(headingLevelAt(reading, offset("três")), 3);
  assert.equal(headingLevelAt(reading, offset("negrito")), 0);
  assert.deepEqual(activeTools(reading, offset("negrito")), { bold: true });
  assert.deepEqual(activeTools(reading, offset("código")), { code: true });
  assert.deepEqual(activeTools(reading, offset("segredo")), { spoiler: true });
  assert.deepEqual(activeTools(reading, offset("não")), {
    strikethrough: true,
  });
  assert.deepEqual(activeTools(reading, offset("isso")), { italic: true });
  // A caret on the run's end is still in it; before its marker it is not.
  assert.deepEqual(activeTools(reading, offset("negrito", 7)), { bold: true });
  assert.deepEqual(activeTools(reading, offset("**negrito", 0)), {});
  // A selection inside the run's words, and one past them.
  assert.deepEqual(
    activeTools(reading, offset("negrito"), offset("negrito", 5)),
    { bold: true },
  );
  assert.deepEqual(activeTools(reading, offset("negrito"), offset(" e `")), {});
  assert.deepEqual(activeTools(reading, offset("item")), { ul: true });
  assert.deepEqual(activeTools(reading, offset("mais")), { ul: true });
  assert.deepEqual(activeTools(reading, offset("primeiro")), { ol: true });
  assert.deepEqual(activeTools(reading, offset("tarefa")), { checklist: true });
  assert.deepEqual(activeTools(reading, offset("citação")), { quote: true });
  assert.deepEqual(activeTools(reading, offset("bloco")), { codeblock: true });
  assert.deepEqual(activeTools(reading, offset("dois")), {});
  // A checklist box with nothing typed after it yet.
  assert.deepEqual(activeTools(readSource("- [ ] ", "showcase"), 6), {
    checklist: true,
  });
});

const fence = (source: string, placeholder = "") => {
  const state = at("showcase", source);
  return after(state, toggleCodeFence(state, placeholder));
};

test("a code block fences the lines, and loses both fences from inside", () => {
  assert.equal(fence("um\nd⟦oi⟧s\ntrês"), "um\n```\nd⟦oi⟧s\n```\ntrês");
  assert.equal(fence("⟦um\ndois⟧"), "```\n⟦um\ndois⟧\n```");
  // One backtick more than the longest run inside, so none closes it.
  assert.equal(fence("use ``` aqui‸"), "````\nuse ``` aqui‸\n````");
  // Inside a quote, the fences are the quote's too.
  assert.equal(fence("> u‸m\n> dois"), "> ```\n> u‸m\n> ```\n> dois");
  assert.equal(fence("```js\ncódigo‸\n```"), "código‸");
  assert.equal(fence("a\n~~~\nx‸\n~~~\nb"), "a\nx‸\nb");
  assert.equal(fence("```\ncódigo‸"), "código‸");
  assert.equal(fence("a\n```\n‸```\nb"), "a\n‸b");
  // A list item's marker before the fence stays, the code its first line.
  assert.equal(fence("- ```\n  có‸digo\n  ```"), "- có‸digo");
  assert.equal(fence("1. ```js\n   x‸\n   ```\n2. b"), "1. x‸\n2. b");
  assert.equal(fence("- ```\n  ‸```"), "- ‸");
  assert.equal(fence("> - ```\n>   x‸\n>   ```"), "> - x‸");
  // A quote's `>` is on every line, and goes with the fence's.
  assert.equal(fence("> ```\n> x‸\n> ```"), "> x‸");
  // On a blank line, a new block: its words to type over, or none.
  assert.equal(
    fence("um\n\n‸", "código aqui"),
    "um\n\n```\n⟦código aqui⟧\n```",
  );
  assert.equal(fence("‸"), "```\n‸\n```");
  // An indented block has no fences to take away.
  assert.equal(toggleCodeFence(at("showcase", "    códi‸go")), null);
});

const block = (source: string, text = "---", select?: [number, number]) => {
  const state = at("showcase", source);
  return after(state, insertBlock(state, text, select));
};

test("a block goes on a blank line, or after the caret's line, apart from its neighbours", () => {
  assert.equal(block("um‸ dois\ntrês"), "um dois\n\n---‸\n\ntrês");
  assert.equal(block("um\n‸\ntrês"), "um\n\n---‸\n\ntrês");
  assert.equal(block("um\n\n‸\n\ntrês"), "um\n\n---‸\n\ntrês");
  assert.equal(block("um\n\n   ‸"), "um\n\n---‸");
  assert.equal(block("⟦um\ndois⟧\ntrês"), "um\ndois\n\n---‸\n\ntrês");
  // Never inside code: after the block the caret is in.
  assert.equal(block("```\nx‸\n```\ndepois"), "```\nx\n```\n\n---‸\n\ndepois");
  assert.equal(block("‸", "a b c", [2, 3]), "a ⟦b⟧ c");
});

test("a wrapper goes around the lines selected, or comes as a block with words to type over", () => {
  const wrap = (source: string, open: string, close: string) => {
    const state = at("showcase", source);
    return after(state, wrapLines(state, open, close, "texto"));
  };
  assert.equal(
    wrap("antes\n⟦um\ndois⟧\ndepois", ":::info", ":::"),
    "antes\n\n:::info\n⟦um\ndois⟧\n:::\n\ndepois",
  );
  assert.equal(
    wrap("antes\n\n⟦um⟧\n\ndepois", "<center>\n", "\n</center>"),
    "antes\n\n<center>\n\n⟦um⟧\n\n</center>\n\ndepois",
  );
  assert.equal(
    wrap("um‸", "<center>\n", "\n</center>"),
    "um\n\n<center>\n\n⟦texto⟧\n\n</center>",
  );
});

test("an inline write replaces the selection; the mention's `@` keeps it", () => {
  const write = (source: string, text: string, select?: [number, number]) => {
    const state = at("showcase", source);
    return after(state, writeInline(state, text, select));
  };
  assert.equal(write("a ⟦b⟧ c", "!game(x)"), "a !game(x)‸ c");
  assert.equal(write("a ‸ c", "!game(x)", [6, 7]), "a !game(⟦x⟧) c");
  const mention = (source: string) => {
    const state = at("review", source);
    return after(state, typeMention(state));
  };
  assert.equal(mention("‸"), "@‸");
  assert.equal(mention("oi‸"), "oi @‸");
  assert.equal(mention("oi ‸"), "oi @‸");
  assert.equal(mention("oi.‸"), "oi. @‸");
  assert.equal(mention("oi ⟦ana⟧"), "oi @ana‸");
});

const indent = (direction: 1 | -1, source: string) => {
  const state = at("showcase", source);
  return after(state, indentLines(state, direction));
};

test("Ctrl+] and Ctrl+[ indent the lines, a list item under the one above it", () => {
  assert.equal(indent(1, "um‸"), "  um‸");
  assert.equal(indent(-1, "    um‸"), "  um‸");
  assert.equal(indent(-1, "\tum‸"), "um‸");
  // Blank lines are left as they are.
  assert.equal(indent(1, "⟦um\n\ndois⟧"), "  ⟦um\n\n  dois⟧");
  // Under a bullet by two, under a numbered item by its marker's width.
  assert.equal(indent(1, "- a\n- b‸"), "- a\n  - b‸");
  assert.equal(indent(1, "1. a\n2. b‸"), "1. a\n   2. b‸");
  assert.equal(indent(1, "10. a\n11. b‸"), "10. a\n    11. b‸");
  // Taken back to the parent's indent. (A `2.` under an item is that
  // item's words, not a list: only a list starting at 1 can begin there.)
  assert.equal(indent(-1, "1. a\n   - b‸"), "1. a\n- b‸");
  assert.equal(indent(-1, "- a\n  - b\n    - c‸"), "- a\n  - b\n  - c‸");
  // Every line by the first line's step, so they stay under one another.
  assert.equal(indent(1, "1. a\n⟦2. b\n   - c⟧"), "1. a\n   ⟦2. b\n      - c⟧");
  // Inside a quote, after its `>`.
  assert.equal(indent(1, "> - a\n> - b‸"), "> - a\n>   - b‸");
  // Nothing to take back.
  assert.equal(indentLines(at("showcase", "um‸"), -1), null);
  assert.equal(indentLines(at("showcase", "‸"), 1), null);
});

const SITE = "ver [o site](https://a.com) já";

test("the link the caret is on is found as the page reads it, for the form to edit", () => {
  const link = (source: string, dialect: DialectName = "showcase") =>
    linkAt(at(dialect, source));
  // In its words or its address, in both dialects; a selection within it,
  // the whole of it included.
  assert.equal(link("ver [o si‸te](https://a.com) já")?.url, "https://a.com");
  assert.equal(link("ver [o site](https://a.c‸om) já")?.url, "https://a.com");
  assert.equal(
    link("ver [o si‸te](https://a.com) já", "review")?.url,
    "https://a.com",
  );
  assert.equal(link("ver ⟦[o site](https://a.com)⟧ já")?.url, "https://a.com");
  const found = link("ver [o si‸te](https://a.com) já");
  assert.deepEqual(
    found && [found.from, found.to, found.wordsFrom, found.wordsTo],
    [4, 27, 5, 11],
  );
  // At its edges typing goes on beside it, so it is not being edited.
  assert.equal(link("ver ‸[o site](https://a.com) já"), null);
  assert.equal(link("ver [o site](https://a.com)‸ já"), null);
  assert.equal(link("⟦ver [o site](https://a.com)⟧ já"), null);
  // The address of a title's link, without its title.
  assert.equal(link('[si‸te](https://a.com "o título")')?.url, "https://a.com");
  assert.equal(link("[si‸te](<https://a.com/x y>)")?.url, "https://a.com/x y");
  // An address alone: no words, and an e-mail one with its `mailto:`.
  const bare = link("veja https://a.c‸om hoje");
  assert.equal(bare?.url, "https://a.com");
  assert.equal(bare?.wordsFrom, null);
  assert.equal(link("<https://a.c‸om>")?.url, "https://a.com");
  assert.equal(link("<ana@exam‸ple.com>")?.url, "mailto:ana@example.com");
  // Not a link: a reference link is edited by hand, code is code.
  assert.equal(link("[si‸te][ref]\n\n[ref]: https://a.com"), null);
  assert.equal(link("`[si‸te](https://a.com)`"), null);
});

test("the link form's Save replaces the address, written as the page reads it", () => {
  const relink = (source: string, url: string) => {
    const state = at("showcase", source);
    return after(state, replaceLink(state, url));
  };
  assert.equal(
    relink("ver [o si‸te](https://a.com) já", "b.com"),
    "ver [o si‸te](https://b.com) já",
  );
  // A caret in the address goes after the new one.
  assert.equal(
    relink("[site](https://a.c‸om)", "https://b.com"),
    "[site](https://b.com‸)",
  );
  assert.equal(
    relink('[si‸te](https://a.com "o título")', "b.com"),
    '[si‸te](https://b.com "o título")',
  );
  // Angle brackets where a parenthesis would end it, and not otherwise.
  assert.equal(
    relink("[si‸te](https://a.com)", "pt.wikipedia.org/wiki/Zelda_(série)"),
    "[si‸te](<https://pt.wikipedia.org/wiki/Zelda_(série)>)",
  );
  assert.equal(
    relink("[si‸te](<https://a.com/(x)>)", "b.com"),
    "[si‸te](https://b.com)",
  );
  // An autolink keeps its brackets; a bare address stays bare where the
  // page links it so, and takes brackets where it would not.
  assert.equal(relink("<https://a.c‸om>", "b.com"), "<https://b.com‸>");
  assert.equal(
    relink("veja https://a.c‸om hoje", "b.com"),
    "veja https://b.com‸ hoje",
  );
  assert.equal(
    relink("veja https://a.c‸om hoje", "mailto:ana@example.com"),
    "veja <mailto:ana@example.com>‸ hoje",
  );
  // The same address (as the form would complete it), or no link: nothing.
  for (const url of ["https://a.com", "a.com", ""])
    assert.equal(
      replaceLink(at("showcase", "[si‸te](https://a.com)"), url),
      null,
      url,
    );
  assert.equal(
    replaceLink(at("showcase", "<ana@exam‸ple.com>"), "mailto:ana@example.com"),
    null,
  );
  assert.equal(replaceLink(at("showcase", "texto‸"), "b.com"), null);
});

test("the link form's Remove keeps a link's words, and is not offered on an address alone", () => {
  const remove = (source: string, dialect: DialectName = "showcase") => {
    const state = at(dialect, source);
    return after(state, unlink(state));
  };
  assert.equal(remove("ver [o si‸te](https://a.com) já"), "ver o si‸te já");
  assert.equal(remove("ver [o site](https://a.c‸om) já"), "ver o site‸ já");
  assert.equal(remove("ver ⟦[o site](https://a.com)⟧ já"), "ver ⟦o site⟧ já");
  assert.equal(remove("[**o** si‸te](https://a.com)", "review"), "**o** si‸te");
  // Written bare, an address alone would still be a link on the page.
  assert.equal(unlink(at("showcase", "<https://a.c‸om>")), null);
  assert.equal(unlink(at("showcase", "veja https://a.c‸om")), null);
  assert.equal(unlink(at("showcase", "texto‸")), null);
});

test("the link button is pressed on a link, as the form would edit it", () => {
  const reading = readSource(SITE, "showcase");
  const offset = (words: string, past = 0) => SITE.indexOf(words) + past;
  assert.deepEqual(activeTools(reading, offset("site")), { link: true });
  assert.deepEqual(activeTools(reading, offset("a.com")), { link: true });
  assert.deepEqual(activeTools(reading, offset("["), offset(") já", 1)), {
    link: true,
  });
  assert.deepEqual(activeTools(reading, offset("[")), {});
  assert.deepEqual(activeTools(reading, offset(") já", 1)), {});
  assert.deepEqual(activeTools(reading, offset("ver"), offset("site")), {});
});

test("the game shortcode the caret is on opens the picker with its games, and is written again", () => {
  const game = (source: string, dialect: DialectName = "showcase") =>
    gameAt(at(dialect, source));
  const grid = game("uma !game:grid(e2e-game-1, e2e-g‸ame-2+) aqui");
  assert.equal(grid?.kind, "grid");
  assert.deepEqual(grid?.games, [
    { slug: "e2e-game-1", favorite: false },
    { slug: "e2e-game-2", favorite: true },
  ]);
  assert.equal(game("!game:mi‸ni(e2e-game-1)")?.kind, "mini");
  assert.equal(game("⟦!game(e2e-game-1)⟧")?.kind, "card");
  // At its edges, in code, and outside a showcase there is none.
  assert.equal(game("‸!game(e2e-game-1)"), null);
  assert.equal(game("!game(e2e-game-1)‸"), null);
  assert.equal(game("`!game(e2e-g‸ame-1)`"), null);
  assert.equal(game("!game(e2e-g‸ame-1)", "review"), null);

  const replace = (
    source: string,
    kind: "card" | "mini" | "grid" | "grid-auto",
    slugs: string[],
  ) => {
    const state = at("showcase", source);
    return after(
      state,
      replaceGame(
        state,
        kind,
        slugs.map((slug) => ({
          slug: slug.replace(/\+$/, ""),
          favorite: slug.endsWith("+"),
        })),
      ),
    );
  };
  assert.equal(
    replace("uma !game(e2e-g‸ame-1) aqui", "card", ["e2e-game-2"]),
    "uma !game(e2e-game-2)‸ aqui",
  );
  assert.equal(
    replace("!game:grid(e2e-game-1, e2e-g‸ame-2+)", "grid", [
      "e2e-game-2+",
      "e2e-game-3",
    ]),
    "!game:grid(e2e-game-2+, e2e-game-3)‸",
  );
  // Written as another kind, the shortcode becomes it.
  assert.equal(
    replace("!game:grid(e2e-game-1, e2e-g‸ame-2+)", "card", ["e2e-game-1"]),
    "!game(e2e-game-1)‸",
  );
  // The same games, none, or no shortcode: nothing.
  const same = at("showcase", "!game(e2e-g‸ame-1)");
  assert.equal(
    replaceGame(same, "card", [{ slug: "e2e-game-1", favorite: false }]),
    null,
  );
  assert.equal(replaceGame(same, "card", []), null);
  assert.equal(
    replaceGame(at("showcase", "texto‸"), "card", [
      { slug: "e2e-game-1", favorite: false },
    ]),
    null,
  );
});

test("a game tool over a shortcode writes its own kind, but a card's never takes a grid's games away", () => {
  // The tool's kind: a grid over a card, a mini card over a card, a
  // carousel over a grid, and the picker takes several games for a grid.
  assert.equal(gameEditKind("grid", "card"), "grid");
  assert.equal(gameEditKind("mini", "card"), "mini");
  assert.equal(gameEditKind("grid-auto", "grid"), "grid-auto");
  assert.equal(gameEditKind("card", "mini"), "card");
  // A card's picker takes one game and shows none: over a grid it edits the
  // grid, with its games and its crown, rather than drop them at one tap.
  assert.equal(gameEditKind("card", "grid"), "grid");
  assert.equal(gameEditKind("mini", "grid-auto"), "grid-auto");
  assert.equal(takesSeveralGames("grid"), true);
  assert.equal(takesSeveralGames("grid-auto"), true);
  assert.equal(takesSeveralGames("card"), false);
  assert.equal(takesSeveralGames("mini"), false);
});

test("the bar reads what is pressed from the drawn reading, and edits through the commands", async () => {
  const source = await readFile(
    "src/components/shared/rich-text/full-editor-toolbar.tsx",
    "utf8",
  );
  // A fresh reading on every change would parse a long text on every key.
  assert.doesNotMatch(source, /sourceReadingOf/);
  assert.match(source, /drawnReading\(current\.state\)/);
  // No WYSIWYG command or node is left in it.
  assert.doesNotMatch(
    source,
    /insertBlocks|insertContent|toggleHeading|isActive\(|extensions\/game-embed|GameEmbedKind/,
  );
  for (const command of [
    "toolEdit(",
    "setHeading(",
    "replaceLink(",
    "unlink",
    "replaceGame(",
    "linkAt(",
    "gameAt(",
    "gameEditKind(",
    "takesSeveralGames(",
  ])
    assert.ok(source.includes(command), command);
});

/** A key pressed in a running editor, as ProseMirror hands it to keymaps. */
function press(
  editor: Editor,
  key: string,
  keyCode: number,
  shift = false,
): boolean {
  const mac = /Mac|iP(hone|[oa]d)/.test(globalThis.navigator?.platform ?? "");
  const event = {
    key,
    keyCode,
    shiftKey: shift,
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

function keyed(dialect: DialectName, source: string, onLink = () => {}) {
  const { text, from, to } = marked(source);
  // No document in Node: the editor runs headless, on its state alone,
  // which a headless editor makes without the plugins a mounted one has.
  const editor = new Editor({
    element: null,
    extensions: [
      ...sourceDocument(true),
      SourceFormatting.configure({ dialect }),
      SourceToolShortcuts.configure({ dialect, onLink }),
    ],
    content: sourceJSON(text),
  });
  editor.view.updateState(
    editor.state.reconfigure({ plugins: editor.extensionManager.plugins }),
  );
  editor.commands.setTextSelection({
    from: positionOf(editor.state.doc, from),
    to: positionOf(editor.state.doc, to),
  });
  return editor;
}

test("the long editor's own shortcuts, each where the dialect's bar offers the tool", () => {
  let asked = 0;
  for (const dialect of DIALECTS_WITH_A_BAR) {
    const editor = keyed(dialect, "um‸", () => (asked += 1));
    try {
      assert.equal(press(editor, "k", 75), true, `${dialect} Ctrl+K`);
      assert.equal(shown(editor.state), "um‸", "the form is asked for");
      assert.equal(press(editor, "L", 76, true), true);
      assert.equal(shown(editor.state), "- um‸");
      assert.equal(press(editor, "O", 79, true), true);
      assert.equal(shown(editor.state), "1. um‸");
      assert.equal(press(editor, "]", 221), true);
      assert.equal(shown(editor.state), "  1. um‸");
      assert.equal(press(editor, "[", 219), true);
      assert.equal(shown(editor.state), "1. um‸");
      // The review's bar has no code block, so its key stays the browser's.
      assert.equal(press(editor, "C", 67, true), dialect === "showcase");
      assert.equal(
        shown(editor.state),
        dialect === "showcase" ? "```\n1. um‸\n```" : "1. um‸",
      );
    } finally {
      editor.destroy();
    }
  }
  assert.equal(asked, 2);
});

test("the commands' module holds no long dash and no Portuguese-only words to type over", async () => {
  for (const file of [
    "src/components/shared/rich-text/source-commands.ts",
    "src/components/shared/rich-text/extensions/source-tool-shortcuts.ts",
    "src/components/shared/rich-text/full-editor-toolbar.tsx",
  ]) {
    const source = await readFile(file, "utf8");
    assert.ok(!source.includes(LONG_DASH), file);
    // The Markdown editor's literal placeholders are gone.
    assert.doesNotMatch(source, /url-da-imagem|VIDEO_ID|descrição/, file);
  }
});
