import assert from "node:assert/strict";
import test from "node:test";
import { calendarDate } from "@/shared/utils/dates.ts";

/**
 * The hour as each language writes it: English on a 12-hour clock with no
 * leading zero ("2:40 PM"), Portuguese and Spanish on a 24-hour one, padded
 * ("14:40", "05:40"). The opened comment's date read "02:40 PM · Oct 26,
 * 2026". Told in UTC here, so the test reads the same in every zone; a
 * moment (`localDate`) takes the same options in the reader's zone.
 */

const afternoon = "2026-10-26T14:40:00Z";
const morning = "2026-10-26T05:40:00Z";

test("English drops the hour's leading zero", () => {
  assert.match(calendarDate(afternoon, "en", "time"), /^2:40\sPM$/);
  assert.match(calendarDate(morning, "en", "time"), /^5:40\sAM$/);
  assert.match(
    calendarDate(afternoon, "en", "dayMonthTime"),
    /^Oct 26, 2:40\sPM$/,
  );
});

test("Portuguese and Spanish keep the 24-hour clock, padded", () => {
  for (const lang of ["pt-BR", "es"] as const) {
    assert.equal(calendarDate(afternoon, lang, "time"), "14:40");
    assert.equal(calendarDate(morning, lang, "time"), "05:40");
  }
  assert.equal(
    calendarDate(afternoon, "pt-BR", "dayMonthTime"),
    "26 de out., 14:40",
  );
});
