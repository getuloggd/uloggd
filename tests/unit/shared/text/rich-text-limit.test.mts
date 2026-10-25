import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import {
  sourceDocument,
  sourceJSON,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  SOURCE_LIMIT_SKIP,
  sourceInputPlugin,
} from "@/components/shared/rich-text/extensions/source-input";
import { allowsLength, fitText } from "@/components/shared/rich-text/length";

/**
 * The editors' counter is enforced on the stored text, measured as the
 * dialect's limit counts it (docs/architecture/rich-text.md, section 3): a
 * change or a paste past it is refused, with a notice; a text loaded over
 * it can still be cut down; and a plain field keeps what of a paste fits.
 */

const schema = getSchema(sourceDocument(true));

function limited(text: string, max: number | null) {
  let refused = 0;
  const state = EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [
      sourceInputPlugin({
        dialect: "comment",
        multiline: true,
        max: () => max,
        onRefuse: () => {
          refused += 1;
        },
      }),
    ],
  });
  return { state, refused: () => refused };
}

const typeAtEnd = (state: EditorState, text: string) =>
  state.tr.insertText(text, state.doc.content.size - 1);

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
  const { state, refused } = limited("abcdefgh", 10);
  const ok = state.apply(typeAtEnd(state, "ij"));
  assert.equal(sourceText(ok.doc), "abcdefghij");
  const over = ok.apply(typeAtEnd(ok, "k"));
  assert.equal(sourceText(over.doc), "abcdefghij");
  assert.equal(refused(), 1);
});

test("a comment counts code points, as the database does", () => {
  const wave = String.fromCodePoint(0x1f44b);
  const { state } = limited("abcdefgh", 10);
  // Two emoji are four UTF-16 units and two code points.
  const typed = state.apply(typeAtEnd(state, wave + wave));
  assert.equal(sourceText(typed.doc), `abcdefgh${wave}${wave}`);
});

test("a text loaded over the limit can be cut down but not grown", () => {
  const { state } = limited("abcdefghijklmn", 10);
  const cut = state.apply(state.tr.delete(1, 3));
  assert.equal(sourceText(cut.doc), "cdefghijklmn");
  const grown = cut.apply(typeAtEnd(cut, "x"));
  assert.equal(sourceText(grown.doc), "cdefghijklmn");
});

test("loading a stored text is never refused", () => {
  const { state, refused } = limited("a", 5);
  const load = state.tr
    .replaceWith(
      0,
      state.doc.content.size,
      schema.nodeFromJSON(sourceJSON("a longer stored text")).content,
    )
    .setMeta(SOURCE_LIMIT_SKIP, true);
  assert.equal(sourceText(state.apply(load).doc), "a longer stored text");
  assert.equal(refused(), 0);
});

test("without a limit nothing is refused", () => {
  const { state } = limited("abc", null);
  assert.equal(
    sourceText(state.apply(typeAtEnd(state, "x".repeat(900))).doc).length,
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
