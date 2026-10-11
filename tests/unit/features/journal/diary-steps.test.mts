import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JourneyDaySheet } from "@/features/journal/components/journey-day-editor.tsx";

/**
 * The diary composer's steps (calendar, day, session) have no back button:
 * the site has none anywhere. The way out of a step is named for the step it
 * opens, in the heading and in the footer, in every language.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

function daySheet(lang: "pt-BR" | "en" | "es") {
  return renderToStaticMarkup(
    createElement(JourneyDaySheet, {
      day: "2026-10-05",
      sessions: [],
      journeyTitle: "Primeira run",
      lang,
      pending: false,
      onBack: () => {},
      onEdit: () => {},
      onCreate: () => {},
      onRemoveDay: async () => true,
    }),
  );
}

test("a day leads to the calendar by name, never back", () => {
  for (const [lang, name] of [
    ["pt-BR", "Calendário"],
    ["en", "Calendar"],
    ["es", "Calendario"],
  ] as const) {
    const html = daySheet(lang);
    assert.doesNotMatch(html, /Voltar|\bBack\b|Volver/, lang);
    // The heading's icon carries the name as its label; the footer says it.
    assert.match(html, new RegExp(`aria-label="${name}"`), lang);
    assert.match(
      html,
      new RegExp(`<footer class="journey-day-actions">[\\s\\S]*${name}<`),
      lang,
    );
  }
});

test("a session leads to the step it came from, named for it", async () => {
  const source = await read(
    "src/features/journal/components/journey-day-editor.tsx",
  );
  assert.doesNotMatch(source, /Voltar|"Back|Volver|t\.back|ArrowLeft/);
  assert.match(source, /tri\(lang, "Calendário", "Calendar", "Calendario"\)/);
  assert.match(
    source,
    /tri\(lang, "Registros do dia", "Day's entries", "Registros del día"\)/,
  );
  // The session editor names its way out after where `onBack` goes: its day
  // unless the composer says it opened from the calendar.
  assert.match(source, /backTo = "day",/);
  assert.match(source, /<StepHeadingButton\s+to=\{backTo\}/);
  assert.match(source, /<StepFooterButton\s+to=\{backTo\}/);
  // A session resumed from a saved draft has no day open behind it: leaving
  // goes to the calendar, so it is named that.
  const composer = await read(
    "src/features/journal/components/game-log-actions.tsx",
  );
  assert.match(composer, /backTo=\{openDay \? "day" : "calendar"\}/);
});
