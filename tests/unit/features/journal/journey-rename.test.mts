import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path: string) =>
  readFile(new URL(`../../../../src/${path}`, import.meta.url), "utf8");

/**
 * "Renomear" sits in the journey's writing step, under the step bar. The
 * field it opens was drawn only in the chooser, so pressing it hid its own
 * row and drew nothing in its place (in production until 2026-10-26).
 */
test("Renomear opens the naming field where it was pressed", async () => {
  const actions = await source(
    "features/journal/components/game-log-actions.tsx",
  );
  // One field, drawn by both steps.
  assert.match(
    actions,
    /const namingField = \(\s*<div className="journey-naming">/,
  );
  assert.equal(actions.match(/className="journey-naming"/g)?.length, 1);
  assert.match(actions, /\{namingOpen && namingField\}/);

  // The writing step: the button sets the rename going, and the step draws
  // the field for it in place of the row, and the row otherwise.
  const from = actions.search(/\{mode === "diary" &&\s+step === "work" &&/);
  const to = actions.indexOf('<div className="journey-editor-workspace">');
  assert.ok(from > 0 && to > from, "the journey's writing step");
  const work = actions.slice(from, to);
  assert.match(
    work,
    /onClick=\{\(\) => \{\s*setNaming\("rename"\);\s*setNamingTitle\(activeJourney\.title\);\s*\}\}/,
  );
  assert.match(
    work,
    /\{activeJourney && naming === "rename" && namingField\}\s*\{activeJourney && naming !== "rename" && \(\s*<div className="journey-manage">/,
  );
});
