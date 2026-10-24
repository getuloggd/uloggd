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
  EmojiInput,
  type EmojiInputProps,
} from "@/components/shared/rich-text/emoji-input";
import { submitImplicitly } from "@/components/shared/rich-text/implicit-submit";

/**
 * What the phase 3 forms need of the compact field and its one-line
 * sibling (docs/architecture/rich-text.md, sections 3 and 4): a hint that
 * describes the field before the editor comes and after, Enter that submits
 * through the form's own button, a hook the older stylesheets scope their
 * rules with, and `EmojiInput` for the one-line texts that stay plain.
 */

const RICH = "src/components/shared/rich-text";

const base: CompactFieldProps = {
  id: "field",
  value: "oi",
  onChange: () => {},
  dialect: "bio",
  lang: "pt-BR",
};
const field = (props: Partial<CompactFieldProps>) =>
  renderToStaticMarkup(createElement(CompactField, { ...base, ...props }));

test("a field's own description reaches the textarea and the editor, before the error", async () => {
  // The thought's hint and counter: the field set only the error's id, so
  // the hint the settings form gives it was lost.
  assert.match(
    field({ describedBy: "field-hint" }),
    /<textarea[^>]* aria-describedby="field-hint"/,
  );
  assert.match(
    field({ describedBy: "field-count field-hint", error: "Longo demais." }),
    /<textarea[^>]* aria-describedby="field-count field-hint field-error"/,
  );
  assert.match(
    field({ dialect: "thought", describedBy: "field-hint" }),
    /<input[^>]* aria-describedby="field-hint"/,
  );
  assert.match(
    field({ error: "Longo demais." }),
    /<textarea[^>]* aria-describedby="field-error"/,
  );
  assert.doesNotMatch(field({}), /aria-describedby/);

  // The editor that takes the textarea's place gets the same ids, and
  // writes them on its text.
  const source = await readFile(`${RICH}/compact-field.tsx`, "utf8");
  assert.match(source, /"aria-describedby": describedIds,/);
  assert.match(source, /<CompactEditor[^>]*\sdescribedBy=\{describedIds\}/);
  assert.match(
    await readFile(`${RICH}/compact-editor.tsx`, "utf8"),
    /\.\.\.\(describedBy \? \{ "aria-describedby": describedBy \} : \{\}\)/,
  );
});

test("the field's root carries the hook the older stylesheets scope with", () => {
  assert.match(field({}), /^<div data-compact-field="" class="/);
  assert.match(
    field({ dialect: "thought", label: "Pensamento" }),
    /^<div data-compact-field=""/,
  );
});

type FakeControl = {
  tagName: string;
  type: string;
  disabled?: boolean;
  /** Inside a `<fieldset disabled>`: the property stays false. */
  inDisabledFieldset?: boolean;
  name?: string;
};

/** A form as `submitImplicitly` reads it, recording each submit. */
function fakeForm(elements: FakeControl[]) {
  const submits: (FakeControl | undefined)[] = [];
  for (const element of elements)
    Object.assign(element, {
      matches: (selector: string) =>
        selector === ":disabled" &&
        Boolean(element.disabled || element.inDisabledFieldset),
    });
  const form = {
    elements,
    requestSubmit: (submitter?: FakeControl) => submits.push(submitter),
  };
  return { form: form as unknown as HTMLFormElement, submits };
}

test("Enter in the editor submits through the form's first submit button", async () => {
  // A list's description: "Criar como rascunho" comes first, so its intent
  // is what Enter in the name field sends, and the editor's Mod+Enter too.
  const draft = { tagName: "BUTTON", type: "submit", name: "intent" };
  const publish = { tagName: "BUTTON", type: "submit", name: "intent" };
  const list = fakeForm([
    { tagName: "INPUT", type: "text" },
    { tagName: "INPUT", type: "hidden" },
    { tagName: "BUTTON", type: "button" },
    { tagName: "TEXTAREA", type: "textarea" },
    draft,
    publish,
  ]);
  submitImplicitly(list.form);
  assert.equal(list.submits.length, 1);
  assert.equal(list.submits[0], draft);

  // An input can be the submit button too.
  const submitInput = { tagName: "INPUT", type: "submit" };
  const inputs = fakeForm([{ tagName: "INPUT", type: "text" }, submitInput]);
  submitImplicitly(inputs.form);
  assert.equal(inputs.submits[0], submitInput);

  // As Enter, nothing while that button is off (a save on its way), even
  // with another one on after it.
  const busy = fakeForm([
    { tagName: "BUTTON", type: "submit", disabled: true },
    { tagName: "BUTTON", type: "submit" },
  ]);
  submitImplicitly(busy.form);
  assert.deepEqual(busy.submits, []);

  // Nor while a disabled fieldset holds it, whose `disabled` property stays
  // false: `requestSubmit` would send through it all the same.
  const held = fakeForm([
    { tagName: "BUTTON", type: "submit", inDisabledFieldset: true },
  ]);
  submitImplicitly(held.form);
  assert.deepEqual(held.submits, []);

  // A form with no submit button is submitted by itself.
  const bare = fakeForm([{ tagName: "BUTTON", type: "button" }]);
  submitImplicitly(bare.form);
  assert.deepEqual(bare.submits, [undefined]);

  // The editor sends through it: `requestSubmit()` alone names no
  // submitter, so the button's `name` and `value` never reached the form.
  const editor = await readFile(`${RICH}/compact-editor.tsx`, "utf8");
  assert.match(editor, /else if \(form\) submitImplicitly\(form\);/);
  assert.doesNotMatch(editor, /requestSubmit\(/);
  // So does the textarea before the editor comes: Mod+Enter in a field with
  // no `onSubmit` did nothing there, where the editor submitted the form.
  const shell = await readFile(`${RICH}/compact-field.tsx`, "utf8");
  assert.match(shell, /canSend: Boolean\(onSubmit \?\? form\)/);
  assert.match(shell, /else if \(form\) submitImplicitly\(form\);/);
  assert.doesNotMatch(shell, /!onSubmit\) return;/);
  assert.doesNotMatch(shell, /requestSubmit\(/);
});

const input = (props: Partial<EmojiInputProps>) =>
  renderToStaticMarkup(
    createElement(EmojiInput, {
      lang: "pt-BR",
      id: "title",
      name: "title",
      value: "Um título",
      onChange: () => {},
      maxLength: 80,
      placeholder: "Dê um título",
      "aria-labelledby": "title-label",
      ...props,
    }),
  );

test("EmojiInput is a plain input with the emoji button, in the compact field's frame", async () => {
  const html = input({});
  // One input, the caller's own props on it, and no editor.
  assert.match(html, /^<div data-compact-field="" class="relative min-w-0">/);
  const [tag] = /<input[^>]*\/>/.exec(html) ?? [""];
  for (const attribute of [
    'id="title"',
    'name="title"',
    'value="Um título"',
    'maxLength="80"',
    'placeholder="Dê um título"',
    'aria-labelledby="title-label"',
    'type="text"',
  ])
    assert.ok(tag.includes(attribute), attribute);
  assert.doesNotMatch(html, /<textarea|contenteditable|role="textbox"/);
  // The frame the compact field's one line has, with its corner for the
  // button.
  assert.match(html, /<div class="flex min-w-0 rounded-8 border border-field/);
  // The button is drawn by the server, off until the page's script runs.
  assert.match(
    html,
    /<button[^>]* disabled=""[^>]* aria-label="Inserir emoji"/,
  );
  assert.match(input({ lang: "en" }), /aria-label="Insert emoji"/);
  assert.match(input({ lang: "es" }), /aria-label="Insertar emoji"/);

  // The frame shows the input's state.
  assert.match(
    input({ "aria-invalid": true }),
    /border-field[^"]*" data-invalid=""/,
  );
  const off = input({ disabled: true });
  assert.match(off, /data-disabled=""><input[^>]* disabled=""/);
  // Its place in the form is the frame's; the input takes a shorter line
  // in place of its own.
  const placed = input({ className: "col-span-2", inputClassName: "py-1.5" });
  assert.match(
    placed,
    /^<div data-compact-field="" class="relative min-w-0 col-span-2">/,
  );
  const [, inputClass] = /<input[^>]* class="([^"]*)"/.exec(placed) ?? [];
  assert.ok(inputClass.split(" ").includes("py-1.5"), inputClass);
  assert.ok(!inputClass.split(" ").includes("py-2.75"), inputClass);

  // The emoji goes in at the caret, as typing it would; no people list.
  const source = await readFile(`${RICH}/emoji-input.tsx`, "utf8");
  assert.match(source, /insertAtCaret\(field, emoji\)/);
  assert.doesNotMatch(source, /mention/i);
});
