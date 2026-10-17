import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FilterSelect } from "@/components/shared/filter-select.tsx";
import {
  selectTriggerClass,
  selectTriggerLabelClass,
} from "@/components/ui/field.ts";

/**
 * Selects drawn as fields. The composers' and dialogs' selects
 * (`.editor-select-trigger`, 42px on the inset well) and the workspaces'
 * filter selects (`FilterSelect`, 40px on the raised surface, 11px type) had
 * each their own look from a stylesheet; both are the shared select trigger
 * now (`selectTriggerClass`, `components/ui/field.ts`). The class names stay
 * as hooks for the specs (journal.spec.ts, playthrough-flow.spec.ts).
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

async function sources(extension: RegExp) {
  const entries = await readdir(path.join(ROOT, "src"), { recursive: true });
  return entries
    .filter((entry) => extension.test(entry))
    .map((entry) => path.join("src", entry).replaceAll("\\", "/"));
}

test("every editor select wears the shared trigger, with its hook", async () => {
  const found: string[] = [];
  const bare: string[] = [];
  for (const file of await sources(/\.tsx$/)) {
    const source = await read(file);
    for (const match of source.matchAll(/<Select\.Trigger\b[\s\S]*?(?<!=)>/g)) {
      if (!match[0].includes("editor-select-trigger")) continue;
      found.push(file);
      if (!/className=\{selectTriggerClass\(/.test(match[0]))
        bare.push(`${file}: ${match[0].replace(/\s+/g, " ").slice(0, 90)}`);
      else if (!/\bdata-ui\b/.test(match[0]))
        bare.push(`${file}: no data-ui, so controls.css still hovers it`);
    }
  }
  // Found, not an empty scan agreeing with itself: the copies dialog's
  // pickers are among the ones the specs open.
  assert.ok(
    found.includes("src/features/library/components/game-copies.tsx"),
    `the scan found ${found.length} editor selects, none in the copies dialog`,
  );
  assert.deepEqual(bare, [], `\n  ${bare.join("\n  ")}`);
});

test("no stylesheet draws the editor select or the filter select", async () => {
  // A rule naming the hook is unlayered and wins over the utilities, from a
  // row (`.list-draft-bar .editor-select-trigger`) as much as on its own:
  // the copies toolbar, the draft bar and the awards form each held the
  // trigger at their old height that way. A row passes its size as classes.
  const own =
    /\.(?:editor-select-trigger|reviews-filter-trigger|awards-select-trigger|review-platform-trigger|review-journey-trigger)(?![\w-])/;
  const found: string[] = [];
  for (const file of await sources(/\.css$/)) {
    const css = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [index, line] of css.split("\n").entries())
      if (own.test(line.trim()))
        found.push(`${file}:${index + 1}: ${line.trim()}`);
  }
  assert.deepEqual(found, [], `\n  ${found.join("\n  ")}`);
});

test("a filter select is the shared trigger with its name inside", () => {
  const markup = renderToStaticMarkup(
    createElement(FilterSelect, {
      label: "Jogo",
      value: "all",
      options: [{ value: "all", label: "Todos" }],
      onChange: () => {},
    }),
  );
  // The attribute as React escaped it: `[&>svg]` is `[&amp;&gt;svg]` there.
  const trigger = (/<button[^>]*class="([^"]*)"/.exec(markup)?.[1] ?? "")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
  for (const one of selectTriggerClass().split(" "))
    assert.ok(trigger.split(" ").includes(one), `${one} is missing`);
  assert.match(markup, /\bdata-ui="true"/);
  assert.ok(
    markup.includes(`class="${selectTriggerLabelClass}">Jogo:</span>`),
    "the name is drawn inside the trigger",
  );
});
