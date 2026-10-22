import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import type { Node as PmNode, Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import {
  LENGTH_LIMIT_SKIP,
  lengthLimitPlugin,
} from "@/components/shared/rich-text/extensions/length-limit";
import { allowsLength, fitText } from "@/components/shared/rich-text/length";
import {
  nestedSources,
  topLevelSourcesPlugin,
} from "@/components/shared/rich-text/extensions/top-level-sources";

/**
 * The editors' counter is enforced on the stored text, measured as the
 * dialect's limit counts it (docs/architecture/rich-text.md, section 3): a
 * change or a paste past it is refused, with a notice; a text loaded over
 * it can still be cut down. And the change filter that keeps source atoms
 * where the codec can write them back.
 */

const schema: Schema = getSchema(extensionsFor("comment"));
const { paragraph } = schema.nodes;
const p = (text: string) =>
  paragraph.create(null, text ? schema.text(text) : null);
const doc = (...blocks: PmNode[]) => schema.nodes.doc.create(null, blocks);

function limited(document: PmNode, max: number | null) {
  let refused = 0;
  const state = EditorState.create({
    schema,
    doc: document,
    plugins: [
      lengthLimitPlugin({
        dialect: "comment",
        max: () => max,
        original: () => undefined,
        onRefuse: () => {
          refused += 1;
        },
      }),
    ],
  });
  return { state, refused: () => refused };
}

const typeAtEnd = (state: EditorState, text: string) => {
  const end = state.doc.content.size - 1;
  return state.tr
    .setSelection(TextSelection.create(state.doc, end))
    .insertText(text);
};

test("a change is let through under the limit or when it is no longer", () => {
  assert.equal(allowsLength(3, 5, 10), true);
  assert.equal(allowsLength(3, 10, 10), true);
  assert.equal(allowsLength(3, 11, 10), false);
  // Over the limit already: shorter or the same may stand.
  assert.equal(allowsLength(14, 12, 10), true);
  assert.equal(allowsLength(14, 14, 10), true);
  assert.equal(allowsLength(14, 15, 10), false);
  assert.equal(allowsLength(14, 1000, null), true);
});

test("typing past the limit is refused, and the notice is asked for", () => {
  const { state, refused } = limited(doc(p("abcdefgh")), 10);
  const ok = state.apply(typeAtEnd(state, "ij"));
  assert.equal(ok.doc.textContent, "abcdefghij");
  const over = ok.apply(typeAtEnd(ok, "k"));
  assert.equal(over.doc.textContent, "abcdefghij");
  assert.equal(refused(), 1);
});

test("the limit counts the stored text: marks cost their asterisks", () => {
  const { state } = limited(doc(p("abcdef")), 10);
  // `**abcdef**` is 10.
  const bold = state.tr.addMark(1, 7, schema.marks.bold.create());
  assert.equal(state.apply(bold).doc.firstChild?.firstChild?.marks.length, 1);
  const { state: longer } = limited(doc(p("abcdefg")), 10);
  const refusedBold = longer.tr.addMark(1, 8, schema.marks.bold.create());
  assert.equal(
    longer.apply(refusedBold).doc.firstChild?.firstChild?.marks.length,
    0,
  );
});

test("a comment counts code points, as the database does", () => {
  const wave = String.fromCodePoint(0x1f44b);
  const { state } = limited(doc(p("abcdefgh")), 10);
  // Two emoji are four UTF-16 units and two code points.
  const typed = state.apply(typeAtEnd(state, wave + wave));
  assert.equal(typed.doc.textContent, `abcdefgh${wave}${wave}`);
});

test("a text loaded over the limit can be cut down but not grown", () => {
  const { state } = limited(doc(p("abcdefghijklmn")), 10);
  const cut = state.apply(state.tr.delete(1, 3));
  assert.equal(cut.doc.textContent, "cdefghijklmn");
  const grown = cut.apply(typeAtEnd(cut, "x"));
  assert.equal(grown.doc.textContent, "cdefghijklmn");
});

test("loading a stored text is never refused", () => {
  const { state, refused } = limited(doc(p("a")), 5);
  const load = state.tr
    .replaceWith(0, state.doc.content.size, p("a longer stored text"))
    .setMeta(LENGTH_LIMIT_SKIP, true);
  assert.equal(state.apply(load).doc.textContent, "a longer stored text");
  assert.equal(refused(), 0);
});

test("without a limit nothing is refused", () => {
  const { state } = limited(doc(p("abc")), null);
  assert.equal(
    state.apply(typeAtEnd(state, "x".repeat(900))).doc.textContent.length,
    903,
  );
});

test("a plain field keeps the start of a paste that fits", () => {
  assert.equal(fitText("comment", "abcdef", 4), "abcd");
  assert.equal(fitText("comment", "abc", 4), "abc");
  const wave = String.fromCodePoint(0x1f44b);
  // Never half an emoji.
  assert.equal(fitText("review", `ab${wave}cd`, 3), "ab");
  assert.equal(fitText("comment", `ab${wave}cd`, 3), `ab${wave}`);
  // A comment's spaces around it are not counted.
  assert.equal(fitText("comment", "  abc  ", 3), "  abc  ");
});

test("a source atom is never moved into a quote or a list", () => {
  const review: Schema = getSchema(extensionsFor("review"));
  const nodes = review.nodes;
  const source = () => nodes.sourceBlock.create({ source: "<div>x</div>" });
  const state = EditorState.create({
    schema: review,
    doc: nodes.doc.create(null, [
      nodes.paragraph.create(null, review.text("a")),
      source(),
    ]),
    plugins: [topLevelSourcesPlugin()],
  });
  assert.equal(nestedSources(state.doc), 0);
  // Into a quote, or a list item: refused.
  for (const container of [
    nodes.blockquote.create(null, [source()]),
    nodes.bulletList.create(null, [
      nodes.listItem.create(null, [
        nodes.paragraph.create(null, review.text("b")),
        source(),
      ]),
    ]),
  ]) {
    const tr = state.tr.replaceWith(3, state.doc.content.size, container);
    assert.equal(nestedSources(tr.doc), 1);
    assert.equal(state.apply(tr).doc.lastChild?.type.name, "sourceBlock");
  }
  // Among the top blocks it moves freely.
  const moved = state.tr.delete(3, state.doc.content.size).insert(0, source());
  assert.equal(state.apply(moved).doc.firstChild?.type.name, "sourceBlock");
});
