import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path: string) =>
  readFile(new URL(`../../../../src/${path}`, import.meta.url), "utf8");

/**
 * The game's log dialogs say what they are for once, in the kicker over the
 * game's name ("Nova avaliação · 2025", "Suas jornadas", "Adicionar à lista",
 * "Publicar na galeria", "Editar avaliação"). A first review said "Nova
 * avaliação" there and again in a bar right under the header, a bar with
 * nothing else in it (2026-10-26).
 */
test("the review dialog says Nova avaliação once, in its kicker", async () => {
  const actions = await source(
    "features/journal/components/game-log-actions.tsx",
  );
  // The kicker is the mode's label, the review's "Nova avaliação".
  assert.match(
    actions,
    /review: tri\(lang, "Nova avaliação", "New review", "Nueva reseña"\)/,
  );
  assert.match(actions, /kicker=\{\s*mode \? \(\s*<>\s*\{labels\[mode\]\}/);
  // The writing step: its bar only when there is another review to switch
  // to, and holding only the way there.
  const start = actions.indexOf('{mode === "review" && step === "work" && (');
  const end = actions.indexOf("<ReviewStudioForm", start);
  assert.ok(start > 0 && end > start, "the review's writing step");
  const step = actions.slice(start, end);
  assert.match(
    step,
    /\{reviews\.length > 0 && \(\s*<div className="studio-step-bar">\s*<button type="button" onClick=\{\(\) => setStep\("choose"\)\}>/,
  );
  assert.doesNotMatch(step, /"Nova avaliação",\s*"New review"/);
  assert.doesNotMatch(step, /<span>/);
});

test("no other log dialog repeats its kicker under the header", async () => {
  const [actions, list, edit] = await Promise.all([
    source("features/journal/components/game-log-actions.tsx"),
    source("features/lists/components/add-game-to-list-dialog.tsx"),
    source("features/reviews/components/edit-review-dialog.tsx"),
  ]);
  // Each kicker's words are drawn once in its dialog (comments aside): the
  // kicker itself.
  const count = (text: string, pt: string, en: string) =>
    text.match(new RegExp(`"${pt}",\\s*"${en}"`, "g"))?.length ?? 0;
  assert.equal(count(actions, "Suas jornadas", "Your journeys"), 1);
  assert.equal(count(actions, "Adicionar à lista", "Add to list"), 1);
  assert.equal(count(actions, "Publicar na galeria", "Post to gallery"), 1);
  assert.equal(count(actions, "Nova avaliação", "New review"), 1);
  assert.equal(count(list, "Adicionar à lista", "Add to list"), 1);
  assert.equal(count(edit, "Editar avaliação", "Edit review"), 1);
});
