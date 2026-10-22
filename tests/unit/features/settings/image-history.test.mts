import assert from "node:assert/strict";
import test from "node:test";
import {
  forgottenLine,
  stepForgets,
  type ForgetAction,
  type PendingForgets,
} from "@/features/settings/components/profile-image-history.tsx";

/**
 * Forgetting pictures under "Usadas antes", step by step.
 *
 * A second forget used to send the first one's delete at once, so a double
 * click on the first trash (the next picture slid under the second click)
 * deleted the first picture for good while Desfazer brought back only the
 * second, and forgetting several in a row, what the mode is for, left only
 * the last one undoable. Each forget now waits out its own undo; only its
 * own end, or leaving the page, sends its delete.
 */

/** Runs the steps in order, keeping what each one sent. */
function run(actions: ForgetAction[]) {
  let pending: PendingForgets = [];
  const sent: string[][] = [];
  for (const action of actions) {
    const next = stepForgets(pending, action);
    pending = next.pending;
    sent.push([...next.send]);
  }
  return { pending, sent };
}

test("a double click on a trash forgets that one picture and sends nothing", () => {
  // The first click forgets a; the second lands on a's Desfazer, now in the
  // trash's place, and is let go as the second half of one decision. Even
  // a second forget of the same picture changes nothing.
  const twice = run([
    { type: "forget", id: "a" },
    { type: "forget", id: "a" },
  ]);
  assert.deepEqual(twice.pending, ["a"]);
  assert.deepEqual(twice.sent, [[], []]);
  // The old failure: a second forget, of the next picture, sent the first.
  const next = run([
    { type: "forget", id: "a" },
    { type: "forget", id: "b" },
  ]);
  assert.deepEqual(next.pending, ["a", "b"]);
  assert.deepEqual(next.sent, [[], []]);
});

test("three forgets in a row each wait their own undo", () => {
  const forgets: ForgetAction[] = ["a", "b", "c"].map((id) => ({
    type: "forget",
    id,
  }));
  const { pending, sent } = run([
    ...forgets,
    { type: "undo", id: "b" },
    { type: "undo", id: "a" },
    { type: "undo", id: "c" },
  ]);
  assert.deepEqual(pending, []);
  assert.deepEqual(sent.flat(), [], "nothing was deleted");
  // Any one of them comes back alone, the others still waiting.
  for (const id of ["a", "b", "c"])
    assert.deepEqual(
      run([...forgets, { type: "undo", id }]).pending,
      ["a", "b", "c"].filter((other) => other !== id),
    );
});

test("an undo's end sends exactly the picture whose time ran out", () => {
  const { pending, sent } = run([
    { type: "forget", id: "a" },
    { type: "forget", id: "b" },
    { type: "forget", id: "c" },
    { type: "expire", id: "b" },
    { type: "undo", id: "a" },
    // Its timer was cleared, but a late one must not send it either.
    { type: "expire", id: "a" },
    { type: "expire", id: "c" },
    // Sent already: a second end sends nothing more.
    { type: "expire", id: "c" },
  ]);
  assert.deepEqual(sent, [[], [], [], ["b"], [], [], ["c"], []]);
  assert.deepEqual(pending, []);
});

test("leaving the page sends what still waits, and only that", () => {
  const { pending, sent } = run([
    { type: "forget", id: "a" },
    { type: "forget", id: "b" },
    { type: "forget", id: "c" },
    { type: "undo", id: "a" },
    { type: "expire", id: "b" },
    { type: "leave" },
  ]);
  assert.deepEqual(sent, [[], [], [], [], ["b"], ["c"]]);
  assert.deepEqual(pending, []);
  assert.deepEqual(stepForgets([], { type: "leave" }).send, []);
});

test("the status line names how many pictures wait, in the three languages", () => {
  assert.equal(forgottenLine("pt-BR", 1), "Imagem esquecida.");
  assert.equal(forgottenLine("en", 1), "Image forgotten.");
  assert.equal(forgottenLine("es", 1), "Imagen olvidada.");
  assert.equal(forgottenLine("pt-BR", 2), "2 imagens esquecidas.");
  assert.equal(forgottenLine("en", 3), "3 images forgotten.");
  assert.equal(forgottenLine("es", 2), "2 imágenes olvidadas.");
});
