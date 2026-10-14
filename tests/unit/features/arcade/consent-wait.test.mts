import assert from "node:assert/strict";
import test from "node:test";
import { consentWait } from "@/features/arcade/components/player/consent-wait.ts";

/**
 * When a game's request may open its dialog (`arcade.md` 4.6). The host
 * cannot see a pointer lock the game's frame holds, so a game that may lock
 * the pointer waits for Responder in the bar however the tab looks; any
 * other game opens on a shown tab.
 */

/** The page's document, as far as the wait reads it. */
class Page extends EventTarget {
  hidden = false;
  pointerLockElement: object | null = null;
  show() {
    this.hidden = false;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

function page(hidden = false) {
  const document = new Page();
  document.hidden = hidden;
  Object.assign(globalThis, { document });
  return document;
}

/** Whether a promise has settled, once everything already queued has run. */
async function state(promise: Promise<unknown>) {
  let seen = "pending";
  promise.then(
    () => (seen = "resolved"),
    () => (seen = "rejected"),
  );
  await new Promise((resolve) => setImmediate(resolve));
  return seen;
}

test("a game that may hold the pointer waits for Responder, even on a shown tab", async () => {
  const document = page();
  const wait = consentWait(["pointer-lock"], new AbortController().signal);
  assert.equal(wait.waiting, "click");
  assert.equal(await state(wait.ready), "pending");
  // Nothing the host can observe opens it for the game.
  document.show();
  document.dispatchEvent(new Event("pointerlockchange"));
  assert.equal(await state(wait.ready), "pending");
  wait.answer?.();
  assert.equal(await state(wait.ready), "resolved");
});

test("any other game opens on a shown tab, and waits for a hidden one", async () => {
  page();
  const shown = consentWait(["background-audio"], new AbortController().signal);
  assert.equal(shown.waiting, "tab");
  assert.equal(shown.answer, null);
  assert.equal(await state(shown.ready), "resolved");

  const document = page(true);
  const hidden = consentWait([], new AbortController().signal);
  assert.equal(await state(hidden.ready), "pending");
  document.show();
  assert.equal(await state(hidden.ready), "resolved");
});

test("a request the play can no longer answer stops waiting", async () => {
  page(true);
  for (const capabilities of [["pointer-lock"], []]) {
    const controller = new AbortController();
    const wait = consentWait(capabilities, controller.signal);
    controller.abort(new Error("the play ended"));
    assert.equal(await state(wait.ready), "rejected", String(capabilities));
  }
  const dropped = new AbortController();
  dropped.abort();
  assert.equal(
    await state(consentWait(["pointer-lock"], dropped.signal).ready),
    "rejected",
  );
});
