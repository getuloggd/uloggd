import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FilterSelect } from "@/components/shared/filter-select.tsx";
import { CommunityScopeSelect } from "@/components/shared/community-scope-select.tsx";
import { VisibilitySelect } from "@/components/shared/visibility-select.tsx";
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

test("a filter's count is a badge in the menu, and the trigger shows the name alone", async () => {
  // The captures' game filter wrote "E2E Game 04 (10)" into the option's
  // name, where tabs and search chips draw the site's count badge.
  const markup = renderToStaticMarkup(
    createElement(FilterSelect, {
      label: "Jogo",
      value: "ff7",
      options: [
        { value: "all", label: "Todos" },
        { value: "ff7", label: "Final Fantasy VII", count: "1.204" },
      ],
      onChange: () => {},
    }),
  );
  assert.match(markup, /<span class="[^"]*">Final Fantasy VII<\/span>/);
  assert.doesNotMatch(markup, /1\.204|Final Fantasy VII \(/);
  const source = await read("src/components/shared/filter-select.tsx");
  // The count after the option's text, outside it (the trigger's value is
  // the text, the option's `label`), drawn by the count badge every tab
  // uses.
  assert.match(
    source,
    /<Select\.Option\b[^>]*label=\{option\.label\}[^>]*>\s*\{option\.count != null && \(\s*<span\s+className=\{tabCountClass\(\{\s*count: option\.count,\s*className: "ml-auto",\s*\}\)\}\s*>\s*\{option\.count\}/,
  );
  // The tick keeps its place beside what follows the name, so the counts
  // stand in a column: the shared option does it for every select.
  const option = await read("src/components/ui/select.tsx");
  assert.match(option, /keepMounted=\{trailing\}/);
  assert.match(option, /"ml-0 invisible data-selected:visible"/);
});

test("the comments select reads as the visibility select beside it", async () => {
  // In the review composer's Detalhes tab "Comentários" centred its choice
  // (its own stylesheet spread an icon, the choice and the chevron across
  // the width) while "Visibilidade" beside it began at the left.
  const triggerOf = (markup: string) =>
    (/<button[^>]*class="([^"]*)"/.exec(markup)?.[1] ?? "")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&")
      .split(" ");
  const comments = renderToStaticMarkup(
    createElement(CommunityScopeSelect, {
      value: "FOLLOWERS",
      onChange: () => {},
      lang: "pt-BR",
    }),
  );
  const visibility = renderToStaticMarkup(
    createElement(VisibilitySelect, {
      value: "PUBLIC",
      onChange: () => {},
      lang: "pt-BR",
    }),
  );
  const shared = [
    ...selectTriggerClass().split(" "),
    "w-full",
    "justify-between",
  ];
  for (const markup of [comments, visibility]) {
    const trigger = triggerOf(markup);
    for (const one of shared)
      assert.ok(trigger.includes(one), `${one} is missing`);
    assert.match(markup, /\bdata-ui="true"/);
    // The choice's mark and the choice at the start, then the chevron.
    assert.match(
      markup,
      /<button[^>]*><svg[^>]*>[\s\S]*?<\/svg><span class="[^"]*">[^<]+<\/span><span aria-hidden="true"/,
    );
  }
  assert.doesNotMatch(comments, /create-list-select/);
  for (const file of await sources(/\.css$/)) {
    const css = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(css, /\.create-list-select(?![\w-])/, file);
  }
});

test("a filter select starts at its content's width, so a choice is not cut to share a row", () => {
  // Two shared a phone's row at a fixed 10rem basis, each cutting its
  // choice ("Mais rec..."). A trigger now starts at its content's width and
  // grows, so the next one wraps rather than either being cut.
  const markup = renderToStaticMarkup(
    createElement(FilterSelect, {
      label: "Ordem",
      value: "new",
      options: [{ value: "new", label: "Mais recentes" }],
      onChange: () => {},
      className: "max-sm:basis-full",
    }),
  );
  const trigger = (/<button[^>]*class="([^"]*)"/.exec(markup)?.[1] ?? "").split(
    " ",
  );
  assert.ok(trigger.includes("flex-auto"));
  assert.ok(trigger.includes("md:flex-none"));
  assert.ok(!trigger.some((one) => one.startsWith("flex-[")));
  // A caller's size for its row lands on the trigger.
  assert.ok(trigger.includes("max-sm:basis-full"));
  // From 621px a long choice stops at 190px, so the row's selects still fit
  // side by side.
  assert.match(markup, /class="min-w-0 truncate sm:max-w-47\.5"/);
});
