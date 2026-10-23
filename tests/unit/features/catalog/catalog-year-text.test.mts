import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  CATALOG_FILTERS,
  filterNumberText,
} from "@/features/catalog/catalog-filter-definitions";
import {
  CATALOG_YEAR_MAX,
  CATALOG_YEAR_MIN,
} from "@/features/catalog/catalog-policy";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A year is written as a year. The active filter chips read "Lançado a
 * partir de 2.014" and "Lançado até 2.014" (2026-10-23): the chip and the
 * drawer's bounds wrote every number filter with the language's grouping,
 * which suits ten thousand hours and turns a year into a quantity.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];

test("a year filter's value is never grouped, in any language", () => {
  for (const lang of LANGS)
    for (const key of ["yearFrom", "yearTo"] as const)
      for (const year of [CATALOG_YEAR_MIN, 2014, CATALOG_YEAR_MAX]) {
        const text = filterNumberText(key, year, lang);
        assert.equal(text, String(year), `${key} ${year} in ${lang}`);
        assert.match(text, /^\d{4}$/);
      }
});

test("hours and counts keep the language's grouping", () => {
  assert.equal(filterNumberText("hoursMin", 10_000, "pt-BR"), "10.000");
  assert.equal(filterNumberText("hoursMax", 10_000, "en"), "10,000");
  assert.equal(filterNumberText("libraryCountMin", 10_000, "es"), "10.000");
  assert.equal(filterNumberText("ratingCountMin", 2014, "pt-BR"), "2.014");
});

test("every number filter about a year is written as one", () => {
  // A new year filter would have to join the list, or its chips would group.
  const years = CATALOG_FILTERS.filter(
    (definition) =>
      definition.kind === "number" &&
      definition.min === CATALOG_YEAR_MIN &&
      definition.max === CATALOG_YEAR_MAX,
  ).map((definition) => definition.key);
  assert.deepEqual(years, ["yearFrom", "yearTo"]);
  for (const key of years)
    assert.equal(filterNumberText(key, 2014, "pt-BR"), "2014");
});

test("the chips and the drawer's bounds write their numbers through it", async () => {
  const workspace = await readFile(
    "src/features/catalog/components/catalog-search-workspace.tsx",
    "utf8",
  );
  assert.match(
    workspace,
    /case "number": \{\s*const number = filterNumberText\(\s*definition\.key,\s*value as number,\s*lang,?\s*\);/,
  );
  assert.doesNotMatch(workspace, /\(value as number\)\.toLocaleString/);
  const fields = await readFile(
    "src/features/catalog/components/catalog-filter-fields.tsx",
    "utf8",
  );
  const bounds = /function boundsText\([^)]*\) \{[\s\S]*?\n\}/.exec(fields);
  assert.ok(bounds, "boundsText");
  assert.match(bounds[0], /filterNumberText\(key, min, lang\)/);
  assert.match(bounds[0], /filterNumberText\(key, max, lang\)/);
  assert.doesNotMatch(bounds[0], /toLocaleString/);
});
