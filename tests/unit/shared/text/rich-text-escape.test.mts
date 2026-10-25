import assert from "node:assert/strict";
import test from "node:test";
import type { EditorView } from "@tiptap/pm/view";
import { escapeGoesOnPlugin } from "@/components/shared/rich-text/extensions/escape-goes-on";

/**
 * The long editor's Escape goes on uncancelled when no list is open, so
 * the Studio gives the focus back to the block and full screen or the
 * dialog decide (`escape-goes-on.ts`). ProseMirror cancels every Escape it
 * handles itself; a handler that answers true keeps it from running.
 */

function press(
  init: Partial<KeyboardEvent> & { key: string },
  { listing = false, composing = false } = {},
) {
  const plugin = escapeGoesOnPlugin({ listing: () => listing });
  const keydown = plugin.props.handleDOMEvents?.keydown;
  assert.ok(keydown, "the plugin answers keydown");
  const event = {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: init.key === "Escape" ? 27 : 0,
    ...init,
  } as KeyboardEvent;
  const view = { composing } as EditorView;
  return keydown.call(plugin, view, event);
}

test("a plain Escape with no list open is answered, so ProseMirror leaves it uncancelled", () => {
  assert.equal(press({ key: "Escape" }), true);
});

test("Escape stays the list's while people or emoji are listed", () => {
  assert.equal(press({ key: "Escape" }, { listing: true }), false);
});

test("never while composing, and never with a modifier or another key", () => {
  assert.equal(press({ key: "Escape" }, { composing: true }), false);
  assert.equal(press({ key: "Escape", isComposing: true }), false);
  assert.equal(press({ key: "Escape", keyCode: 229 }), false);
  assert.equal(press({ key: "Escape", shiftKey: true }), false);
  assert.equal(press({ key: "Escape", ctrlKey: true }), false);
  assert.equal(press({ key: "Enter" }), false);
});
