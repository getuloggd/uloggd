import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import {
  positionOf,
  sourceDocument,
  sourceJSON,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  inSourceCode,
  sourceFormattingPlugin,
} from "@/components/shared/rich-text/extensions/source-formatting";
import {
  createMentionStore,
  findMentionQuery,
  mentionSuggestion,
  mentionSuggestionKey,
  sourceMentionOptions,
  type MentionPerson,
} from "@/components/shared/rich-text/mention-suggestion";

/**
 * The `@` people list (docs/architecture/rich-text.md, section 5): where it
 * opens (the site's one mention grammar, at the caret, in the source
 * editors' text), and the small store its keys and its popover read.
 */

const schema = getSchema(sourceDocument(true));
const person = (username: string): MentionPerson => ({
  id: `id-${username}`,
  username,
  displayName: username.toUpperCase(),
  avatarUrl: null,
  verified: false,
});

/** The query found with the caret at the end of the text. */
function queryAtEnd(text: string) {
  const doc = schema.nodeFromJSON(sourceJSON(text));
  return findMentionQuery(doc.resolve(doc.content.size - 1));
}

test("the list opens where the page would draw a mention", () => {
  assert.deepEqual(queryAtEnd("oi @an"), {
    range: { from: 4, to: 7 },
    query: "an",
    text: "@an",
  });
  assert.equal(queryAtEnd("@")?.query, "");
  assert.equal(queryAtEnd("@ana_b")?.query, "ana_b");
  // An address, a URL or a word go on: not a mention.
  assert.equal(queryAtEnd("ana@exa"), null);
  assert.equal(queryAtEnd("josé@exa"), null);
  assert.equal(queryAtEnd("site.com/@ana"), null);
  assert.equal(queryAtEnd("@ana b"), null);
  // Bold's markers before the `@` are not a word.
  assert.equal(queryAtEnd("**oi** @bo")?.query, "bo");
  // After another mention, a new one may start; on a later line too.
  assert.equal(queryAtEnd("@ana @jo")?.range.from, 6);
  assert.equal(queryAtEnd("um\n@jo")?.query, "jo");
});

test("never in code, as the page reads it", () => {
  const { allow } = sourceMentionOptions(inSourceCode);
  /** Whether the list may open for the `@` at `offset` in `text`. */
  const opens = (text: string, offset: number) => {
    const state = EditorState.create({
      schema,
      doc: schema.nodeFromJSON(sourceJSON(text)),
      plugins: [sourceFormattingPlugin("comment")],
    });
    const from = positionOf(state.doc, offset);
    return allow!({
      editor: null as never,
      state,
      range: { from, to: from + "@ana".length },
    });
  };
  assert.equal(opens("`@ana`", 1), false);
  assert.equal(opens("```\n@ana\n```", 4), false);
  assert.equal(opens("oi `x` @ana", 7), true);
  assert.equal(opens("@ana", 0), true);
});

test("the suggestions ask after 150 ms, from the first letter", () => {
  const options = mentionSuggestion(
    createMentionStore(),
    mentionSuggestionKey(),
    sourceMentionOptions(inSourceCode),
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
