import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CompactField,
  type CompactFieldProps,
} from "@/components/shared/rich-text/compact-field";
import {
  keepsShell,
  type ShellFocus,
} from "@/components/shared/rich-text/handover";

/**
 * The compact field's plain textarea and the editor that takes its place
 * (docs/architecture/rich-text.md, section 3).
 */

const finger: ShellFocus = { touched: true, coarsePointer: true };
const mouse: ShellFocus = { touched: true, coarsePointer: false };

test("someone typing keeps the textarea, under a finger or a mouse", () => {
  for (const focus of [finger, mouse, null])
    assert.equal(keepsShell({ typing: true, focus }), true);
});

test("under a finger, a person's focus alone keeps it, so the soft keyboard stays open", () => {
  // Removing the focused field closes it (iOS Safari), and the editor's
  // focus from script does not open it again.
  assert.equal(keepsShell({ typing: false, focus: finger }), true);
});

test("autoFocus's own focus is handed over at once until the field is touched", () => {
  // Nothing would ever make it leave: every reply form would stay a
  // textarea.
  for (const coarsePointer of [true, false])
    assert.equal(
      keepsShell({
        typing: false,
        focus: { touched: false, coarsePointer },
      }),
      false,
    );
});

test("a mouse's focus, or none, is handed over at once", () => {
  assert.equal(keepsShell({ typing: false, focus: mouse }), false);
  assert.equal(keepsShell({ typing: false, focus: null }), false);
});

test("the field reads the focus a tap gives, and autoFocus's as nobody's", async () => {
  const field = await readFile(
    "src/components/shared/rich-text/compact-field.tsx",
    "utf8",
  );
  assert.match(field, /keepsShell\(\{ typing, focus \}\)/);
  // A finger anywhere on the device, not only its main pointer: a laptop's
  // touch screen opens a soft keyboard too.
  assert.match(field, /matchMedia\("\(any-pointer: coarse\)"\)/);
  assert.match(field, /useRef\(Boolean\(autoFocus\)\)/);
  assert.match(
    field,
    /onPointerDown: \(\) => \{\s*\/\/[^\n]*\n\s*autoFocused\.current = false;/,
  );
});

const base: CompactFieldProps = {
  id: "field",
  value: "oi",
  onChange: () => {},
  dialect: "comment",
  lang: "pt-BR",
};
const render = (props: Partial<CompactFieldProps>) =>
  renderToStaticMarkup(createElement(CompactField, { ...base, ...props }));

test("the text box always has a name, as the full editor's does", async () => {
  // With neither a label nor `labelledBy`, it pointed at a label that did
  // not exist.
  const bare = render({});
  assert.match(bare, /<textarea[^>]* aria-label="Texto"/);
  assert.doesNotMatch(bare, /<textarea[^>]* aria-labelledby/);
  assert.match(render({ lang: "en" }), /<textarea[^>]* aria-label="Text"/);
  assert.match(render({ lang: "es" }), /<textarea[^>]* aria-label="Texto"/);

  const labelled = render({ label: "Seu comentário" });
  assert.match(labelled, /<label id="field-label" for="field"/);
  assert.match(labelled, /<textarea[^>]* aria-labelledby="field-label"/);
  assert.doesNotMatch(labelled, /<textarea[^>]* aria-label="/);

  const elsewhere = render({ labelledBy: "title" });
  assert.match(elsewhere, /<textarea[^>]* aria-labelledby="title"/);
  assert.doesNotMatch(elsewhere, /<textarea[^>]* aria-label="/);

  // The editor that takes its place falls back the same way.
  const editor = await readFile(
    "src/components/shared/rich-text/compact-editor.tsx",
    "utf8",
  );
  assert.match(
    editor,
    /labelledBy\s*\?\s*\{ "aria-labelledby": labelledBy \}\s*:\s*\{ "aria-label": tri\(lang, "Texto", "Text", "Texto"\) \}/,
  );
});

test("the page's form saves only on its own submit, not on one drawn inside the editor", async () => {
  // "Editar código" is a form inside the editor, so inside the page's
  // form; its submit passed through the save, which could cancel it.
  // The compact field's hook keeps to its own form's submit the same way.
  for (const file of ["use-markdown-editor.ts", "use-source-editor.ts"]) {
    const hook = await readFile(
      `src/components/shared/rich-text/${file}`,
      "utf8",
    );
    assert.match(
      hook,
      /const flush = \(event: SubmitEvent\) => \{(?:\s*\/\/[^\n]*)*\s*if \(event\.target !== form\) return;/,
      file,
    );
  }
});
