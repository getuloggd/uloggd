import assert from "node:assert/strict";
import test from "node:test";
import {
  moderationTimeZone,
  namedReportsStatus,
} from "@/features/moderation/moderation";
import {
  caseSearch,
  parseQueueState,
} from "@/features/moderation/queue-filters";

/**
 * What the console takes from outside, the address, a cookie and the
 * database's rows, before it acts on it: nothing here may take the page
 * down or depend on the order rows come in.
 */

test("a search is counted in characters as the database counts them", () => {
  // "😀".length is 2 in JavaScript and 1 in PostgreSQL, which refused it and
  // took the whole queue down with it.
  assert.equal(caseSearch("😀"), null);
  assert.equal(caseSearch("@😀"), null);
  assert.equal(caseSearch("a"), null);
  assert.equal(caseSearch("😀😀"), "😀😀");
  assert.equal(caseSearch(" @ana "), "ana");
  assert.equal(caseSearch(""), null);
});

test("a search from the address is cut by characters, never inside one", () => {
  const long = "😀".repeat(40);
  const state = parseQueueState(new URLSearchParams({ find: long }));
  assert.equal([...state.find].length, 32);
  // No half of a character is left at the end.
  assert.doesNotMatch(state.find, /[\uD800-\uDBFF]$/);
});

test("a time zone a browser reports is passed on, even one the runtime does not list", () => {
  for (const zone of [
    "America/Sao_Paulo",
    "Asia/Kolkata",
    "Europe/Kyiv",
    "America/Argentina/Buenos_Aires",
    "Etc/GMT+3",
    "UTC",
  ])
    assert.equal(moderationTimeZone(encodeURIComponent(zone)), zone, zone);
});

test("a cookie that is no time zone name is dropped", () => {
  for (const junk of [
    null,
    "",
    "America/Sao_Paulo; drop table",
    "'UTC'",
    "%E0%A4%A",
    "x".repeat(65),
  ])
    assert.equal(moderationTimeZone(junk), null, String(junk));
});

test("where a sanction's reports stand does not depend on which row comes first", () => {
  // The status of the reports a warning, a suspension or a removal named
  // was read from whichever row the database returned first. A case whose
  // reports were partly dismissed before could read as DISMISSED, and the
  // console then skipped resolving the reports past the first hundred
  // without a word.
  assert.equal(namedReportsStatus(["DISMISSED", "RESOLVED"]), "RESOLVED");
  assert.equal(namedReportsStatus(["RESOLVED", "DISMISSED"]), "RESOLVED");
  assert.equal(namedReportsStatus(["DISMISSED"]), "RESOLVED");
  // Anything still open says the action did not close the case, in any order.
  assert.equal(namedReportsStatus(["RESOLVED", "OPEN"]), "OPEN");
  assert.equal(namedReportsStatus(["OPEN", "RESOLVED"]), "OPEN");
  assert.equal(namedReportsStatus(["RESOLVED", "REVIEWING"]), "REVIEWING");
  assert.equal(namedReportsStatus(["REVIEWING", "OPEN"]), "OPEN");
  // None found (all gone): no word either way.
  assert.equal(namedReportsStatus([]), null);
});
