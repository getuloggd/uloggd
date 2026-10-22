import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiError } from "@/shared/api/api-client";
import {
  beforeReleaseDay,
  beforeReleaseMessage,
  notOutYet,
  notOutYetNotice,
  sessionDateMin,
  sessionEndMin,
  sessionFailureMessage,
} from "@/features/journal/session-release";
import { JourneyCalendar } from "@/features/journal/components/journey-calendar.tsx";

/**
 * The interface's half of the rule that a session is not dated before its
 * game came out: the API's refusal told in words, the floor of every date
 * control, and a game not out yet.
 */
const june15 = Date.UTC(2025, 5, 15) / 1000;

const refusal = (extra: Record<string, unknown>) =>
  new ApiError(
    "invalid_request",
    "A session cannot be dated before the game came out (2025-06-15).",
    400,
    extra,
  );

test("the refusal is recognised by its reason and names the release", () => {
  const error = refusal({
    reason: "before_release",
    field: "played_on",
    release_date: "2025-06-15",
  });
  assert.equal(beforeReleaseDay(error), "2025-06-15");
  assert.equal(
    sessionFailureMessage(error, "pt-BR", "Não foi possível salvar."),
    "A sessão não pode ser de antes do lançamento do jogo, em 15 de junho de 2025.",
  );
  assert.equal(
    sessionFailureMessage(error, "en", "Could not save."),
    "A session cannot be dated before the game came out, on June 15, 2025.",
  );
  assert.equal(
    sessionFailureMessage(error, "es", "No se pudo guardar."),
    "La sesión no puede ser de antes del lanzamiento del juego, el 15 de junio de 2025.",
  );
});

test("any other failure keeps the place's own message", () => {
  const fallback = "Não foi possível salvar.";
  for (const error of [
    new ApiError("invalid_request", "finished before started", 400),
    new ApiError("conflict", "busy", 409, { reason: "account_changed" }),
    refusal({ reason: "before_release" }),
    refusal({ reason: "before_release", release_date: "15/06/2025" }),
    new Error("network"),
    null,
  ]) {
    assert.equal(beforeReleaseDay(error), null);
    assert.equal(sessionFailureMessage(error, "pt-BR", fallback), fallback);
  }
});

test("a game is not out yet before its first day, on the UTC day the API checks", () => {
  assert.equal(notOutYet(null, "2025-01-01"), false);
  assert.equal(notOutYet(undefined, "2025-01-01"), false);
  assert.equal(notOutYet(june15, "2025-06-13"), true);
  // The day of grace before the release already takes a session.
  assert.equal(notOutYet(june15, "2025-06-14"), false);
  assert.equal(notOutYet(june15, "2026-10-21"), false);
  // Without a day given, today is the UTC one.
  assert.equal(notOutYet(june15), false);
});

test("a game not out yet says when, short, and why, in every language", () => {
  // The control's name is the release, short enough to keep the row's
  // height (it was a sentence three lines tall); the reason is its
  // description.
  assert.deepEqual(notOutYetNotice("pt-BR", june15), {
    label: "Sai em 15 de jun. de 2025",
    note: "As sessões abrem no lançamento.",
  });
  assert.deepEqual(notOutYetNotice("en", june15), {
    label: "Out on Jun 15, 2025",
    note: "Sessions open at release.",
  });
  assert.deepEqual(notOutYetNotice("es", june15), {
    label: "Sale el 15 jun 2025",
    note: "Las sesiones se abren en el lanzamiento.",
  });
  // A date the catalogue knows only as a year or a month is named as that,
  // never as the period's last day ("2027" is 2027-12-31 at midnight).
  assert.equal(
    notOutYetNotice("pt-BR", Date.UTC(2027, 11, 31) / 1000)?.label,
    "Sai em 2027",
  );
  assert.equal(
    notOutYetNotice("en", Date.UTC(2027, 11, 31) / 1000)?.label,
    "Out in 2027",
  );
  assert.equal(
    notOutYetNotice("es", Date.UTC(2027, 9, 31) / 1000)?.label,
    "Sale en oct 2027",
  );
  assert.equal(
    notOutYetNotice("pt-BR", Date.UTC(2027, 9, 31) / 1000)?.label,
    "Sai em out. de 2027",
  );
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const notice = notOutYetNotice(lang, june15)!;
    assert.doesNotMatch(`${notice.label} ${notice.note}`, /\u2014/);
    assert.doesNotMatch(beforeReleaseMessage(lang, "2025-06-15"), /\u2014/);
  }
});

test("a date field's floor is the first day, or a stored date already before it", () => {
  assert.equal(sessionDateMin("2025-08-01", null), undefined);
  assert.equal(sessionDateMin(null, "2025-06-14"), "2025-06-14");
  assert.equal(sessionDateMin("2025-08-01", "2025-06-14"), "2025-06-14");
  // A session dated 1975 still saves unchanged: its own day is the floor.
  assert.equal(sessionDateMin("1975-03-01", "2025-06-14"), "1975-03-01");
});

test("an end date's floor is the later of the start and the first day", () => {
  // No release: the start alone, as before.
  assert.equal(sessionEndMin("2025-08-01", null, null), "2025-08-01");
  assert.equal(sessionEndMin("", null, null), undefined);
  assert.equal(sessionEndMin("2025-08-01", null, "2025-06-14"), "2025-08-01");
  // A start kept from before the release does not open the end to it.
  assert.equal(sessionEndMin("1975-03-01", null, "2025-06-14"), "2025-06-14");
  // Nor does a stored end before the release, beyond its own day.
  assert.equal(
    sessionEndMin("1975-03-01", "1975-03-04", "2025-06-14"),
    "1975-03-04",
  );
});

test("the calendar's days before its first day cannot be opened", () => {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const html = renderToStaticMarkup(
    createElement(JourneyCalendar, {
      lang: "pt-BR",
      minDate: `${month}-10`,
      maxDate: `${month}-20`,
      sessions: [],
      onDayOpen: () => {},
      onBulkAdd: () => {},
      onBulkRemove: () => {},
    }),
  );
  assert.doesNotMatch(html, new RegExp(`data-day="${month}-09"`));
  assert.match(html, new RegExp(`data-day="${month}-10"`));
  assert.match(html, new RegExp(`data-day="${month}-20"`));
  assert.doesNotMatch(html, new RegExp(`data-day="${month}-21"`));
  // Without a first day only the future is closed, as it always was.
  const open = renderToStaticMarkup(
    createElement(JourneyCalendar, {
      lang: "pt-BR",
      maxDate: `${month}-20`,
      sessions: [],
      onDayOpen: () => {},
      onBulkAdd: () => {},
      onBulkRemove: () => {},
    }),
  );
  assert.match(open, new RegExp(`data-day="${month}-01"`));
});
