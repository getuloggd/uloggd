import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { compactKeymapPlugin } from "@/components/shared/rich-text/extensions/compact-keymap";
import {
  sourceDocument,
  sourceJSON,
} from "@/components/shared/rich-text/extensions/source-document";
import { sourceFormattingPlugin } from "@/components/shared/rich-text/extensions/source-formatting";
import {
  enterAction,
  isComposingKey,
  type EnterContext,
} from "@/components/shared/rich-text/enter-policy";

/**
 * Enter in the compact editors (docs/architecture/rich-text.md, section 3,
 * and the owner's decision of 2026-10-22): on a computer Enter sends a
 * comment and Shift+Enter breaks the line; under a finger Enter breaks the
 * line and the button sends; Mod+Enter always sends; never while composing
 * or while the people list is open; lists and code blocks keep their Enter.
 */

const base: EnterContext = {
  policy: "send",
  shift: false,
  mod: false,
  composing: false,
  suggesting: false,
  inList: false,
  inCode: false,
  finePointer: true,
  canSend: true,
};
const press = (change: Partial<EnterContext>) =>
  enterAction({ ...base, ...change });

test("a comment sends on Enter from a computer and breaks under a finger", () => {
  assert.equal(press({}), "send");
  assert.equal(press({ shift: true }), "break");
  assert.equal(press({ finePointer: false }), "break");
  assert.equal(press({ finePointer: false, shift: true }), "break");
});

test("Mod+Enter sends wherever the field can send", () => {
  for (const policy of ["send", "break", "submit"] as const) {
    assert.equal(press({ policy, mod: true }), "send", policy);
    assert.equal(
      press({ policy, mod: true, finePointer: false }),
      "send",
      policy,
    );
    assert.equal(press({ policy, mod: true, inList: true }), "send", policy);
    assert.equal(press({ policy, mod: true, inCode: true }), "send", policy);
  }
  // With nowhere to send, the editor keeps the key.
  assert.equal(press({ mod: true, canSend: false }), "default");
});

test("nothing is sent while composing or while the people list is open", () => {
  for (const change of [
    {},
    { mod: true },
    { shift: true },
    { policy: "submit" as const },
  ]) {
    assert.equal(press({ ...change, composing: true }), "default");
  }
  // The list takes Enter (it picks a person) and Mod+Enter does nothing.
  assert.equal(press({ suggesting: true }), "default");
  assert.equal(press({ suggesting: true, mod: true }), "none");
  assert.equal(press({ suggesting: true, policy: "submit" }), "default");
  // A line break still breaks.
  assert.equal(press({ suggesting: true, shift: true }), "break");
});

test("Enter continues a list or a code block, and Shift+Enter adds a code line", () => {
  assert.equal(press({ inList: true }), "default");
  assert.equal(press({ inList: true, shift: true }), "break");
  assert.equal(press({ inCode: true }), "default");
  assert.equal(press({ inCode: true, shift: true }), "newline");
  assert.equal(press({ policy: "break", inList: true }), "default");
  assert.equal(press({ policy: "break", inCode: true }), "default");
});

test("a one-line field submits on Enter and takes no line break", () => {
  assert.equal(press({ policy: "submit" }), "send");
  assert.equal(press({ policy: "submit", finePointer: false }), "send");
  assert.equal(press({ policy: "submit", shift: true }), "none");
  assert.equal(press({ policy: "submit", canSend: false }), "none");
});

test("a field that breaks lines breaks them on Enter and Shift+Enter alike", () => {
  assert.equal(press({ policy: "break" }), "break");
  assert.equal(press({ policy: "break", shift: true }), "break");
  assert.equal(press({ policy: "break", finePointer: false }), "break");
});

test("the full editors keep the editor's own Enter", () => {
  for (const change of [{}, { shift: true }, { mod: true }, { inList: true }])
    assert.equal(press({ ...change, policy: "paragraph" }), "default");
});

test("Alt+Enter is left to the editor", () => {
  assert.equal(press({ alt: true }), "default");
});

test("a key an IME took is a composing key", () => {
  assert.equal(isComposingKey({ isComposing: true, keyCode: 13 }), true);
  assert.equal(isComposingKey({ isComposing: false, keyCode: 229 }), true);
  assert.equal(isComposingKey({ isComposing: false, keyCode: 13 }), false);
  assert.equal(isComposingKey({}), false);
});

test("Mod+Enter and Shift+Enter are taken from the DOM's keydown, which Chrome for Android still delivers", () => {
  // ProseMirror drops every Enter keydown on Chrome for Android and reads a
  // plain Enter back from the page, so Mod+Enter has to be answered before
  // its handler runs, from the keydown itself.
  const schema = getSchema(sourceDocument(true));
  const state = EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON("oi")),
    plugins: [sourceFormattingPlugin("comment")],
  });
  let sent = 0;
  let suggesting = false;
  const plugin = compactKeymapPlugin({
    policy: "send",
    suggesting: () => suggesting,
    canSend: () => true,
    send: () => {
      sent += 1;
    },
    finePointer: () => false,
  });
  const view = { state, composing: false, dispatch() {} } as never;
  const keydown = plugin.props.handleDOMEvents?.keydown;
  assert.ok(keydown, "the keymap reads the DOM's keydown");
  const press = (init: Record<string, unknown>) => {
    let prevented = false;
    const event = {
      key: "Enter",
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      isComposing: false,
      keyCode: 13,
      preventDefault: () => {
        prevented = true;
      },
      ...init,
    } as unknown as KeyboardEvent;
    return { taken: Boolean(keydown.call(plugin, view, event)), prevented };
  };

  assert.deepEqual(press({ ctrlKey: true }), { taken: true, prevented: true });
  assert.deepEqual(press({ metaKey: true }), { taken: true, prevented: true });
  assert.equal(sent, 2);
  // Shift+Enter too, a new line and no send: left to that browser it wrote
  // two `\n` inside the line.
  assert.deepEqual(press({ shiftKey: true }), {
    taken: true,
    prevented: true,
  });
  assert.equal(sent, 2);
  assert.deepEqual(press({ shiftKey: true, keyCode: 229 }), {
    taken: false,
    prevented: false,
  });
  // Everything else is left to `handleKeyDown` and ProseMirror.
  assert.deepEqual(press({}), { taken: false, prevented: false });
  assert.deepEqual(press({ ctrlKey: true, keyCode: 229 }), {
    taken: false,
    prevented: false,
  });
  assert.deepEqual(press({ ctrlKey: true, key: "b" }), {
    taken: false,
    prevented: false,
  });
  assert.equal(sent, 2);
  // With the people list open it sends nothing, and nothing else has it.
  suggesting = true;
  assert.deepEqual(press({ ctrlKey: true }), { taken: true, prevented: true });
  assert.equal(sent, 2);
});
