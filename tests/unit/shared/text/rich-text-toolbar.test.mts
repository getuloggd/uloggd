import assert from "node:assert/strict";
import test from "node:test";
import {
  TOOL_SHORTCUTS,
  toolAvailable,
  toolbarFor,
  toolLabel,
  toolsOf,
  type RichTool,
} from "@/components/shared/rich-text/toolbar-tools";
import {
  DIALECT_NAMES,
  dialectHas,
  type RichMarkName,
  type RichNodeName,
} from "@/shared/text/markdown/dialects";

/** Written by its code, so this file holds none. */
const LONG_DASH = String.fromCharCode(0x2014);

/**
 * The full editor's bar (docs/architecture/rich-text.md, section 3): the
 * Markdown editor's groups, labels and "+" menu, each tool writing its
 * Markdown (`source-commands.ts`), and only what the dialect can hold.
 */

test("the review keeps the Markdown editor's bar, with no menu", () => {
  const bar = toolbarFor("review");
  assert.equal(bar.heading, true);
  assert.deepEqual(bar.groups, [
    ["bold", "italic", "strikethrough"],
    ["link", "quote", "code"],
    ["ul", "ol"],
    ["mention", "spoiler"],
    ["image", "spoilerimage"],
  ]);
  assert.equal(bar.insert, null);
});

test("the showcase keeps its bar and its five groups under +", () => {
  const bar = toolbarFor("showcase");
  assert.equal(bar.heading, true);
  assert.deepEqual(bar.groups, [
    ["bold", "italic", "strikethrough"],
    ["link", "image"],
    ["ul", "ol", "checklist"],
    ["quote", "code"],
  ]);
  assert.deepEqual(
    bar.insert?.map((group) => [group.titleEn, group.tools]),
    [
      ["Games", ["game", "gamemini", "gamegrid", "gamegridauto", "mention"]],
      [
        "Text",
        [
          "bold",
          "italic",
          "strikethrough",
          "link",
          "quote",
          "ul",
          "ol",
          "checklist",
        ],
      ],
      ["Media", ["image", "imagesize", "youtube", "spoilerimage", "spoiler"]],
      ["Blocks", ["code", "codeblock", "table", "alert", "details", "hr"]],
      ["uloggd", ["center", "lang", "theme", "desktop", "mobile"]],
    ],
  );
});

test("a tool is offered only where the dialect holds what it makes", () => {
  // What each tool writes, which the dialect must hold (its page reads it).
  const makes: Record<RichTool, RichNodeName | RichMarkName> = {
    bold: "bold",
    italic: "italic",
    strikethrough: "strike",
    link: "link",
    image: "image",
    imagesize: "image",
    youtube: "paragraph",
    code: "code",
    codeblock: "codeBlock",
    ul: "bulletList",
    ol: "orderedList",
    checklist: "taskList",
    quote: "blockquote",
    spoiler: "spoiler",
    spoilerimage: "spoilerImage",
    hr: "horizontalRule",
    alert: "callout",
    center: "region",
    desktop: "region",
    mobile: "region",
    mention: "mention",
    game: "gameEmbed",
    gamemini: "gameEmbed",
    gamegrid: "gameEmbed",
    gamegridauto: "gameEmbed",
    table: "sourceBlock",
    details: "details",
    lang: "region",
    theme: "region",
  };
  for (const dialect of DIALECT_NAMES)
    for (const tool of toolsOf(toolbarFor(dialect))) {
      assert.ok(dialectHas(dialect, makes[tool]), `${dialect}: ${tool}`);
      assert.ok(toolAvailable(dialect, tool), `${dialect}: ${tool}`);
    }
  // And a tool whose construct the dialect lacks is never offered.
  for (const dialect of DIALECT_NAMES)
    for (const tool of Object.keys(makes) as RichTool[])
      if (!dialectHas(dialect, makes[tool]))
        assert.equal(
          toolAvailable(dialect, tool),
          false,
          `${dialect}: ${tool}`,
        );
  // A comment's bar, were it to have one: no link, quote or picture.
  assert.deepEqual(toolbarFor("comment").groups, [
    ["bold", "italic", "strikethrough"],
    ["code"],
    ["ul", "ol"],
    ["mention", "spoiler"],
  ]);
  assert.equal(toolbarFor("comment").heading, false);
  // A size, a video and a table only where the page keeps them.
  for (const tool of ["imagesize", "youtube", "table"] as const) {
    assert.equal(toolAvailable("showcase", tool), true, tool);
    assert.equal(toolAvailable("review", tool), false, tool);
  }
});

test("every tool is named in three languages, without a long dash", () => {
  const tools = toolsOf(toolbarFor("showcase"));
  assert.equal(tools.length, 29);
  for (const tool of tools)
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const label = toolLabel(tool, lang);
      assert.ok(label.trim(), `${tool} in ${lang}`);
      assert.ok(!label.includes(LONG_DASH), `${tool} in ${lang}`);
    }
  assert.equal(toolLabel("bold", "pt-BR"), "Negrito (Ctrl+B)");
  assert.equal(toolLabel("spoiler", "en"), "Spoiler (||text||)");
});

test("the labels name the shortcuts the editor answers", () => {
  assert.deepEqual(TOOL_SHORTCUTS, {
    bold: "Mod-b",
    italic: "Mod-i",
    link: "Mod-k",
    code: "Mod-e",
    strikethrough: "Mod-Shift-x",
    ul: "Mod-Shift-l",
    ol: "Mod-Shift-o",
    codeblock: "Mod-Shift-c",
  });
  for (const [tool, key] of Object.entries(TOOL_SHORTCUTS)) {
    const label = toolLabel(tool as RichTool, "en");
    const written = key.replace("Mod", "Ctrl").replace(/-/g, "+").toUpperCase();
    if (/\(Ctrl/.test(label))
      assert.ok(label.toUpperCase().includes(written), `${tool}: ${label}`);
  }
});
