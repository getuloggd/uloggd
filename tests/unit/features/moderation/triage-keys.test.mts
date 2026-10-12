import assert from "node:assert/strict";
import test from "node:test";
import {
  TRIAGE_KEYS,
  triageAction,
  triageActionLabel,
  triageKeyLabel,
} from "@/features/moderation/triage-keys";

/**
 * The queue's keyboard map. Every key presses a button already on screen, so
 * what matters is which key means what, that typing a note never decides a
 * case, and that the keys that act on an account or on content only ever
 * open the confirmation their button opens.
 */

const key = (value: string, extra: Record<string, unknown> = {}) => ({
  key: value,
  ...extra,
});

test("each key asks for its action", () => {
  assert.equal(triageAction(key("j")), "next");
  assert.equal(triageAction(key("k")), "previous");
  assert.equal(triageAction(key("o")), "open");
  assert.equal(triageAction(key("Enter")), "open");
  assert.equal(triageAction(key("t")), "take");
  assert.equal(triageAction(key("r")), "resolve");
  assert.equal(triageAction(key("d")), "dismiss");
  assert.equal(triageAction(key("n")), "note");
  assert.equal(triageAction(key("x")), "select");
  assert.equal(triageAction(key("w")), "warn");
  assert.equal(triageAction(key("b")), "ban");
  assert.equal(triageAction(key("e")), "remove");
  assert.equal(triageAction(key("?")), "help");
});

test("caps lock does not switch the letters off", () => {
  assert.equal(triageAction(key("R", { shiftKey: true })), "resolve");
});

test("a key with a modifier is the browser's, not the console's", () => {
  assert.equal(triageAction(key("r", { ctrlKey: true })), null);
  assert.equal(triageAction(key("r", { metaKey: true })), null);
  assert.equal(triageAction(key("d", { altKey: true })), null);
  assert.equal(triageAction(key("b", { metaKey: true })), null);
});

test("typing in a note or a field never decides a case", () => {
  for (const tagName of ["TEXTAREA", "INPUT", "SELECT"])
    for (const letter of ["r", "b", "e", "Enter"])
      assert.equal(triageAction(key(letter, { target: { tagName } })), null);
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
  // A button that is not a text control is fine: the case's own buttons.
  assert.equal(
    triageAction(
      key("r", { target: { tagName: "BUTTON", getAttribute: () => null } }),
    ),
    "resolve",
  );
});

test("Enter on a button or a link is that control's, not the console's", () => {
  // A case's row is a link: Enter opens it through its own click, and
  // answering it here too would act twice.
  for (const tagName of ["BUTTON", "A", "SUMMARY"])
    assert.equal(
      triageAction(
        key("Enter", { target: { tagName, getAttribute: () => null } }),
      ),
      null,
      tagName,
    );
  assert.equal(
    triageAction(
      key("Enter", {
        target: { tagName: "DIV", getAttribute: () => "checkbox" },
      }),
    ),
    null,
  );
  assert.equal(
    triageAction(
      key("Enter", { target: { tagName: "DIV", getAttribute: () => null } }),
    ),
    "open",
  );
});

test("a held key decides once, and only moves through the list", () => {
  // The next case opens as soon as a decision lands, so the browser's
  // auto-repeat on a held "r" resolved that one as well.
  for (const value of [
    "t",
    "r",
    "d",
    "x",
    "n",
    "o",
    "w",
    "b",
    "e",
    "Enter",
    "?",
  ])
    assert.equal(triageAction(key(value, { repeat: true })), null, value);
  assert.equal(triageAction(key("r", { repeat: false })), "resolve");
  // Holding j or k still walks the queue.
  assert.equal(triageAction(key("j", { repeat: true })), "next");
  assert.equal(triageAction(key("k", { repeat: true })), "previous");
});

test("keys nobody mapped do nothing", () => {
  for (const value of ["a", "ArrowDown", " ", "Escape", "Delete"])
    assert.equal(triageAction(key(value)), null);
});

test("the help panel names every key in all three languages", () => {
  const actions = new Set(TRIAGE_KEYS.map((entry) => entry.action));
  assert.equal(actions.size, TRIAGE_KEYS.length, "an action is listed twice");
  const keys = TRIAGE_KEYS.flatMap((entry) => entry.keys);
  assert.equal(new Set(keys).size, keys.length, "two actions share a key");
  for (const { action, keys: pressed } of TRIAGE_KEYS)
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const label = triageActionLabel(action, lang);
      assert.ok(label && label.length > 2, `${action} has no ${lang} label`);
      for (const one of pressed)
        assert.ok(triageKeyLabel(one, lang).length > 0);
    }
  assert.notEqual(
    triageActionLabel("take", "pt-BR"),
    triageActionLabel("take", "en"),
  );
  // What acts on an account or on content says it asks first.
  for (const action of ["warn", "ban", "remove"] as const)
    assert.match(triageActionLabel(action, "pt-BR"), /pede confirmação/);
});
