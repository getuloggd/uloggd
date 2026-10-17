import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GameActionPanel } from "@/features/library/components/game-action-panel";
import { appendJourneyPage } from "@/features/journal/components/profile-journeys";

const source = (path: string) =>
  readFile(new URL(`../../../../src/${path}`, import.meta.url), "utf8");

/**
 * Deleting a copy, a session or a library game went on the first press (or a
 * second within four seconds), with nothing saying what went with it.
 */
test("deleting a copy, a session or a library game asks first", async () => {
  const [copies, entry, quick, actions] = await Promise.all([
    source("features/library/components/game-copies.tsx"),
    source("features/journal/components/journey-day-editor.tsx"),
    source("features/library/components/game-quick-actions.tsx"),
    source("features/journal/components/game-log-actions.tsx"),
  ]);
  // The bin opens the question; only the question's answer deletes.
  assert.doesNotMatch(copies, /onClick=\{\(\) => void remove\(copy\.id\)\}/);
  assert.match(copies, /<ConfirmDialog[\s\S]*void remove\(removeTarget\.id\)/);
  assert.doesNotMatch(entry, /removeArmed|Excluir mesmo\?/);
  assert.match(
    entry,
    /<ConfirmDialog[\s\S]*onConfirm=\{\(\) => void remove\(\)\}/,
  );
  assert.doesNotMatch(quick, /onSelect=\{onRemove\}/);
  assert.match(quick, /onSelect=\{\(\) => setConfirmRemove\(true\)\}/);
  // The journey and day questions are the same dialog as the rest.
  assert.doesNotMatch(actions, /journey-delete-dialog/);
  assert.doesNotMatch(entry, /journey-delete-dialog/);
});

/**
 * A half-written session, copy or run detail was lost on Escape or a click on
 * the backdrop.
 */
test("the session, copy and run editors ask before discarding changes", async () => {
  const [copies, actions, entry, details] = await Promise.all([
    source("features/library/components/game-copies.tsx"),
    source("features/journal/components/game-log-actions.tsx"),
    source("features/journal/components/journey-day-editor.tsx"),
    source("features/journal/components/journey-details.tsx"),
  ]);
  for (const [name, text] of [
    ["copies", copies],
    ["composer", actions],
    ["run details", details],
  ] as const) {
    assert.match(
      text,
      /<DiscardChangesDialog/,
      `${name} has no discard question`,
    );
    assert.match(text, /<UnsavedChangesGuard/, `${name} does not guard unload`);
  }
  assert.match(entry, /onDirtyChange\?\.\(dirty\)/);
  assert.match(actions, /onDirtyChange=\{setEntryDirty\}/);
  assert.match(actions, /onBack=\{\(\) => guardEntry\(/);
});

test("the run dialog sends emptied fields to be cleared", async () => {
  const details = await source(
    "features/journal/components/journey-details.tsx",
  );
  assert.match(details, /journeyDetailsBody\(fieldsOf\(overview\), fields\)/);
  // "Sem definir" is a status that can be chosen, not only shown.
  assert.match(details, /value: "",\s*label: tri\(\s*lang,\s*"Sem definir"/);
});

test("the runs list pages past its first 24", async () => {
  const runs = await source("features/journal/components/profile-journeys.tsx");
  assert.match(runs, /&page=\$\{page\}/);
  assert.match(runs, /has_more/);
  assert.deepEqual(
    appendJourneyPage(
      [{ id: "a" }, { id: "b" }],
      [{ id: "b" }, { id: "c" }],
    ).map((run) => run.id),
    ["a", "b", "c"],
  );
});

/**
 * The same states had different names: Concluídos on the shelf and Jogado in
 * the menu, Curtir on the button and Favoritos on the shelf, Dominada on the
 * runs list and Platinada on the run.
 */
test("the library and runs use one word for each state", async () => {
  const [shelves, runs] = await Promise.all([
    source("features/library/components/library-collection.tsx"),
    source("features/journal/components/profile-journeys.tsx"),
  ]);
  assert.doesNotMatch(shelves, /tri\(lang, "Concluídos"/);
  assert.match(shelves, /"Jogados", "Played", "Jugados"/);
  assert.doesNotMatch(runs, /Dominada/);
  assert.match(runs, /"Platinada", "Mastered", "Platinada"/);

  const html = renderToStaticMarkup(
    createElement(GameActionPanel, {
      game: { id: 1, slug: "test-game" },
      initial: {
        status: "COMPLETED",
        playing: false,
        backlog: false,
        wishlist: false,
        liked: true,
        quick_rating: null,
      },
      lang: "pt-BR",
      enabled: true,
    }),
  );
  assert.match(html, /data-action="liked"[^>]*>.*?Favorito<\/button>/s);
  assert.doesNotMatch(html, /Curtir/);
});

test("Spanish no longer falls back to English in these screens", async () => {
  for (const path of [
    "features/library/components/cover-selector.tsx",
    "features/library/components/star-rating.tsx",
    "features/journal/components/journey-calendar.tsx",
    "features/catalog/components/catalog-search-workspace.tsx",
  ]) {
    const text = await source(path);
    assert.doesNotMatch(
      text,
      /const pt = lang === "pt-BR"/,
      `${path} still chooses between two languages`,
    );
  }
  const cover = await source("features/library/components/cover-selector.tsx");
  assert.match(cover, /"Padrão", "Default", "Predeterminada"/);
});

test("the cover chip is named as one sentence, in three languages", async () => {
  // Its name came from its parts: the label hidden on a phone and the count
  // beside it, with nothing between them, so it was read "Alterar capa2".
  const cover = await source("features/library/components/cover-selector.tsx");
  const chip = cover.slice(
    cover.indexOf("{covers.length > 1 && ("),
    cover.indexOf("<Dialog.Root"),
  );
  assert.match(
    chip,
    /aria-label=\{tri\(\s*lang,\s*`Alterar capa, \$\{covers\.length\} opções`,\s*`Change cover, \$\{covers\.length\} options`,\s*`Cambiar portada, \$\{covers\.length\} opciones`,\s*\)\}/,
  );
  // The words a sighted reader sees from 961px are still the start of it.
  assert.match(
    chip,
    /\{tri\(lang, "Alterar capa", "Change cover", "Cambiar portada"\)\}/,
  );
});

test("the catalogue's year window cannot end before it starts", async () => {
  // The rule is the search state's (and has its own unit test there); the
  // drawer holds Apply back while any range is reversed.
  const state = await source("features/catalog/catalog-search-state.ts");
  assert.match(state, /\["yearFrom", "yearTo"\]/);
  assert.match(state, /start !== null && end !== null && start > end/);
  const catalog = await source(
    "features/catalog/components/catalog-search-workspace.tsx",
  );
  assert.match(catalog, /reversedRanges\(draft\)\.length/);
  assert.match(catalog, /const canApply = draftDirty && draftProblems === 0/);
  const controls = await source(
    "features/catalog/components/catalog-filter-controls.tsx",
  );
  assert.match(controls, /disabled=\{!canApply\}/);
  // Enter in a number box applies, as in a form: every box has to say what
  // Enter does, and the drawer's answer is to apply.
  assert.match(controls, /onEnter: \(\) => void;/);
  assert.match(
    controls,
    /if \(event\.key !== "Enter"\) return;[\s\S]*?onEnter\(\);/,
  );
  assert.match(catalog, /onEnter=\{applyFilters\}/);
});
