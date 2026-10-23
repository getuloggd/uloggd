import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { selectionForOffset } from "@/components/shared/rich-text/caret";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import {
  htmlHasFormatting,
  pastedSlice,
} from "@/components/shared/rich-text/extensions/rich-paste";
import { gamesOf, slugsRawOf } from "@/components/shared/rich-text/game-slugs";
import {
  linkAddress,
  mediaProblem,
} from "@/components/shared/rich-text/media-form";
import { editedSource } from "@/components/shared/rich-text/source-edit";
import { parseMarkdown } from "@/shared/text/markdown/codec/markdown-codec";
import type { DialectName } from "@/shared/text/markdown/dialects";

/**
 * What comes into the editors besides typing (docs/architecture/rich-text.md,
 * sections 2 and 3): a paste read through the codec, the caret carried over
 * from the plain field, a source atom's edited text, and the answers of the
 * toolbar's forms.
 */

const schemas = new Map<DialectName, Schema>();
const schemaOf = (dialect: DialectName) => {
  if (!schemas.has(dialect))
    schemas.set(dialect, getSchema(extensionsFor(dialect)));
  return schemas.get(dialect)!;
};

const paste = (text: string, dialect: DialectName) => {
  const slice = pastedSlice(text, dialect, schemaOf(dialect));
  assert.ok(slice, text);
  return {
    open: [slice.openStart, slice.openEnd],
    blocks: slice.content.toJSON() as Array<{ type: string; text?: string }>,
  };
};

test("pasted text is read as the page reads the dialect", () => {
  const words = paste("hello **world**", "comment");
  // One paragraph is its words, put in the line the caret is in.
  assert.deepEqual(words.open, [0, 0]);
  assert.deepEqual(words.blocks, [
    { type: "text", text: "hello " },
    { type: "text", marks: [{ type: "bold" }], text: "world" },
  ]);
  // A list stays a list, a block of its own.
  const list = paste("- a\n- b", "comment");
  assert.deepEqual(list.open, [0, 0]);
  assert.equal(list.blocks[0].type, "bulletList");
  // Two paragraphs: the first and the last flow.
  assert.deepEqual(paste("a\n\nb", "comment").open, [1, 1]);
});

test("what the dialect does not read stays as it was written", () => {
  // A heading in a comment is text.
  assert.deepEqual(paste("# h", "comment").blocks, [
    { type: "text", text: "# h" },
  ]);
  // A table in a review is a source block holding its Markdown.
  const table = "| a | b |\n| - | - |\n| 1 | 2 |";
  const blocks = paste(table, "review").blocks as unknown as Array<{
    type: string;
    attrs: { source: string };
  }>;
  assert.equal(blocks[0].type, "sourceBlock");
  assert.equal(blocks[0].attrs.source, table);
});

test("a one-line field takes line breaks as spaces", () => {
  assert.deepEqual(paste("line one\nline two", "thought").blocks, [
    { type: "text", text: "line one line two" },
  ]);
  assert.deepEqual(paste("a \r\n\r\n  b", "thought").blocks, [
    { type: "text", text: "a b" },
  ]);
});

test("an empty paste is the editor's own", () => {
  assert.equal(pastedSlice("  \n ", "comment", schemaOf("comment")), null);
});

test("HTML with formatting goes through the schema; a bare wrapper is text", () => {
  assert.equal(
    htmlHasFormatting("<p>Tom &amp; <strong>Jerry</strong></p>"),
    true,
  );
  assert.equal(htmlHasFormatting('<a href="https://x">x</a>'), true);
  assert.equal(htmlHasFormatting("<ul><li>a</li></ul>"), true);
  // A code editor's coloured spans and a div per line.
  assert.equal(
    htmlHasFormatting(
      '<div style="color:#ccc"><div><span style="color:#569cd6">**bold**</span></div></div>',
    ),
    false,
  );
  // Tag names are whole words: <bdi>, <summary> and <span> are not <b>, <s>.
  assert.equal(htmlHasFormatting("<bdi>x</bdi><summary>y</summary>"), false);
});

test("the caret carried from the plain field lands after the same words", () => {
  const dialect = "comment";
  const schema = schemaOf(dialect);
  const value = "**ana** bonita\n\nsegunda";
  const doc = schema.nodeFromJSON(parseMarkdown(value, dialect));
  const before = (offset: number) =>
    doc.textBetween(0, selectionForOffset(doc, value, offset).from, "\n", " ");
  assert.equal(before(0), "");
  // The asterisks are not shown: after `**an` is after "an".
  assert.equal(before(4), "an");
  // After the closing asterisks, the bold word.
  assert.equal(before(7), "ana");
  assert.equal(before(10), "ana bo");
  assert.equal(before(18), "ana bonita\nse");
  assert.equal(before(value.length), "ana bonita\nsegunda");
});

test("an edited source becomes nodes when it fits, and stays source when not", () => {
  assert.deepEqual(editedSource("**bold** text", "showcase"), {
    kind: "replace",
    nodes: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
          { type: "text", text: " text" },
        ],
      },
    ],
  });
  assert.deepEqual(
    editedSource("| a | b |\n| - | - |\n| 1 | 2 |", "showcase"),
    { kind: "keep" },
  );
  assert.deepEqual(editedSource("<div>x</div>", "review"), { kind: "keep" });
  assert.deepEqual(editedSource(" \n ", "review"), { kind: "remove" });
});

test("a grid's games keep their order and their crowns", () => {
  const games = gamesOf("Hollow-Knight, celeste+ ,, hades");
  assert.deepEqual(games, [
    { slug: "hollow-knight", favorite: false },
    { slug: "celeste", favorite: true },
    { slug: "hades", favorite: false },
  ]);
  assert.equal(slugsRawOf(games), "hollow-knight, celeste+, hades");
  assert.deepEqual(gamesOf(""), []);
});

test("the forms take only what the page keeps", () => {
  const values = (url: string, width = "") => ({ url, text: "", width });
  assert.equal(linkAddress("uloggd.com"), "https://uloggd.com");
  assert.equal(linkAddress("mailto:a@b.co"), "mailto:a@b.co");
  assert.equal(mediaProblem("link", values("uloggd.com"), "en"), null);
  assert.ok(mediaProblem("link", values("javascript:alert(1)"), "en"));
  assert.ok(mediaProblem("link", values(""), "pt-BR"));
  assert.equal(mediaProblem("image", values("https://x.co/a.png"), "en"), null);
  assert.ok(mediaProblem("image", values("http://x.co/a.png"), "en"));
  assert.ok(mediaProblem("image", values("data:image/png;base64,AA"), "es"));
  assert.ok(mediaProblem("image", values("https://x.co/a.png", "40%"), "en"));
  assert.equal(
    mediaProblem("image", values("https://x.co/a.png", "400"), "en"),
    null,
  );
  assert.equal(
    mediaProblem(
      "youtube",
      values("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      "en",
    ),
    null,
  );
  assert.ok(mediaProblem("youtube", values("https://vimeo.com/1"), "en"));
});
