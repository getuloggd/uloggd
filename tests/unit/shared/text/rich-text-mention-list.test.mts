import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import type { Node as PmNode, Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import {
  createMentionStore,
  findMentionQuery,
  mentionSuggestion,
  mentionSuggestionKey,
  type MentionPerson,
} from "@/components/shared/rich-text/mention-suggestion";

/**
 * The `@` people list (docs/architecture/rich-text.md, section 5): where it
 * opens (the site's one mention grammar, at the caret), and the small store
 * its keys and its popover read.
 */

const schema: Schema = getSchema(extensionsFor("comment"));
const person = (username: string): MentionPerson => ({
  id: `id-${username}`,
  username,
  displayName: username.toUpperCase(),
  avatarUrl: null,
  verified: false,
});

/** The query found with the caret at the end of `nodes`' paragraph. */
function queryAtEnd(...nodes: PmNode[]) {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, nodes),
  ]);
  return findMentionQuery(doc.resolve(doc.content.size - 1));
}
const text = (value: string, marks: string[] = []) =>
  schema.text(
    value,
    marks.map((mark) => schema.marks[mark].create()),
  );

test("the list opens where the page would draw a mention", () => {
  assert.deepEqual(queryAtEnd(text("oi @an")), {
    range: { from: 4, to: 7 },
    query: "an",
    text: "@an",
  });
  assert.equal(queryAtEnd(text("@"))?.query, "");
  assert.equal(queryAtEnd(text("@ana_b"))?.query, "ana_b");
  // An address, a URL or a word go on: not a mention.
  assert.equal(queryAtEnd(text("ana@exa")), null);
  assert.equal(queryAtEnd(text("josé@exa")), null);
  assert.equal(queryAtEnd(text("site.com/@ana")), null);
  assert.equal(queryAtEnd(text("@ana b")), null);
  // Bold before the `@` is still the same line of text.
  assert.equal(queryAtEnd(text("oi ", ["bold"]), text("@bo"))?.query, "bo");
  // After another mention (an atom), a new one may start.
  assert.equal(
    queryAtEnd(schema.nodes.mention.create({ username: "ana" }), text(" @jo"))
      ?.range.from,
    3,
  );
});

test("never inside a code block or inline code", () => {
  const code = schema.nodes.doc.create(null, [
    schema.nodes.codeBlock.create(null, schema.text("@ana")),
  ]);
  assert.equal(findMentionQuery(code.resolve(5)), null);
  const options = mentionSuggestion(
    createMentionStore(),
    mentionSuggestionKey(),
  );
  const inline = EditorState.create({
    schema,
    doc: schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, [text("@ana", ["code"])]),
    ]),
  });
  const plain = EditorState.create({
    schema,
    doc: schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, [text("@ana")]),
    ]),
  });
  const allow = (state: EditorState) =>
    options.allow!({
      editor: null as never,
      state,
      range: { from: 1, to: 5 },
    });
  assert.equal(allow(inline), false);
  assert.equal(allow(plain), true);
});

test("the suggestions ask after 150 ms, from the first letter", () => {
  const options = mentionSuggestion(
    createMentionStore(),
    mentionSuggestionKey(),
  );
  assert.equal(options.debounce, 150);
  assert.equal(options.minQueryLength, 1);
  assert.equal(options.char, "@");
});

function opened(items: MentionPerson[]) {
  const store = createMentionStore();
  const picked: string[] = [];
  store.update({
    query: "a",
    items,
    loading: false,
    command: ({ username }) => picked.push(username),
  });
  return { store, picked };
}

test("the arrows, Home and End move through the people, around the ends", () => {
  const { store } = opened([person("ana"), person("bia"), person("caio")]);
  assert.equal(store.getSnapshot().open, true);
  assert.equal(store.getSnapshot().active, 0);
  assert.equal(store.keyDown("ArrowDown"), true);
  assert.equal(store.getSnapshot().active, 1);
  store.keyDown("End");
  assert.equal(store.getSnapshot().active, 2);
  store.keyDown("ArrowDown");
  assert.equal(store.getSnapshot().active, 0);
  store.keyDown("ArrowUp");
  assert.equal(store.getSnapshot().active, 2);
  store.keyDown("Home");
  assert.equal(store.getSnapshot().active, 0);
  // Other keys are the text's.
  assert.equal(store.keyDown("a"), false);
  assert.equal(store.keyDown("ArrowLeft"), false);
});

test("Enter or Tab inserts the highlighted person", () => {
  const { store, picked } = opened([person("ana"), person("bia")]);
  store.keyDown("ArrowDown");
  assert.equal(store.keyDown("Enter"), true);
  assert.deepEqual(picked, ["bia"]);
  store.keyDown("ArrowUp");
  assert.equal(store.keyDown("Tab"), true);
  assert.deepEqual(picked, ["bia", "ana"]);
  // A pointer picks by index.
  assert.equal(store.choose(1), true);
  assert.deepEqual(picked, ["bia", "ana", "bia"]);
});

test("with nobody listed the keys are the text's, and nothing is open", () => {
  const { store } = opened([]);
  assert.equal(store.getSnapshot().open, false);
  assert.equal(store.keyDown("Enter"), false);
  assert.equal(store.keyDown("ArrowDown"), false);
});

test("while the next people load, the last ones stay and Enter waits", () => {
  const { store, picked } = opened([person("ana"), person("bia")]);
  store.keyDown("ArrowDown");
  store.update({
    query: "an",
    items: [],
    loading: true,
    command: ({ username }) => picked.push(username),
  });
  const waiting = store.getSnapshot();
  assert.equal(waiting.open, true);
  assert.equal(waiting.loading, true);
  assert.deepEqual(
    waiting.items.map((one) => one.username),
    ["ana", "bia"],
  );
  assert.equal(waiting.active, 1);
  // Taken (so it neither sends nor breaks the line), but nobody inserted.
  assert.equal(store.keyDown("Enter"), true);
  assert.equal(picked.length, 0);
  // The answer replaces them, and the highlight starts over.
  store.update({
    query: "an",
    items: [person("ana")],
    loading: false,
    command: ({ username }) => picked.push(username),
  });
  assert.equal(store.getSnapshot().active, 0);
  store.keyDown("Enter");
  assert.deepEqual(picked, ["ana"]);
});

test("closing empties the list and tells whoever listens", () => {
  const { store } = opened([person("ana")]);
  let heard = 0;
  const stop = store.subscribe(() => {
    heard += 1;
  });
  store.close();
  assert.equal(store.getSnapshot().open, false);
  assert.equal(store.getSnapshot().items.length, 0);
  assert.equal(heard, 1);
  assert.equal(store.choose(0), false);
  stop();
  store.close();
  assert.equal(heard, 1);
});
