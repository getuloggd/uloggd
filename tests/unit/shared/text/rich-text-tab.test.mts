import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { compactEditableClass } from "@/components/shared/rich-text/editor-classes";
import {
  compactKeymapPlugin,
  type CompactKeymapOptions,
} from "@/components/shared/rich-text/extensions/compact-keymap";
import {
  offsetOf,
  positionOf,
  sourceDocument,
  sourceJSON,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import { sourceFormattingPlugin } from "@/components/shared/rich-text/extensions/source-formatting";
import { richTextClass } from "@/components/shared/rich-text/rich-text-class";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";

/**
 * Tab in a code block (the owner's request of 2026-10-24): inside a fenced
 * block (```) Tab writes a tab, at the caret or at the start of each
 * selected line's code, and Shift+Tab takes one level away; anywhere else
 * Tab is not taken, so it leaves the field, as decided for the source
 * editors. Never while composing or while a list is open. The keys are
 * the shared keymap's, so the compact field and the long editor both have
 * them.
 */

const schemas = new Map<boolean, Schema>();

function start(
  dialect: DialectName,
  text: string,
  from = text.length,
  to = from,
) {
  const { multiline } = DIALECTS[dialect];
  let schema = schemas.get(multiline);
  if (!schema) {
    schema = getSchema(sourceDocument(multiline));
    schemas.set(multiline, schema);
  }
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

/** Tab (or another key) pressed through the keymap's `handleKeyDown`. */
function press(
  state: EditorState,
  init: Partial<KeyboardEvent> = {},
  options: Partial<CompactKeymapOptions> & { composing?: boolean } = {},
) {
  let next = state;
  const { composing = false, ...keymap } = options;
  const plugin = compactKeymapPlugin({
    policy: "send",
    suggesting: () => false,
    canSend: () => true,
    send: () => {},
    finePointer: () => true,
    ...keymap,
  });
  const view = {
    get state() {
      return next;
    },
    composing,
    dispatch(tr: Transaction) {
      next = next.apply(tr);
    },
  };
  const taken = Boolean(
    plugin.props.handleKeyDown?.call(
      plugin,
      view as never,
      {
        key: "Tab",
        keyCode: 9,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        isComposing: false,
        ...init,
      } as KeyboardEvent,
    ),
  );
  return { state: next, taken, text: sourceText(next.doc) };
}

const shiftTab = { shiftKey: true };

/** The caret or selection, as offsets into the text. */
const caret = (state: EditorState) => [
  offsetOf(state.doc, state.selection.from),
  offsetOf(state.doc, state.selection.to),
];

test("Tab in a fenced block writes a tab at the caret", () => {
  // Right after the fence and Enter: the empty line is the open block's.
  let pressed = press(start("comment", "```js\n"));
  assert.equal(pressed.taken, true);
  assert.equal(pressed.text, "```js\n\t");
  assert.deepEqual(caret(pressed.state), [7, 7]);
  // In the middle of a closed block's line, and once more.
  pressed = press(start("comment", "```\nconst a\n```", 4));
  assert.equal(pressed.text, "```\n\tconst a\n```");
  pressed = press(pressed.state);
  assert.equal(pressed.text, "```\n\t\tconst a\n```");
  assert.deepEqual(caret(pressed.state), [6, 6]);
  // Words selected on one line are written over, as a typed key would.
  pressed = press(start("comment", "```\na b c\n```", 6, 7));
  assert.equal(pressed.text, "```\na \t c\n```");
  // A tilde fence is a fence too, and so is one in the long editor.
  assert.equal(press(start("comment", "~~~\nx", 4)).text, "~~~\n\tx");
  assert.equal(
    press(start("review", "```\nx", 4), {}, { policy: "paragraph" }).text,
    "```\n\tx",
  );
});

test("Tab with lines selected indents each one, and Shift+Tab takes a level back", () => {
  const text = "```\na\nb\nc\n```";
  // From `a` to the middle of `b`: two lines.
  let pressed = press(start("comment", text, 4, 7));
  assert.equal(pressed.taken, true);
  assert.equal(pressed.text, "```\n\ta\n\tb\nc\n```");
  pressed = press(pressed.state, shiftTab);
  assert.equal(pressed.text, text);
  // A selection that ends at a line's start leaves that line alone.
  pressed = press(start("comment", text, 4, 8));
  assert.equal(pressed.text, "```\n\ta\n\tb\nc\n```");
  // The whole block, fences and all: only the code moves.
  pressed = press(start("comment", text, 0, text.length));
  assert.equal(pressed.text, "```\n\ta\n\tb\n\tc\n```");
  pressed = press(pressed.state, shiftTab);
  assert.equal(pressed.text, text);
});

test("Shift+Tab takes a tab or up to four spaces from where each line's code starts", () => {
  const text = "```\n\ta\n    b\n  c\n      d\ne\n```";
  const pressed = press(start("comment", text, 4, text.length - 4), shiftTab);
  assert.equal(pressed.taken, true);
  assert.equal(pressed.text, "```\na\nb\nc\n  d\ne\n```");
  // With the caret alone, its own line, the caret kept in its words.
  const one = press(start("comment", "```\n\tx\n```", 6), shiftTab);
  assert.equal(one.text, "```\nx\n```");
  assert.deepEqual(caret(one.state), [5, 5]);
  // Nothing left to take: the key is still the code's, nothing changes.
  const flat = press(start("comment", "```\nx\n```", 5), shiftTab);
  assert.deepEqual([flat.taken, flat.text], [true, "```\nx\n```"]);
});

test("in a list's or a quote's code block, the tab goes after its indent or its >", () => {
  const listed = "- ```\n  a\n  b\n  ```";
  let pressed = press(start("comment", listed, 8, 11));
  assert.equal(pressed.text, "- ```\n  \ta\n  \tb\n  ```");
  pressed = press(pressed.state, shiftTab);
  assert.equal(pressed.text, listed);
  // A caret in the list's indent writes the tab where the code starts.
  assert.equal(
    press(start("comment", listed, 6)).text,
    "- ```\n  \ta\n  b\n  ```",
  );
  const quoted = "> ```\n> a\n> b\n> ```";
  const paragraph = { policy: "paragraph" } as const;
  pressed = press(start("review", quoted, 8, 11), {}, paragraph);
  assert.equal(pressed.text, "> ```\n> \ta\n> \tb\n> ```");
  pressed = press(pressed.state, shiftTab, paragraph);
  assert.equal(pressed.text, quoted);
});

test("outside a fenced block Tab is not taken, so it leaves the field", () => {
  const untaken = (
    dialect: DialectName,
    text: string,
    from?: number,
    to?: number,
  ) => {
    for (const init of [{}, shiftTab]) {
      const pressed = press(start(dialect, text, from, to), init);
      assert.equal(pressed.taken, false, `${JSON.stringify(text)} ${from}`);
      assert.equal(pressed.text, text);
    }
  };
  untaken("comment", "texto");
  untaken("comment", "");
  untaken("comment", "- item");
  untaken("comment", "um `código` em linha", 6);
  // The fences themselves: a tab there would undo the fence or go into
  // its language.
  untaken("comment", "```js");
  untaken("comment", "```js\nx\n```", 2);
  untaken("comment", "```\nx\n```");
  // After the block, and a selection that runs out of it.
  untaken("comment", "```\nx\n```\ndepois");
  untaken("comment", "antes\n```\nx\n```", 2, 11);
  // A quote's open block ends with the quote.
  untaken("review", "> ```\n> x\nfora");
  // Four spaces make code in the long editor, but no fence: Tab leaves.
  untaken("review", "    indentado", 6);
});

test("the thought, which reads no code, never takes Tab", () => {
  for (const text of ["```", "``` x", "jogando"]) {
    const pressed = press(start("thought", text), {}, { policy: "submit" });
    assert.equal(pressed.taken, false, text);
    assert.equal(pressed.text, text);
  }
});

test("Tab is not taken while composing, while a list is open, or with Ctrl, Alt or Cmd", () => {
  const state = start("comment", "```\nx");
  assert.equal(press(state, { isComposing: true }).taken, false);
  assert.equal(press(state, { keyCode: 229 }).taken, false);
  assert.equal(press(state, {}, { composing: true }).taken, false);
  // The people list (or the emoji list) picks with Tab.
  assert.equal(press(state, {}, { suggesting: () => true }).taken, false);
  for (const modifier of ["ctrlKey", "altKey", "metaKey"] as const)
    assert.equal(press(state, { [modifier]: true }).taken, false, modifier);
  // With none of those, the same Tab is the code's.
  assert.equal(press(state).text, "```\nx\t");
});

test("Shift+Tab is left to handleKeyDown by the DOM's keydown", () => {
  // The DOM's keydown answers Enter only (Chrome for Android drops it);
  // Tab reaches ProseMirror's keys there, so it is never taken twice.
  const plugin = compactKeymapPlugin({
    policy: "send",
    suggesting: () => false,
    canSend: () => true,
    send: () => {},
    finePointer: () => true,
  });
  let state = start("comment", "```\n\tx");
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch(tr: Transaction) {
      state = state.apply(tr);
    },
  };
  let prevented = false;
  const taken = plugin.props.handleDOMEvents!.keydown!.call(
    plugin,
    view as never,
    {
      key: "Tab",
      keyCode: 9,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      preventDefault: () => {
        prevented = true;
      },
      stopPropagation: () => {},
    } as unknown as KeyboardEvent,
  );
  assert.deepEqual([Boolean(taken), prevented], [false, false]);
  assert.equal(sourceText(state.doc), "```\n\tx");
});

test("a tab is four columns in the field and on the page", () => {
  assert.ok(compactEditableClass.split(/\s+/).includes("[tab-size:4]"));
  assert.ok(richTextClass.split(/\s+/).includes("[&_pre]:[tab-size:4]"));
});
