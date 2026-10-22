import assert from "node:assert/strict";
import test from "node:test";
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
