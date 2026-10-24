import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { editedDescription } from "@/features/screenshots/components/screenshot-edit.ts";

/**
 * What the shot edit dialog sends for the description. The empty text, which
 * takes a description away, goes only when there was one to take: a
 * replica still on the previous build stores it through
 * `coalesce($2, description)`, and screenshots_description_check refuses it,
 * so a save that only changed the visibility of a shot without a
 * description would fail during a rolling deploy.
 */

test("a shot without a description that still has none sends null", () => {
  assert.equal(editedDescription("", ""), null);
  assert.equal(editedDescription("", "  \n "), null);
});

test("emptying a description that was there sends the empty text", () => {
  assert.equal(editedDescription("O chefe final", ""), "");
  assert.equal(editedDescription("O chefe final", " \n  "), "");
});

test("a description sends its text, trimmed", () => {
  assert.equal(editedDescription("", "  Novo  \n"), "Novo");
  assert.equal(
    editedDescription("O chefe final", "O chefe, de novo "),
    "O chefe, de novo",
  );
});

test("the edit dialog sends the description through that rule", () => {
  const source = readFileSync(
    path.join(
      process.cwd(),
      "src/features/screenshots/components/screenshot-actions.tsx",
    ),
    "utf8",
  );
  // The text that goes is the field's checked save (a rich text field,
  // docs/architecture/rich-text.md), and a refused one does not go.
  assert.match(
    source,
    /const checked = checkedDescription\(\s*descriptionSave,\s*description,?\s*\);\s*if \(checked\.ok\) void save\(checked\.text\);/,
  );
  assert.match(source, /saveRef=\{descriptionSave\}/);
  assert.match(
    source,
    /description: editedDescription\(shot\.description, text\)/,
  );
  assert.doesNotMatch(source, /description: description\.trim\(\)/);
});
