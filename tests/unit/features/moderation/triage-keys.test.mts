import assert from "node:assert/strict";
import test from "node:test";
import {
  TRIAGE_KEYS,
  triageAction,
  triageActionLabel,
} from "@/features/moderation/triage-keys";

/**
 * The queue's keyboard map. Every key presses a button the card already
 * has, so what matters is which key means what, and that typing a note
 * never decides a report.
 */

const key = (value: string, extra: Record<string, unknown> = {}) => ({
  key: value,
  ...extra,
});

test("each key asks for its action", () => {
  assert.equal(triageAction(key("j")), "next");
  assert.equal(triageAction(key("k")), "previous");
  assert.equal(triageAction(key("t")), "take");
  assert.equal(triageAction(key("r")), "resolve");
  assert.equal(triageAction(key("d")), "dismiss");
  assert.equal(triageAction(key("n")), "note");
  assert.equal(triageAction(key("o")), "open");
  assert.equal(triageAction(key("x")), "select");
  assert.equal(triageAction(key("?")), "help");
});

test("caps lock does not switch the letters off", () => {
  assert.equal(triageAction(key("R", { shiftKey: true })), "resolve");
});

test("a key with a modifier is the browser's, not the console's", () => {
  assert.equal(triageAction(key("r", { ctrlKey: true })), null);
  assert.equal(triageAction(key("r", { metaKey: true })), null);
  assert.equal(triageAction(key("d", { altKey: true })), null);
});

test("typing in a note or a field never decides a report", () => {
  for (const tagName of ["TEXTAREA", "INPUT", "SELECT"])
    assert.equal(triageAction(key("r", { target: { tagName } })), null);
  assert.equal(
    triageAction(
      key("d", { target: { tagName: "DIV", isContentEditable: true } }),
    ),
    null,
  );
  assert.equal(
    triageAction(
      key("t", {
        target: { tagName: "BUTTON", getAttribute: () => "combobox" },
      }),
    ),
    null,
  );
  // A button that is not a text control is fine: the card's own buttons.
  assert.equal(
    triageAction(
      key("r", { target: { tagName: "BUTTON", getAttribute: () => null } }),
    ),
    "resolve",
  );
});

test("a held key decides once, and only moves through the cards", () => {
  // Focus moves to the next card as soon as a decision lands, so the
  // browser's auto-repeat on a held "r" resolved that one as well.
  for (const value of ["t", "r", "d", "x", "n", "o", "?"])
    assert.equal(triageAction(key(value, { repeat: true })), null, value);
  assert.equal(triageAction(key("r", { repeat: false })), "resolve");
  // Holding j or k still walks the queue.
  assert.equal(triageAction(key("j", { repeat: true })), "next");
  assert.equal(triageAction(key("k", { repeat: true })), "previous");
});

test("keys nobody mapped do nothing", () => {
  for (const value of ["a", "Enter", "ArrowDown", " ", "Escape"])
    assert.equal(triageAction(key(value)), null);
});

test("the help panel names every key in all three languages", () => {
  const actions = new Set(TRIAGE_KEYS.map((entry) => entry.action));
  assert.equal(actions.size, TRIAGE_KEYS.length, "two keys share an action");
  for (const { action } of TRIAGE_KEYS)
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const label = triageActionLabel(action, lang);
      assert.ok(label && label.length > 2, `${action} has no ${lang} label`);
    }
  assert.notEqual(
    triageActionLabel("take", "pt-BR"),
    triageActionLabel("take", "en"),
  );
});
