import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Editor, type AnyExtension, type Mark } from "@tiptap/core";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import type { SpoilerOptions } from "@/components/shared/rich-text/extensions/spoiler";
import { noticeText } from "@/components/shared/rich-text/notices";

/** Written by its code, so this file holds none. */
const LONG_DASH = String.fromCharCode(0x2014);

/**
 * The spoiler command refuses code it could never be saved in
 * (docs/architecture/rich-text.md, section 2), and the editor says why: a
 * refusal asks for the `spoiler` notice, a dry run (`editor.can()`) does not,
 * and a cover that saves asks for nothing.
 */

function editorWith(content: Record<string, unknown>[]) {
  let refused = 0;
  const extensions: AnyExtension[] = extensionsFor("review").map((extension) =>
    extension.name === "spoiler"
      ? (extension as Mark<SpoilerOptions>).configure({
          onRefuse: () => {
            refused += 1;
          },
        })
      : extension,
  );
  // No document in Node: the editor runs headless, on its state alone.
  const editor = new Editor({
    element: null,
    extensions,
    content: { type: "doc", content },
  });
  return { editor, refused: () => refused };
}

const code = (text: string) => ({
  type: "codeBlock",
  content: [{ type: "text", text }],
});
const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

test("covering code that could never save is refused, and the notice is asked for", () => {
  const { editor, refused } = editorWith([code("if (a || b) {}")]);
  try {
    const before = editor.getJSON();
    editor.commands.setTextSelection({ from: 1, to: 15 });
    assert.equal(editor.can().toggleSpoiler(), false);
    assert.equal(refused(), 0, "a dry run says nothing");
    assert.equal(editor.chain().toggleSpoiler().run(), false);
    assert.equal(refused(), 1);
    assert.equal(editor.commands.setSpoiler(), false);
    assert.equal(refused(), 2);
    assert.deepEqual(editor.getJSON(), before, "nothing changed");
  } finally {
    editor.destroy();
  }
});

test("a cover that saves goes on and off with no notice", () => {
  const { editor, refused } = editorWith([paragraph("a || b"), code("a\n\nb")]);
  try {
    editor.commands.setTextSelection({ from: 1, to: 7 });
    assert.equal(editor.can().toggleSpoiler(), true);
    assert.equal(editor.chain().toggleSpoiler().run(), true);
    assert.equal(editor.isActive("spoiler"), true);
    assert.equal(editor.chain().toggleSpoiler().run(), true);
    assert.equal(editor.isActive("spoiler"), false);
    // A blank line inside covered code saves (`~~~\n||a\n\nb||\n~~~`).
    editor.commands.setTextSelection({ from: 9, to: 13 });
    assert.equal(editor.state.doc.textBetween(9, 13), "a\n\nb");
    assert.equal(editor.chain().toggleSpoiler().run(), true);
    assert.equal(editor.isActive("spoiler"), true);
    assert.equal(refused(), 0);
  } finally {
    editor.destroy();
  }
});

test("both editors show the spoiler's refusal, in three languages", async () => {
  const hook = await readFile(
    "src/components/shared/rich-text/use-markdown-editor.ts",
    "utf8",
  );
  assert.match(
    hook,
    /extension\.name === "spoiler"[\s\S]{0,160}onRefuse: \(\) => show\("spoiler"\)/,
  );
  const texts = (["pt-BR", "en", "es"] as const).map((lang) =>
    noticeText("spoiler", lang),
  );
  assert.equal(new Set(texts).size, 3);
  for (const text of texts) {
    assert.ok(text.length > 0);
    assert.ok(!text.includes(LONG_DASH), text);
    assert.notEqual(text, noticeText("blocked", "en"));
  }
});
