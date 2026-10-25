import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, PluginKey } from "@tiptap/pm/state";
import { findEmojiQuery } from "@/components/shared/rich-text/emoji-suggestion";
import {
  positionOf,
  sourceDocument,
  sourceJSON,
} from "@/components/shared/rich-text/extensions/source-document";
import { findMentionQuery } from "@/components/shared/rich-text/mention-suggestion";
import { reopensSuggestion } from "@/components/shared/rich-text/suggestion-reopen";

/**
 * The people and emoji lists as Discord's (the owner's request of
 * 2026-10-24): a caret put back anywhere in "@er" or ":fi", right after the
 * `@` or the `:` included, asks for the whole word and picking replaces it;
 * and a click or a tap back in the text lifts the hold a list closed by
 * leaving the text or by Escape keeps on its `@` or `:`.
 */

const schema = getSchema(sourceDocument(true));

/** The `|` in `marked` is the caret. */
function at(marked: string) {
  const offset = marked.indexOf("|");
  const doc = schema.nodeFromJSON(sourceJSON(marked.replace("|", "")));
  return doc.resolve(positionOf(doc, offset));
}

const mention = (marked: string) => {
  const found = findMentionQuery(at(marked));
  return found && { query: found.query, text: found.text };
};
const emoji = (marked: string) => {
  const found = findEmojiQuery(at(marked));
  return found && { query: found.query, text: found.text };
};

test("a caret anywhere in a name asks for the whole name", () => {
  for (const marked of ["oi @er|", "oi @e|r", "oi @|er"])
    assert.deepEqual(mention(marked), { query: "er", text: "@er" }, marked);
  assert.deepEqual(mention("@an|a e @jo"), { query: "ana", text: "@ana" });
  // Only the name's letters: what follows it is not read.
  assert.deepEqual(mention("@a|na, oi"), { query: "ana", text: "@ana" });
  // The range is the whole name, so picking replaces it.
  const $caret = at("oi @e|r ok");
  const found = findMentionQuery($caret)!;
  assert.equal(found.range.to - found.range.from, "@er".length);
  assert.equal(found.range.to, $caret.pos + 1);
  // Before the `@`, in an address or past a space: no list.
  assert.equal(mention("oi |@er"), null);
  assert.equal(mention("ana@ex|a"), null);
  assert.equal(mention("@er ok|"), null);
  // A name longer than a name may be is read up to the caret only.
  assert.equal(mention(`@a|${"b".repeat(40)}`)?.query, "a");
});

test("a caret anywhere in a shortcode asks for the whole shortcode, its closing colon included", () => {
  for (const marked of ["oi :fire|", "oi :fi|re", "oi :f|ire", "oi :|fire"])
    assert.deepEqual(emoji(marked), { query: "fire", text: ":fire" }, marked);
  assert.deepEqual(emoji(":|fire"), { query: "fire", text: ":fire" });
  assert.deepEqual(emoji("oi :fi|re: ok"), { query: "fire", text: ":fire:" });
  assert.deepEqual(emoji("oi :fire|:"), { query: "fire", text: ":fire:" });
  const $caret = at("oi :fi|re: ok");
  const found = findEmojiQuery($caret)!;
  assert.equal(found.range.to, $caret.pos + "re:".length);
  // Where no shortcode may start, nothing changes.
  for (const stays of [
    "12:|30",
    "às 12:3|0",
    "http:|ab",
    "oi:f|i",
    ":|-D",
    ":-|D",
    "oi :|f",
    ":|",
    ":fire:|",
    "|:fire",
  ])
    assert.equal(emoji(stays), null, stays);
});

test("a click or a tap, or the reopen mark, lifts a closed list's hold; a key does not", () => {
  const key = new PluginKey("someSuggestion");
  const other = new PluginKey("otherSuggestion");
  const { tr } = EditorState.create({ schema });
  assert.equal(reopensSuggestion(tr, key), false);
  assert.equal(reopensSuggestion(tr.setMeta("pointer", true), key), true);
  const marked = EditorState.create({ schema }).tr.setMeta(key, {
    reopen: true,
  });
  assert.equal(reopensSuggestion(marked, key), true);
  assert.equal(reopensSuggestion(marked, other), false);
  const exit = EditorState.create({ schema }).tr.setMeta(key, { exit: true });
  assert.equal(reopensSuggestion(exit, key), false);
});
