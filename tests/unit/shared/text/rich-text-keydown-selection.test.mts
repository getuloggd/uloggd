import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { getExtensionField, resolveExtensions } from "@tiptap/core";
import { extensionsFor } from "@/components/shared/rich-text/extensions-for";
import { CompactKeymap } from "@/components/shared/rich-text/extensions/compact-keymap";
import { RichPaste } from "@/components/shared/rich-text/extensions/rich-paste";
import { RichShortcuts } from "@/components/shared/rich-text/extensions/rich-shortcuts";
import {
  SelectionOnKeydown,
  selectionOnKeydownPlugin,
} from "@/components/shared/rich-text/extensions/selection-on-keydown";
import { sourceDocument } from "@/components/shared/rich-text/extensions/source-document";
import { SourceFormatting } from "@/components/shared/rich-text/extensions/source-formatting";
import { SourceInput } from "@/components/shared/rich-text/extensions/source-input";
import { SourceMentions } from "@/components/shared/rich-text/extensions/source-mentions";
import { SourceShortcuts } from "@/components/shared/rich-text/extensions/source-shortcuts";
import { TopLevelSources } from "@/components/shared/rich-text/extensions/top-level-sources";
import { TwemojiDecorations } from "@/components/shared/rich-text/extensions/twemoji-decorations";
import { DIALECT_NAMES } from "@/shared/text/markdown/dialects";

/**
 * Keys act on the caret the page shows (the phase 1 acceptance's caret
 * race): a caret the browser moved by itself (End, Shift+Home) reaches
 * ProseMirror by `selectionchange`, a moment later, so each keydown reads
 * the page's selection first.
 */

type Observer = { forceFlush?: () => void; flush?: () => void };

function pressOn(observer: Observer | undefined, composing = false) {
  const plugin = selectionOnKeydownPlugin();
  const keydown = plugin.props.handleDOMEvents?.keydown;
  assert.ok(keydown, "it reads the DOM's keydown, before ProseMirror's own");
  const view = { composing, domObserver: observer } as never;
  return (init: Record<string, unknown> = {}) =>
    keydown.call(plugin, view, {
      key: "Enter",
      keyCode: 13,
      isComposing: false,
      ...init,
    } as unknown as KeyboardEvent);
}

test("each keydown reads the page first, and leaves the key to the editor", () => {
  const calls: string[] = [];
  const press = pressOn({
    forceFlush: () => calls.push("forceFlush"),
    flush: () => calls.push("flush"),
  });
  assert.equal(press(), false);
  assert.equal(press({ key: "k", keyCode: 75, ctrlKey: true }), false);
  // A queued change is read at once, then the selection with it.
  assert.deepEqual(calls, ["forceFlush", "flush", "forceFlush", "flush"]);
});

test("never while a composition is open: those keys are the IME's", () => {
  const calls: string[] = [];
  const observer = {
    forceFlush: () => calls.push("forceFlush"),
    flush: () => calls.push("flush"),
  };
  assert.equal(pressOn(observer)({ keyCode: 229 }), false);
  assert.equal(pressOn(observer)({ isComposing: true }), false);
  assert.equal(pressOn(observer, true)(), false);
  assert.deepEqual(calls, []);
});

test("without ProseMirror's reader the key goes on as before", () => {
  assert.equal(pressOn(undefined)(), false);
  assert.equal(pressOn({})(), false);
});

test("it runs ahead of every keymap both editors have", async () => {
  const own = getExtensionField<number>(SelectionOnKeydown, "priority");
  const others = [
    ...DIALECT_NAMES.flatMap((dialect) =>
      resolveExtensions([
        ...extensionsFor(dialect),
        CompactKeymap,
        RichPaste,
        RichShortcuts,
        TopLevelSources,
        TwemojiDecorations,
      ]),
    ),
    // The compact field's (a source editor's).
    ...resolveExtensions([
      ...sourceDocument(true),
      SourceFormatting,
      SourceShortcuts,
      SourceMentions,
      SourceInput,
      CompactKeymap,
    ]),
  ];
  for (const extension of others)
    assert.ok(
      own > (getExtensionField<number>(extension, "priority") ?? 100),
      extension.name,
    );
  for (const file of ["compact-editor.tsx", "full-editor.tsx"]) {
    const source = await readFile(
      `src/components/shared/rich-text/${file}`,
      "utf8",
    );
    assert.match(source, /^\s+SelectionOnKeydown,$/m, file);
  }
});

test("ProseMirror still reads the page through `domObserver`, and its keydown only what is queued", async () => {
  // Not in its types: an upgrade that renames it would silently bring the
  // race back, so the installed copy is read here.
  const view = await readFile(
    fileURLToPath(import.meta.resolve("prosemirror-view")),
    "utf8",
  );
  assert.match(view, /this\.domObserver = new DOMObserver\(/);
  const observer = view.slice(view.indexOf("class DOMObserver"));
  assert.match(observer, /\n {4}forceFlush\(\) \{/);
  assert.match(observer, /\n {4}flush\(\) \{/);
  // The flush reads the selection as well as the changes.
  assert.match(
    observer.slice(observer.indexOf("\n    flush() {")),
    /selRange = view\.domSelectionRange\(\)/,
  );
  // Its keydown reads only a change already queued, so a caret the
  // browser moved and has not reported yet is missed without this.
  const keydown = view.slice(view.indexOf("editHandlers.keydown ="));
  assert.match(
    keydown.slice(0, keydown.indexOf("editHandlers.keyup")),
    /view\.domObserver\.forceFlush\(\);/,
  );
});
