import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSchema } from "@tiptap/core";
import type { Node as PmNode, Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import {
  changedTextblocks,
  documentEmoji,
  emojiAttributes,
  twemojiDecorationsKey,
  twemojiDecorationsPlugin,
} from "@/components/shared/rich-text/extensions/twemoji-decorations";

/**
 * Twemoji in the editor (docs/architecture/rich-text.md, section 4): each
 * emoji stays text, drawn transparent over its image by an inline
 * decoration, and only the textblocks a change touched are read again.
 */

const schema: Schema = getSchema(extensionsFor("comment"));
const { paragraph, codeBlock } = schema.nodes;
const p = (text: string) =>
  paragraph.create(null, text ? schema.text(text) : null);
const doc = (...blocks: PmNode[]) => schema.nodes.doc.create(null, blocks);

const start = (document: PmNode) =>
  EditorState.create({
    schema,
    doc: document,
    plugins: [twemojiDecorationsPlugin()],
  });

/** What the plugin draws: each decoration's text and image name. */
function drawn(state: EditorState) {
  const set = twemojiDecorationsKey.getState(state);
  assert.ok(set);
  return set
    .find()
    .sort((a, b) => a.from - b.from)
    .map((decoration) => ({
      text: state.doc.textBetween(decoration.from, decoration.to),
      from: decoration.from,
      to: decoration.to,
    }));
}

/** What reading the whole document again would draw. */
const fresh = (state: EditorState) =>
  documentEmoji(state.doc).map(({ from, to }) => ({
    text: state.doc.textBetween(from, to),
    from,
    to,
  }));

const wave = "\u{1F44B}\u{1F3FD}";
const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

test("each emoji is one range over its characters, skin tones and joined families whole", () => {
  const state = start(doc(p(`oi ${wave} e ${family}!`), p("sem emoji")));
  assert.deepEqual(drawn(state), [
    { text: wave, from: 4, to: 8 },
    { text: family, from: 11, to: 19 },
  ]);
  const [first] = documentEmoji(state.doc);
  assert.equal(first.src.split("/").pop(), "1f44b-1f3fd.svg");
});

test("code keeps its emoji as text, a code block and inline code alike", () => {
  const code = schema.marks.code.create();
  const state = start(
    doc(
      codeBlock.create(null, schema.text("\u{1F600} no bloco")),
      paragraph.create(null, [
        schema.text("\u{1F600}", [code]),
        schema.text(" e \u{1F600}"),
      ]),
    ),
  );
  assert.deepEqual(
    drawn(state).map((range) => range.text),
    ["\u{1F600}"],
  );
  // After the code block's 13 and the inline code and spaces before it.
  assert.equal(drawn(state)[0].from, 19);
});

test("typing, deleting, splitting and joining keep the drawing what a fresh read draws", () => {
  let state = start(doc(p("primeiro \u{1F600}"), p(`segundo ${wave}`)));
  const run = (change: (tr: EditorState["tr"]) => void) => {
    const tr = state.tr;
    change(tr);
    state = state.apply(tr);
    assert.deepEqual(drawn(state), fresh(state));
  };
  // An emoji typed at the end of the first block.
  run((tr) => tr.insertText(" \u{1F3AE}", state.doc.child(0).nodeSize - 1));
  assert.equal(drawn(state).length, 3);
  // Text typed before an emoji moves it, and the next block's with it.
  run((tr) => tr.insertText("ola ", 1));
  assert.equal(drawn(state).length, 3);
  // The first emoji deleted.
  run((tr) => {
    const [first] = documentEmoji(state.doc);
    tr.delete(first.from, first.to);
  });
  assert.equal(drawn(state).length, 2);
  // Half of a skin-toned emoji deleted leaves its base, drawn alone.
  run((tr) => {
    const toned = documentEmoji(state.doc).find(
      (range) => state.doc.textBetween(range.from, range.to) === wave,
    );
    assert.ok(toned);
    tr.delete(toned.to - 2, toned.to);
  });
  assert.ok(drawn(state).some((range) => range.text === "\u{1F44B}"));
  // A block split between its emoji, then joined back.
  run((tr) => {
    tr.setSelection(TextSelection.create(tr.doc, 5));
    tr.split(5);
  });
  assert.equal(state.doc.childCount, 3);
  run((tr) => tr.join(state.doc.child(0).nodeSize));
  assert.equal(state.doc.childCount, 2);
  // An emoji written in the middle of a word, and the whole text replaced.
  run((tr) => tr.insertText("\u2764\uFE0F", 3));
  run((tr) =>
    tr.replaceWith(
      0,
      state.doc.content.size,
      doc(p(`novo ${family}`), p("\u{1F680}")).content,
    ),
  );
  assert.deepEqual(
    drawn(state).map((range) => range.text),
    [family, "\u{1F680}"],
  );
});

test("a change is read again only in the textblocks it touched", () => {
  const state = start(
    doc(p("\u{1F600} um"), p("\u{1F680} dois"), p("\u{1F3AE} tres")),
  );
  const touched = (tr: EditorState["tr"]) =>
    changedTextblocks(tr).map(({ node }) => node.textContent);
  const second = state.doc.child(0).nodeSize;
  // Typing in the middle block.
  assert.deepEqual(touched(state.tr.insertText("x", second + 4)), [
    "\u{1F680} xdois",
  ]);
  // Joining the first two reaches the block they become.
  assert.deepEqual(touched(state.tr.join(second)), [
    "\u{1F600} um\u{1F680} dois",
  ]);
  // A selection change reads nothing.
  assert.deepEqual(
    touched(state.tr.setSelection(TextSelection.create(state.doc, 2))),
    [],
  );
});

test("the emoji stays text, transparent over its Twemoji, with the caret and a tinted selection", () => {
  const src =
    "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/1f600.svg";
  const attributes = emojiAttributes(src);
  assert.ok(attributes);
  assert.equal(attributes.style, `--twemoji: url("${src}")`);
  for (const utility of [
    "bg-(image:--twemoji)",
    "text-transparent",
    "caret-fg",
    "selection:bg-brand/30",
  ])
    assert.ok(attributes.class.split(" ").includes(utility), utility);
  // An address that is not an image on https draws nothing.
  assert.equal(emojiAttributes("javascript:alert(1)"), null);
});

test("the page-wide Twemoji pass keeps out of the editor", async () => {
  const source = await readFile(
    path.join(process.cwd(), "src/components/shared/twemoji-manager.tsx"),
    "utf8",
  );
  assert.match(source, /"\[contenteditable\]"/);
});
